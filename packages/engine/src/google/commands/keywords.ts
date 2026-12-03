// OWNER: google-commands. Keywords (match types, notation, bulk add with partial failure), negative keywords at
// ad group / campaign / account level, negative keyword lists, search term actions, brand lists and placement
// exclusion lists (shared sets).
// Rules: spec/keywords.ts (MATCH_TYPES, KEYWORD_TEXT_RULES, NEGATIVE_KEYWORDS), spec/limits.ts (ACCOUNT_LIMITS).
// Sources: SOURCES.matchTypes, SOURCES.negativeKeywords, SOURCES.apiSystemLimits, SOURCES.accountLimits. Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { formatKeyword, googleFail, googleId, keywordsOf, normalizeKeyword, validateKeywordText } from "../model.ts";
import type {
  GoogleAdGroup,
  GoogleAdGroupCriterion,
  GoogleCampaign,
  GoogleCustomer,
  GoogleSharedCriterion,
  GoogleSharedSet,
  GoogleSharedSetType,
  KeywordMatchType,
} from "../types.ts";
import { CAMPAIGN_TYPES, CAMPAIGN_TYPE_LABEL } from "../spec/campaign-types.ts";
import { NEGATIVE_KEYWORDS, parseKeywordNotation } from "../spec/keywords.ts";
import { ACCOUNT_LIMITS, FIELD_LIMITS } from "../spec/limits.ts";
import { reviewAd } from "../../policy/index.ts";
import { SimFailure } from "../../core/types.ts";
import { recomputeRsaStrength } from "./ads.ts";
import { newAdGroupCriterion, newCampaignCriterion, placementTarget } from "./targeting.ts";
import { checkBid, checkName, checkUrls, checkTrackingTemplate, checkFinalUrlSuffix, customerFor, editableAdGroup, editableCampaign, inPath, logChange, money, zExempt, zId, zIds, zMatchType, zStatusEP } from "./shared.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

export const zKeywordItem = z.object({
  text: z.string().describe('Keyword text. Notation is parsed when matchType is omitted: [exact], "phrase", broad.'),
  matchType: zMatchType.optional(),
  cpcBid: z.number().nullable().optional().describe("Keyword max CPC (Manual CPC); null = ad group default"),
  finalUrl: z.string().optional(),
  finalUrls: z.array(z.string()).optional(),
  status: zStatusEP.optional(),
  source: z
    .enum(["USER", "RECOMMENDATION", "SEARCH_TERMS_REPORT", "KEYWORD_PLANNER", "API"])
    .optional()
    .describe("Where the keyword came from (shown in change history). Defaults to the command's own source (USER from the UI, API from the API/MCP)."),
});
export type KeywordItem = z.infer<typeof zKeywordItem>;

export const zNegativeItem = z.object({ text: z.string(), matchType: zMatchType.optional() });
export type NegativeItem = z.infer<typeof zNegativeItem>;

/** Split the keyword editor's multi-line notation ("one per line", commas not allowed). */
export function parseKeywordLines(text: string): KeywordItem[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ text: l }));
}

function normalizeItem(i: { text: string; matchType?: KeywordMatchType }): { text: string; matchType: KeywordMatchType } {
  if (i.matchType) return { text: normalizeKeyword(i.text), matchType: i.matchType };
  const parsed = parseKeywordNotation(i.text);
  return { text: normalizeKeyword(parsed.text), matchType: parsed.matchType };
}

function checkKeyword(text: string, field: string) {
  const v = validateKeywordText(text);
  if (v) googleFail(v.key, { field, params: v.params });
}

const tok = (t: string): string[] => normalizeKeyword(t).split(" ").filter(Boolean);

/** Does a negative keyword block a (positive keyword used as) query? Negatives never match close variants. */
export function negativeBlocks(neg: { text: string; matchType: KeywordMatchType }, query: string): boolean {
  const n = tok(neg.text);
  const qt = tok(query);
  if (!n.length) return false;
  if (neg.matchType === "EXACT") return n.join(" ") === qt.join(" ");
  if (neg.matchType === "PHRASE") {
    for (let i = 0; i + n.length <= qt.length; i++) if (n.every((w, j) => qt[i + j] === w)) return true;
    return false;
  }
  return n.every((w) => qt.includes(w));
}

/** All negatives that apply to an ad group (ad group, campaign, attached lists, account level). */
export function negativesFor(draft: SimState, adGroupId: string): Array<{ id: string; text: string; matchType: KeywordMatchType; level: "AD_GROUP" | "CAMPAIGN" | "LIST" | "ACCOUNT"; listId?: string }> {
  const g = draft.google.adGroups[adGroupId];
  if (!g) return [];
  const c = draft.google.campaigns[g.campaignId];
  const out: ReturnType<typeof negativesFor> = [];
  for (const k of keywordsOf(draft, adGroupId, { negative: true })) if (k.target.kind === "KEYWORD") out.push({ id: k.id, text: k.target.text, matchType: k.target.matchType, level: "AD_GROUP" });
  for (const cc of Object.values(draft.google.campaignCriteria))
    if (cc.campaignId === g.campaignId && cc.negative && cc.status !== "REMOVED" && cc.target.kind === "KEYWORD") out.push({ id: cc.id, text: cc.target.text, matchType: cc.target.matchType, level: "CAMPAIGN" });
  const lists = new Set(c?.sharedSetIds ?? []);
  const acct = draft.google.customers[g.customerId]?.accountNegativeKeywordSetId;
  const accountApplies = !!c && (NEGATIVE_KEYWORDS.accountLevelCampaignTypes as readonly string[]).includes(c.type);
  for (const sc of Object.values(draft.google.sharedCriteria)) {
    if (sc.target.kind !== "KEYWORD") continue;
    const set = draft.google.sharedSets[sc.sharedSetId];
    if (!set || set.status === "REMOVED") continue;
    if (lists.has(sc.sharedSetId) && set.type === "NEGATIVE_KEYWORDS") out.push({ id: sc.id, text: sc.target.text, matchType: sc.target.matchType, level: "LIST", listId: set.id });
    else if (accountApplies && sc.sharedSetId === acct) out.push({ id: sc.id, text: sc.target.text, matchType: sc.target.matchType, level: "ACCOUNT" });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Keyword creation
// ---------------------------------------------------------------------------------------------

export interface KeywordAddResult {
  ids: string[];
  errors: Array<{ index: number; field: string | undefined; message: string; platformCode: string | number | undefined }>;
  warnings: Array<{ index: number; keyword: string; message: string; negative?: string; level?: string }>;
}

export function keywordsAllowed(c: GoogleCampaign): void {
  const spec = CAMPAIGN_TYPES[c.type];
  if (!spec.supportsKeywords) googleFail("KEYWORDS_NOT_ALLOWED", { params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
}

/** Policy check for keyword text (prohibited / restricted terms). One review for the whole batch. */
function keywordPolicy(ctx: Ctx, customerId: string, texts: string[]) {
  if (!texts.length) return new Map<number, { topic: string; name: string; severity: "disapproved" | "limited" }>();
  const outcome = reviewAd(
    { platform: "google", entity: "keyword", adFormat: "keyword", fields: texts.map((t, i) => ({ field: `keywords[${i}]`, value: t, kind: "other" })), subjectId: `kw:${customerId}` },
    ctx.rng,
    { now: ctx.now, noFalsePositives: true },
  );
  const out = new Map<number, { topic: string; name: string; severity: "disapproved" | "limited" }>();
  for (const f of outcome.findings) {
    if (f.severity === "warning" || f.policyId.startsWith("google.editorial") || f.policyId.startsWith("google.destination")) continue;
    for (const t of f.triggers) {
      const m = /^keywords\[(\d+)\]$/.exec(t.field);
      if (!m) continue;
      const i = Number(m[1]);
      const prev = out.get(i);
      if (!prev || (prev.severity === "limited" && f.severity === "disapproved")) out.set(i, { topic: f.topic, name: f.policyName, severity: f.severity });
    }
  }
  return out;
}

export function addKeywordsInternal(
  draft: SimState,
  ctx: Ctx,
  g: GoogleAdGroup,
  c: GoogleCampaign,
  items: KeywordItem[],
  opts: { partialFailure?: boolean; exempt?: string[]; source?: GoogleAdGroupCriterion["source"]; base?: string } = {},
): KeywordAddResult {
  keywordsAllowed(c);
  const base = opts.base ?? "keywords";
  const contentOnly = c.type === "DISPLAY" || c.type === "VIDEO";
  const existing = keywordsOf(draft, g.id);
  if (existing.length + items.length > ACCOUNT_LIMITS.adGroupTargetingItemsPerAdGroup) googleFail("ADGROUP_LIMIT", { field: base, params: { max: ACCOUNT_LIMITS.adGroupTargetingItemsPerAdGroup.toLocaleString("en-US"), thing: "keywords" } });
  const keyOf = (t: string, m: KeywordMatchType) => `${m}:${t}`;
  const seen = new Set(existing.map((k) => (k.target.kind === "KEYWORD" ? keyOf(k.target.text, k.target.matchType) : "")));
  const result: KeywordAddResult = { ids: [], errors: [], warnings: [] };
  const normalized = items.map((it) => normalizeItem(it));
  const policy = keywordPolicy(ctx, c.customerId, normalized.map((n) => n.text));
  const negatives = negativesFor(draft, g.id);
  const valid: Array<{ index: number; item: KeywordItem; text: string; matchType: KeywordMatchType; cpcBid: number | null; finalUrls: string[] }> = [];
  items.forEach((it, index) => {
    try {
      inPath(`${base}.${index}`, () => {
        const n = normalized[index]!;
        checkKeyword(n.text, "text");
        const matchType: KeywordMatchType = contentOnly ? "BROAD" : n.matchType;
        if (contentOnly && it.matchType && it.matchType !== "BROAD") googleFail("INVALID_VALUE", { field: "matchType", message: "Display and Video content keywords don't use match types" });
        const k = keyOf(n.text, matchType);
        if (seen.has(k)) googleFail("KEYWORD_DUPLICATE", { field: "text", params: { keyword: formatKeyword(n.text, matchType) } });
        const pol = policy.get(index);
        if (pol && pol.severity === "disapproved" && !(opts.exempt ?? []).includes(pol.topic)) googleFail("KEYWORD_POLICY", { field: "text", params: { policy: pol.name } });
        const cpcBid = it.cpcBid === null || it.cpcBid === undefined ? null : checkBid(it.cpcBid, "cpcBid");
        const finalUrls = checkUrls(it.finalUrls ?? (it.finalUrl ? [it.finalUrl] : []), it.finalUrls ? "finalUrls" : "finalUrl", false);
        seen.add(k);
        valid.push({ index, item: it, text: n.text, matchType, cpcBid, finalUrls });
      });
    } catch (e) {
      if (!(e instanceof SimFailure) || !opts.partialFailure) throw e;
      result.errors.push({ index, field: e.error.field, message: e.error.message, platformCode: e.error.platformCode });
    }
  });
  for (const v of valid) {
    const pol = policy.get(v.index);
    const kw = newAdGroupCriterion(draft, ctx, g, { kind: "KEYWORD", text: v.text, matchType: v.matchType }, {
      cpcBid: v.cpcBid,
      finalUrls: v.finalUrls,
      status: v.item.status ?? "ENABLED",
      source: opts.source ?? v.item.source,
      policy: pol
        ? { reviewStatus: "REVIEWED", approvalStatus: pol.severity === "disapproved" ? "DISAPPROVED" : "APPROVED_LIMITED", topics: [{ topic: pol.topic, type: pol.severity === "disapproved" ? "PROHIBITED" : "LIMITED", evidences: [v.text], constraints: [] }], reviewStartedAt: ctx.now, reviewCompletesAt: ctx.now, pendingOutcome: null, appeal: null, review: null }
        : null,
    });
    result.ids.push(kw.id);
    ctx.ref(kw.id);
    for (const n of negatives)
      if (negativeBlocks(n, v.text))
        result.warnings.push({ index: v.index, keyword: formatKeyword(v.text, v.matchType), negative: formatKeyword(n.text, n.matchType), level: n.level, message: `${NEGATIVE_KEYWORDS.conflictNotification}: ${formatKeyword(v.text, v.matchType)} is blocked by the ${n.level === "AD_GROUP" ? "ad group" : n.level === "CAMPAIGN" ? "campaign" : n.level === "LIST" ? "negative keyword list" : "account"} negative keyword ${formatKeyword(n.text, n.matchType)}` });
  }
  if (result.ids.length) {
    logChange(draft, ctx, {
      customerId: c.customerId,
      resourceType: "AD_GROUP_CRITERION",
      resourceId: result.ids[0]!,
      operation: "CREATE",
      campaignId: c.id,
      adGroupId: g.id,
      changedFields: ["keywords"],
      oldValue: null,
      newValue: { keywords: valid.slice(0, 50).map((v) => formatKeyword(v.text, v.matchType)) },
      summary: valid.length === 1 ? `Keyword ${formatKeyword(valid[0]!.text, valid[0]!.matchType)} added` : `${valid.length} keywords added`,
    });
    g.updatedAt = ctx.now;
    recomputeRsaStrength(draft, g.id);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Negatives
// ---------------------------------------------------------------------------------------------

export function accountNegativeSet(draft: SimState, ctx: Ctx, customer: GoogleCustomer): GoogleSharedSet {
  const existing = customer.accountNegativeKeywordSetId ? draft.google.sharedSets[customer.accountNegativeKeywordSetId] : undefined;
  if (existing) return existing;
  const set = newSharedSet(draft, ctx, customer.id, "ACCOUNT_LEVEL_NEGATIVE_KEYWORDS", "Account-level negative keywords");
  customer.accountNegativeKeywordSetId = set.id;
  return set;
}

export function newSharedSet(draft: SimState, ctx: Ctx, customerId: string, type: GoogleSharedSetType, name: string): GoogleSharedSet {
  const id = googleId(ctx, "sharedSet");
  const set: GoogleSharedSet = { id, customerId, type, name, status: "ENABLED", createdAt: ctx.now };
  draft.google.sharedSets[id] = set;
  return set;
}

function newSharedCriterion(draft: SimState, ctx: Ctx, set: GoogleSharedSet, target: GoogleSharedCriterion["target"]): GoogleSharedCriterion {
  const id = googleId(ctx, "sharedCriterion");
  const sc: GoogleSharedCriterion = { id, customerId: set.customerId, sharedSetId: set.id, target, createdAt: ctx.now };
  draft.google.sharedCriteria[id] = sc;
  return sc;
}

const membersOf = (draft: SimState, setId: string) => Object.values(draft.google.sharedCriteria).filter((s) => s.sharedSetId === setId);

function validateNegatives(items: NegativeItem[], base: string, existingKeys: Set<string>): Array<{ text: string; matchType: KeywordMatchType }> {
  const out: Array<{ text: string; matchType: KeywordMatchType }> = [];
  const seen = new Set(existingKeys);
  items.forEach((it, i) => {
    const n = normalizeItem(it);
    checkKeyword(n.text, `${base}.${i}.text`);
    const k = `${n.matchType}:${n.text}`;
    if (seen.has(k)) googleFail("DUPLICATE_ELEMENT", { field: `${base}.${i}.text`, params: { thing: "negative keywords" }, message: `This negative keyword already exists: ${formatKeyword(n.text, n.matchType)}` });
    seen.add(k);
    out.push(n);
  });
  return out;
}

export type NegativeLevel = "AD_GROUP" | "CAMPAIGN" | "ACCOUNT" | "LIST";

export function addNegativesInternal(draft: SimState, ctx: Ctx, level: NegativeLevel, ownerId: string, items: NegativeItem[], base = "keywords"): { ids: string[] } {
  const ids: string[] = [];
  if (level === "AD_GROUP") {
    const { adGroup: g, campaign: c } = editableAdGroup(draft, ctx, ownerId, "ownerId");
    if (!CAMPAIGN_TYPES[c.type].supportsNegativeKeywords) googleFail("KEYWORDS_NOT_ALLOWED", { field: "level", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
    const existing = keywordsOf(draft, g.id, { negative: true });
    const list = validateNegatives(items, base, new Set(existing.map((k) => (k.target.kind === "KEYWORD" ? `${k.target.matchType}:${k.target.text}` : ""))));
    for (const n of list) ids.push(newAdGroupCriterion(draft, ctx, g, { kind: "KEYWORD", text: n.text, matchType: n.matchType }, { negative: true }).id);
    if (ids.length) logChange(draft, ctx, { customerId: g.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: ids[0]!, operation: "CREATE", campaignId: c.id, adGroupId: g.id, changedFields: ["negativeKeywords"], oldValue: null, newValue: { negativeKeywords: list.slice(0, 50).map((n) => formatKeyword(n.text, n.matchType)) }, summary: `${list.length} ad group negative keyword${list.length === 1 ? "" : "s"} added` });
  } else if (level === "CAMPAIGN") {
    const c = inPath("ownerId", () => editableCampaign(draft, ctx, ownerId));
    if (!CAMPAIGN_TYPES[c.type].supportsNegativeKeywords) googleFail("KEYWORDS_NOT_ALLOWED", { field: "level", params: { type: CAMPAIGN_TYPE_LABEL[c.type] } });
    const existing = Object.values(draft.google.campaignCriteria).filter((x) => x.campaignId === c.id && x.negative && x.target.kind === "KEYWORD");
    const max = c.type === "DISPLAY" || c.type === "VIDEO" ? ACCOUNT_LIMITS.negativeKeywordsPerDisplayOrVideoCampaign : c.type === "PERFORMANCE_MAX" ? ACCOUNT_LIMITS.pmaxNegativeKeywordsPerCampaign : ACCOUNT_LIMITS.negativeKeywordsPerCampaign;
    if (existing.length + items.length > max) googleFail("CAMPAIGN_LIMIT", { field: base, params: { max: max.toLocaleString("en-US"), thing: "negative keywords" } });
    const list = validateNegatives(items, base, new Set(existing.map((k) => (k.target.kind === "KEYWORD" ? `${k.target.matchType}:${k.target.text}` : ""))));
    for (const n of list) ids.push(newCampaignCriterion(draft, ctx, c, { kind: "KEYWORD", text: n.text, matchType: n.matchType }, true, null).id);
    if (ids.length) logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN_CRITERION", resourceId: ids[0]!, operation: "CREATE", campaignId: c.id, adGroupId: null, changedFields: ["negativeKeywords"], oldValue: null, newValue: { negativeKeywords: list.slice(0, 50).map((n) => formatKeyword(n.text, n.matchType)) }, summary: `${list.length} campaign negative keyword${list.length === 1 ? "" : "s"} added` });
  } else if (level === "ACCOUNT") {
    const customer = (() => {
      try {
        return customerFor(draft, ctx, ownerId);
      } catch (e) {
        if (e instanceof SimFailure) throw new SimFailure({ ...e.error, field: "ownerId" });
        throw e;
      }
    })();
    const set = accountNegativeSet(draft, ctx, customer);
    const existing = membersOf(draft, set.id);
    if (existing.length + items.length > ACCOUNT_LIMITS.accountLevelNegativeKeywords) googleFail("ACCOUNT_LIMIT", { field: base, params: { max: ACCOUNT_LIMITS.accountLevelNegativeKeywords.toLocaleString("en-US"), thing: "account-level negative keywords" } });
    const list = validateNegatives(items, base, new Set(existing.map((k) => (k.target.kind === "KEYWORD" ? `${k.target.matchType}:${k.target.text}` : ""))));
    for (const n of list) ids.push(newSharedCriterion(draft, ctx, set, { kind: "KEYWORD", text: n.text, matchType: n.matchType }).id);
    if (ids.length) logChange(draft, ctx, { customerId: customer.id, resourceType: "SHARED_CRITERION", resourceId: ids[0]!, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["negativeKeywords"], oldValue: null, newValue: { negativeKeywords: list.slice(0, 50).map((n) => formatKeyword(n.text, n.matchType)) }, summary: `${list.length} account-level negative keyword${list.length === 1 ? "" : "s"} added` });
  } else {
    const set = editableSet(draft, ctx, ownerId, "NEGATIVE_KEYWORDS", "ownerId");
    const existing = membersOf(draft, set.id);
    if (existing.length + items.length > ACCOUNT_LIMITS.keywordsPerNegativeList) googleFail("TOO_MANY", { field: base, params: { max: ACCOUNT_LIMITS.keywordsPerNegativeList.toLocaleString("en-US"), thing: "keywords per list" } });
    const list = validateNegatives(items, base, new Set(existing.map((k) => (k.target.kind === "KEYWORD" ? `${k.target.matchType}:${k.target.text}` : ""))));
    for (const n of list) ids.push(newSharedCriterion(draft, ctx, set, { kind: "KEYWORD", text: n.text, matchType: n.matchType }).id);
    if (ids.length) logChange(draft, ctx, { customerId: set.customerId, resourceType: "SHARED_CRITERION", resourceId: ids[0]!, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["keywords"], oldValue: null, newValue: { keywords: list.slice(0, 50).map((n) => formatKeyword(n.text, n.matchType)) }, summary: `${list.length} keyword${list.length === 1 ? "" : "s"} added to negative keyword list "${set.name}"` });
  }
  for (const id of ids) ctx.ref(id);
  return { ids };
}

function editableSet(draft: SimState, ctx: Ctx, setId: string, type: GoogleSharedSetType | GoogleSharedSetType[], field = "listId"): GoogleSharedSet {
  const set = draft.google.sharedSets[setId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "list" }, field });
  customerFor(draft, ctx, set.customerId);
  const types = Array.isArray(type) ? type : [type];
  if (!types.includes(set.type)) googleFail("SHARED_SET_TYPE_MISMATCH", { field });
  if (set.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "list" }, field });
  return set;
}

const setsOfType = (draft: SimState, customerId: string, type: GoogleSharedSetType) => Object.values(draft.google.sharedSets).filter((s) => s.customerId === customerId && s.type === type && s.status !== "REMOVED");

function removeSet(draft: SimState, ctx: Ctx, set: GoogleSharedSet, label: string) {
  set.status = "REMOVED";
  for (const c of Object.values(draft.google.campaigns)) {
    if (c.sharedSetIds.includes(set.id)) c.sharedSetIds = c.sharedSetIds.filter((x) => x !== set.id);
    if (c.performanceMax) c.performanceMax.brandExclusionSetIds = c.performanceMax.brandExclusionSetIds.filter((x) => x !== set.id);
    if (c.search) {
      c.search.aiMax.brandExclusionSetIds = c.search.aiMax.brandExclusionSetIds.filter((x) => x !== set.id);
      c.search.aiMax.brandInclusionSetIds = c.search.aiMax.brandInclusionSetIds.filter((x) => x !== set.id);
    }
  }
  for (const g of Object.values(draft.google.adGroups)) if (g.aiMax) g.aiMax.brandInclusionSetIds = g.aiMax.brandInclusionSetIds.filter((x) => x !== set.id);
  logChange(draft, ctx, { customerId: set.customerId, resourceType: "SHARED_SET", resourceId: set.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `${label} "${set.name}" removed` });
  ctx.ref(set.id);
}

function editableCriterion(draft: SimState, ctx: Ctx, id: string, field: string): GoogleAdGroupCriterion {
  const k = draft.google.adGroupCriteria[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "keyword" }, field });
  editableAdGroup(draft, ctx, k.adGroupId, field);
  return k;
}

const zBrand = z.object({ brandName: z.string().min(1).max(80), entityId: z.string().nullable().optional() });

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

export const keywordCommands = [
  defineCommand({
    type: "google.keyword.add",
    description:
      'Add keywords to a Search ad group (also content keywords for Display/Video). Pass `keywords` [{text, matchType?, cpcBid?, finalUrl?}] or `text` with one keyword per line using notation: broad, "phrase", [exact] (+modifiers are treated as broad). Max 80 characters / 10 words. Duplicates (same text + match type) fail with DUPLICATE_KEYWORD. With partialFailure=true, valid keywords are added and errors are returned per index (like the API). Warnings flag conflicts with negative keywords. Returns {ids, errors, warnings}.',
    schema: z.object({ adGroupId: zId, keywords: z.array(zKeywordItem).max(5000).optional(), text: z.string().max(400_000).optional(), partialFailure: z.boolean().default(false), exemptPolicyTopics: zExempt }),
    handler(draft, p, ctx) {
      const { adGroup, campaign } = editableAdGroup(draft, ctx, p.adGroupId);
      const items = [...(p.keywords ?? []), ...(p.text ? parseKeywordLines(p.text) : [])];
      if (!items.length) googleFail("REQUIRED_NONEMPTY_LIST", { field: "keywords", params: { thing: "keyword" } });
      return addKeywordsInternal(draft, ctx, adGroup, campaign, items, { partialFailure: p.partialFailure, exempt: p.exemptPolicyTopics, base: p.keywords ? "keywords" : "text" });
    },
  }),
  defineCommand({
    type: "google.keyword.update",
    description: "Edit a keyword's max CPC, final URLs or tracking template. Keyword text and match type can't be changed (remove the keyword and add a new one, like the UI does when you edit the text).",
    schema: z.object({
      criterionId: zId,
      cpcBid: z.number().nullable().optional(),
      finalUrls: z.array(z.string()).optional(),
      finalMobileUrls: z.array(z.string()).optional(),
      trackingTemplate: z.string().nullable().optional(),
      finalUrlSuffix: z.string().nullable().optional(),
      text: z.string().optional(),
      matchType: zMatchType.optional(),
    }),
    handler(draft, p, ctx) {
      const k = editableCriterion(draft, ctx, p.criterionId, "criterionId");
      if (k.target.kind !== "KEYWORD") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "criterionId", params: { entity: "criterion" } });
      if (k.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "keyword" }, field: "criterionId" });
      if (p.text !== undefined && normalizeKeyword(p.text) !== k.target.text) googleFail("IMMUTABLE_FIELD", { field: "text", params: { entity: "keyword" } });
      if (p.matchType !== undefined && p.matchType !== k.target.matchType) googleFail("IMMUTABLE_FIELD", { field: "matchType", params: { entity: "keyword" } });
      const before = structuredClone(k);
      if (p.cpcBid !== undefined) k.cpcBid = p.cpcBid === null ? null : checkBid(p.cpcBid, "cpcBid");
      if (p.finalUrls !== undefined) k.finalUrls = checkUrls(p.finalUrls, "finalUrls", false);
      if (p.finalMobileUrls !== undefined) k.finalMobileUrls = checkUrls(p.finalMobileUrls, "finalMobileUrls", false);
      if (p.trackingTemplate !== undefined) k.trackingTemplate = checkTrackingTemplate(p.trackingTemplate);
      if (p.finalUrlSuffix !== undefined) k.finalUrlSuffix = checkFinalUrlSuffix(p.finalUrlSuffix);
      k.updatedAt = ctx.now;
      const kw = formatKeyword(k.target.text, k.target.matchType);
      const fields = (["cpcBid", "finalUrls", "finalMobileUrls", "trackingTemplate", "finalUrlSuffix"] as const).filter((f) => JSON.stringify(before[f]) !== JSON.stringify(k[f]));
      if (fields.length)
        logChange(draft, ctx, {
          customerId: k.customerId,
          resourceType: "AD_GROUP_CRITERION",
          resourceId: k.id,
          operation: "UPDATE",
          campaignId: k.campaignId,
          adGroupId: k.adGroupId,
          changedFields: [...fields],
          oldValue: Object.fromEntries(fields.map((f) => [f, before[f]])),
          newValue: Object.fromEntries(fields.map((f) => [f, k[f]])),
          summary: fields.includes("cpcBid") ? `Keyword ${kw} max. CPC changed from ${money(before.cpcBid)} to ${money(k.cpcBid)}` : `Keyword ${kw} ${fields.join(", ")} changed`,
        });
      ctx.ref(k.id);
      return { id: k.id };
    },
  }),
  defineCommand({
    type: "google.keyword.setStatus",
    description: "Enable or pause keywords (bulk). Enabling a keyword that Google paused for low activity resumes it.",
    schema: z.object({ ids: zIds, status: zStatusEP }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const k = editableCriterion(draft, ctx, id, `ids.${i}`);
        if (k.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "keyword" }, field: `ids.${i}` });
        if (k.status === p.status) return;
        const old = k.status;
        k.status = p.status;
        if (p.status === "ENABLED" && k.servingStatus === "PAUSED_LOW_ACTIVITY") k.servingStatus = null;
        k.updatedAt = ctx.now;
        out.push(id);
        const label = k.target.kind === "KEYWORD" ? `Keyword ${formatKeyword(k.target.text, k.target.matchType)}` : "Criterion";
        logChange(draft, ctx, { customerId: k.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: id, operation: "UPDATE", campaignId: k.campaignId, adGroupId: k.adGroupId, changedFields: ["status"], oldValue: { status: old }, newValue: { status: p.status }, summary: `${label} status changed from ${old === "ENABLED" ? "Enabled" : "Paused"} to ${p.status === "ENABLED" ? "Enabled" : "Paused"}` });
        ctx.ref(id);
      });
      const groups = new Set(out.map((id) => draft.google.adGroupCriteria[id]!.adGroupId));
      for (const g of groups) recomputeRsaStrength(draft, g);
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.keyword.remove",
    description: "Remove keywords (bulk). Removed keywords keep their history under 'All'.",
    schema: z.object({ ids: zIds }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const k = editableCriterion(draft, ctx, id, `ids.${i}`);
        if (k.status === "REMOVED") return;
        const old = k.status;
        k.status = "REMOVED";
        k.updatedAt = ctx.now;
        out.push(id);
        const label = k.target.kind === "KEYWORD" ? `${k.negative ? "Negative keyword" : "Keyword"} ${formatKeyword(k.target.text, k.target.matchType)}` : "Criterion";
        logChange(draft, ctx, { customerId: k.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: id, operation: "REMOVE", campaignId: k.campaignId, adGroupId: k.adGroupId, changedFields: ["status"], oldValue: { status: old }, newValue: { status: "REMOVED" }, summary: `${label} removed` });
        ctx.ref(id);
      });
      const groups = new Set(out.map((id) => draft.google.adGroupCriteria[id]!.adGroupId));
      for (const g of groups) recomputeRsaStrength(draft, g);
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.negativeKeyword.add",
    description:
      'Add negative keywords at AD_GROUP, CAMPAIGN (Search, Shopping, Display, Video, PMax), ACCOUNT (Admin > Account settings; applies to Search, Shopping and PMax) or LIST (ownerId = negative keyword list id) level. Negatives don\'t match close variants. Limits: 10,000 per campaign (1,000 Display/Video), 1,000 account-level, 5,000 per list. Pass `keywords` or `text` (one per line with notation).',
    schema: z.object({ level: z.enum(["AD_GROUP", "CAMPAIGN", "ACCOUNT", "LIST"]), ownerId: zId, keywords: z.array(zNegativeItem).max(10_000).optional(), text: z.string().max(400_000).optional() }),
    handler(draft, p, ctx) {
      const items = [...(p.keywords ?? []), ...(p.text ? parseKeywordLines(p.text) : [])];
      if (!items.length) googleFail("REQUIRED_NONEMPTY_LIST", { field: "keywords", params: { thing: "negative keyword" } });
      return addNegativesInternal(draft, ctx, p.level, p.ownerId, items, p.keywords ? "keywords" : "text");
    },
  }),
  defineCommand({
    type: "google.negativeKeyword.remove",
    description: "Remove negative keywords by id (ad group, campaign, list or account-level negatives).",
    schema: z.object({ ids: zIds }),
    handler(draft, p, ctx) {
      const out: string[] = [];
      p.ids.forEach((id, i) => {
        const f = `ids.${i}`;
        const ag = draft.google.adGroupCriteria[id];
        const cc = draft.google.campaignCriteria[id];
        const sc = draft.google.sharedCriteria[id];
        if (ag && ag.negative) {
          editableAdGroup(draft, ctx, ag.adGroupId, f);
          if (ag.status === "REMOVED") return;
          ag.status = "REMOVED";
          logChange(draft, ctx, { customerId: ag.customerId, resourceType: "AD_GROUP_CRITERION", resourceId: id, operation: "REMOVE", campaignId: ag.campaignId, adGroupId: ag.adGroupId, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Ad group negative keyword ${ag.target.kind === "KEYWORD" ? formatKeyword(ag.target.text, ag.target.matchType) : ""} removed` });
        } else if (cc && cc.negative && cc.target.kind === "KEYWORD") {
          inPath(f, () => editableCampaign(draft, ctx, cc.campaignId));
          delete draft.google.campaignCriteria[id];
          logChange(draft, ctx, { customerId: cc.customerId, resourceType: "CAMPAIGN_CRITERION", resourceId: id, operation: "REMOVE", campaignId: cc.campaignId, adGroupId: null, changedFields: ["status"], oldValue: { keyword: formatKeyword(cc.target.text, cc.target.matchType) }, newValue: null, summary: `Campaign negative keyword ${formatKeyword(cc.target.text, cc.target.matchType)} removed` });
        } else if (sc && sc.target.kind === "KEYWORD") {
          const set = draft.google.sharedSets[sc.sharedSetId];
          if (set) customerFor(draft, ctx, set.customerId);
          delete draft.google.sharedCriteria[id];
          logChange(draft, ctx, { customerId: sc.customerId, resourceType: "SHARED_CRITERION", resourceId: id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["keyword"], oldValue: { keyword: formatKeyword(sc.target.text, sc.target.matchType) }, newValue: null, summary: `Negative keyword ${formatKeyword(sc.target.text, sc.target.matchType)} removed${set?.type === "NEGATIVE_KEYWORDS" ? ` from list "${set.name}"` : " (account level)"}` });
        } else googleFail("RESOURCE_NOT_FOUND", { params: { entity: "negative keyword" }, field: f });
        out.push(id);
        ctx.ref(id);
      });
      return { ids: out };
    },
  }),
  defineCommand({
    type: "google.negativeKeywordList.create",
    description: "Create a negative keyword list (Tools > Shared library > Exclusion lists). Up to 20 lists per account, 5,000 keywords each. Apply lists to campaigns with google.campaign.setSharedSets.",
    schema: z.object({ customerId: zId, name: z.string(), keywords: z.array(zNegativeItem).max(5000).default([]), text: z.string().optional(), campaignIds: z.array(zId).default([]) }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 255);
      const lists = setsOfType(draft, p.customerId, "NEGATIVE_KEYWORDS");
      if (lists.some((l) => l.name.toLowerCase() === name.toLowerCase())) googleFail("NEGATIVE_LIST_DUPLICATE_NAME", { field: "name" });
      if (lists.length >= ACCOUNT_LIMITS.negativeKeywordListsPerAccount) googleFail("NEGATIVE_LIST_LIMIT");
      const items = [...p.keywords, ...(p.text ? parseKeywordLines(p.text) : [])];
      if (items.length > ACCOUNT_LIMITS.keywordsPerNegativeList) googleFail("TOO_MANY", { field: "keywords", params: { max: ACCOUNT_LIMITS.keywordsPerNegativeList.toLocaleString("en-US"), thing: "keywords per list" } });
      const list = validateNegatives(items, "keywords", new Set());
      const set = newSharedSet(draft, ctx, p.customerId, "NEGATIVE_KEYWORDS", name);
      for (const n of list) newSharedCriterion(draft, ctx, set, { kind: "KEYWORD", text: n.text, matchType: n.matchType });
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "SHARED_SET", resourceId: set.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name"], oldValue: null, newValue: { name, keywords: list.length }, summary: `Negative keyword list "${name}" created with ${list.length} keyword${list.length === 1 ? "" : "s"}` });
      p.campaignIds.forEach((cid, i) => inPath(`campaignIds.${i}`, () => attachSharedSet(draft, ctx, editableCampaign(draft, ctx, cid), set)));
      ctx.ref(set.id);
      return { id: set.id };
    },
  }),
  defineCommand({
    type: "google.negativeKeywordList.update",
    description: "Rename a negative keyword list, add keywords, or remove keywords (by shared criterion id or by notation text).",
    schema: z.object({ listId: zId, name: z.string().optional(), add: z.array(zNegativeItem).max(5000).optional(), remove: z.array(z.string()).max(5000).optional() }),
    handler(draft, p, ctx) {
      const set = editableSet(draft, ctx, p.listId, "NEGATIVE_KEYWORDS");
      if (p.name !== undefined) {
        const name = checkName(p.name, 255);
        if (setsOfType(draft, set.customerId, "NEGATIVE_KEYWORDS").some((l) => l.id !== set.id && l.name.toLowerCase() === name.toLowerCase())) googleFail("NEGATIVE_LIST_DUPLICATE_NAME", { field: "name" });
        if (name !== set.name) {
          logChange(draft, ctx, { customerId: set.customerId, resourceType: "SHARED_SET", resourceId: set.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["name"], oldValue: { name: set.name }, newValue: { name }, summary: `Negative keyword list renamed from "${set.name}" to "${name}"` });
          set.name = name;
        }
      }
      let removed = 0;
      if (p.remove?.length) {
        const members = membersOf(draft, set.id);
        p.remove.forEach((r, i) => {
          const byId = members.find((m) => m.id === r);
          const n = byId ? null : normalizeItem({ text: r });
          const hit = byId ?? members.find((m) => m.target.kind === "KEYWORD" && n && m.target.text === n.text && m.target.matchType === n.matchType);
          if (!hit) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "keyword" }, field: `remove.${i}` });
          delete draft.google.sharedCriteria[hit.id];
          removed++;
        });
        logChange(draft, ctx, { customerId: set.customerId, resourceType: "SHARED_CRITERION", resourceId: set.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["keywords"], oldValue: { removed }, newValue: null, summary: `${removed} keyword${removed === 1 ? "" : "s"} removed from negative keyword list "${set.name}"` });
      }
      const added = p.add?.length ? addNegativesInternal(draft, ctx, "LIST", set.id, p.add, "add").ids : [];
      ctx.ref(set.id);
      return { id: set.id, added, removed };
    },
  }),
  defineCommand({
    type: "google.negativeKeywordList.remove",
    description: "Remove a negative keyword list. It's detached from every campaign it was applied to.",
    schema: z.object({ listId: zId }),
    handler(draft, p, ctx) {
      const set = editableSet(draft, ctx, p.listId, "NEGATIVE_KEYWORDS");
      removeSet(draft, ctx, set, "Negative keyword list");
      return { id: set.id };
    },
  }),
  defineCommand({
    type: "google.campaign.setSharedSets",
    description:
      "Apply or detach shared lists on a campaign: negative keyword lists (Search, Shopping, Display, Video, PMax), placement exclusion lists (Display, Video, Demand Gen, PMax), brand lists (PMax brand exclusions; Search AI Max brand exclusions).",
    schema: z.object({ campaignId: zId, add: z.array(zId).default([]), remove: z.array(zId).default([]) }),
    handler(draft, p, ctx) {
      const c = editableCampaign(draft, ctx, p.campaignId);
      p.add.forEach((id, i) => {
        const set = draft.google.sharedSets[id];
        if (!set || set.customerId !== c.customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "list" }, field: `add.${i}` });
        if (set.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "list" }, field: `add.${i}` });
        inPath(`add.${i}`, () => attachSharedSet(draft, ctx, c, set));
      });
      p.remove.forEach((id) => {
        const set = draft.google.sharedSets[id];
        if (!c.sharedSetIds.includes(id) || !set) return;
        c.sharedSetIds = c.sharedSetIds.filter((x) => x !== id);
        if (c.performanceMax) c.performanceMax.brandExclusionSetIds = c.performanceMax.brandExclusionSetIds.filter((x) => x !== id);
        if (c.search) c.search.aiMax.brandExclusionSetIds = c.search.aiMax.brandExclusionSetIds.filter((x) => x !== id);
        logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: ["sharedSetIds"], oldValue: { sharedSetId: id }, newValue: null, summary: `List "${set.name}" removed from campaign` });
      });
      c.updatedAt = ctx.now;
      ctx.ref(c.id);
      return { id: c.id, sharedSetIds: c.sharedSetIds };
    },
  }),
  defineCommand({
    type: "google.searchTerm.addAsKeyword",
    description: "Search terms report action: add a search term as a keyword in an ad group (source: Search terms report).",
    schema: z.object({ adGroupId: zId, searchTerm: z.string().min(1), matchType: zMatchType.default("EXACT"), cpcBid: z.number().nullable().optional() }),
    handler(draft, p, ctx) {
      const { adGroup, campaign } = editableAdGroup(draft, ctx, p.adGroupId);
      const r = addKeywordsInternal(draft, ctx, adGroup, campaign, [{ text: p.searchTerm, matchType: p.matchType, cpcBid: p.cpcBid }], { source: "SEARCH_TERMS_REPORT", base: "searchTerm" });
      return { id: r.ids[0], warnings: r.warnings };
    },
  }),
  defineCommand({
    type: "google.searchTerm.addAsNegative",
    description: "Search terms report action: add a search term as a negative keyword at ad group, campaign, account or list level.",
    schema: z.object({ level: z.enum(["AD_GROUP", "CAMPAIGN", "ACCOUNT", "LIST"]), ownerId: zId, searchTerm: z.string().min(1), matchType: zMatchType.default("EXACT") }),
    handler(draft, p, ctx) {
      const r = addNegativesInternal(draft, ctx, p.level, p.ownerId, [{ text: p.searchTerm, matchType: p.matchType }], "searchTerm");
      return { id: r.ids[0] };
    },
  }),
  defineCommand({
    type: "google.brandList.create",
    description: "Create a brand list (Shared library > Brand lists) for Performance Max brand exclusions and AI Max brand inclusions/exclusions. Brands not in Google's database can be added as unverified (exclusions only).",
    schema: z.object({ customerId: zId, name: z.string(), brands: z.array(zBrand).max(1000).default([]) }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 255);
      if (setsOfType(draft, p.customerId, "BRAND_LIST").some((l) => l.name.toLowerCase() === name.toLowerCase())) googleFail("NEGATIVE_LIST_DUPLICATE_NAME", { field: "name" });
      const set = newSharedSet(draft, ctx, p.customerId, "BRAND_LIST", name);
      addBrands(draft, ctx, set, p.brands, "brands");
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "SHARED_SET", resourceId: set.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name"], oldValue: null, newValue: { name, brands: p.brands.length }, summary: `Brand list "${name}" created with ${p.brands.length} brand${p.brands.length === 1 ? "" : "s"}` });
      ctx.ref(set.id);
      return { id: set.id };
    },
  }),
  defineCommand({
    type: "google.brandList.update",
    description: "Rename a brand list or add/remove brands (remove by shared criterion id or brand name).",
    schema: z.object({ listId: zId, name: z.string().optional(), add: z.array(zBrand).default([]), remove: z.array(z.string()).default([]) }),
    handler(draft, p, ctx) {
      const set = editableSet(draft, ctx, p.listId, "BRAND_LIST");
      if (p.name !== undefined) set.name = checkName(p.name, 255);
      const members = membersOf(draft, set.id);
      p.remove.forEach((r, i) => {
        const hit = members.find((m) => m.id === r || (m.target.kind === "BRAND" && m.target.brandName.toLowerCase() === r.toLowerCase()));
        if (!hit) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "brand" }, field: `remove.${i}` });
        delete draft.google.sharedCriteria[hit.id];
      });
      addBrands(draft, ctx, set, p.add, "add");
      logChange(draft, ctx, { customerId: set.customerId, resourceType: "SHARED_SET", resourceId: set.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["brands"], oldValue: null, newValue: { added: p.add.length, removed: p.remove.length }, summary: `Brand list "${set.name}" updated` });
      ctx.ref(set.id);
      return { id: set.id };
    },
  }),
  defineCommand({
    type: "google.brandList.remove",
    description: "Remove a brand list; it's detached from campaigns and ad groups.",
    schema: z.object({ listId: zId }),
    handler(draft, p, ctx) {
      const set = editableSet(draft, ctx, p.listId, "BRAND_LIST");
      removeSet(draft, ctx, set, "Brand list");
      return { id: set.id };
    },
  }),
  defineCommand({
    type: "google.placementExclusionList.create",
    description: "Create a placement exclusion list (websites, YouTube channels/videos, apps). Up to 20 lists, 65,000 placements each. Apply with google.campaign.setSharedSets.",
    schema: z.object({ customerId: zId, name: z.string(), placements: z.array(z.string()).max(65_000).default([]) }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 255);
      const lists = setsOfType(draft, p.customerId, "NEGATIVE_PLACEMENTS");
      if (lists.some((l) => l.name.toLowerCase() === name.toLowerCase())) googleFail("NEGATIVE_LIST_DUPLICATE_NAME", { field: "name" });
      if (lists.length >= ACCOUNT_LIMITS.sharedPlacementExclusionLists) googleFail("ACCOUNT_LIMIT", { params: { max: ACCOUNT_LIMITS.sharedPlacementExclusionLists, thing: "placement exclusion lists" } });
      const set = newSharedSet(draft, ctx, p.customerId, "NEGATIVE_PLACEMENTS", name);
      addPlacements(draft, ctx, set, p.placements, "placements");
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "SHARED_SET", resourceId: set.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name"], oldValue: null, newValue: { name, placements: p.placements.length }, summary: `Placement exclusion list "${name}" created` });
      ctx.ref(set.id);
      return { id: set.id };
    },
  }),
  defineCommand({
    type: "google.placementExclusionList.update",
    description: "Rename a placement exclusion list or add/remove placements.",
    schema: z.object({ listId: zId, name: z.string().optional(), add: z.array(z.string()).default([]), remove: z.array(z.string()).default([]) }),
    handler(draft, p, ctx) {
      const set = editableSet(draft, ctx, p.listId, "NEGATIVE_PLACEMENTS");
      if (p.name !== undefined) set.name = checkName(p.name, 255);
      const members = membersOf(draft, set.id);
      p.remove.forEach((r, i) => {
        const t = members.find((m) => m.id === r) ? null : placementTarget(r, `remove.${i}`);
        const hit = members.find((m) => m.id === r || (t && JSON.stringify(m.target) === JSON.stringify(t)));
        if (!hit) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "placement" }, field: `remove.${i}` });
        delete draft.google.sharedCriteria[hit.id];
      });
      addPlacements(draft, ctx, set, p.add, "add");
      logChange(draft, ctx, { customerId: set.customerId, resourceType: "SHARED_SET", resourceId: set.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["placements"], oldValue: null, newValue: { added: p.add.length, removed: p.remove.length }, summary: `Placement exclusion list "${set.name}" updated` });
      ctx.ref(set.id);
      return { id: set.id };
    },
  }),
  defineCommand({
    type: "google.placementExclusionList.remove",
    description: "Remove a placement exclusion list; it's detached from campaigns.",
    schema: z.object({ listId: zId }),
    handler(draft, p, ctx) {
      const set = editableSet(draft, ctx, p.listId, "NEGATIVE_PLACEMENTS");
      removeSet(draft, ctx, set, "Placement exclusion list");
      return { id: set.id };
    },
  }),
];

function addBrands(draft: SimState, ctx: Ctx, set: GoogleSharedSet, brands: Array<z.infer<typeof zBrand>>, base: string) {
  const existing = new Set(membersOf(draft, set.id).map((m) => (m.target.kind === "BRAND" ? m.target.brandName.toLowerCase() : "")));
  brands.forEach((b, i) => {
    const n = b.brandName.trim();
    if (!n) googleFail("EMPTY", { field: `${base}.${i}.brandName` });
    if (existing.has(n.toLowerCase())) googleFail("DUPLICATE_ELEMENT", { field: `${base}.${i}.brandName`, params: { thing: "brands" } });
    existing.add(n.toLowerCase());
    newSharedCriterion(draft, ctx, set, { kind: "BRAND", brandName: n, entityId: b.entityId ?? null });
  });
}

function addPlacements(draft: SimState, ctx: Ctx, set: GoogleSharedSet, placements: string[], base: string) {
  const members = membersOf(draft, set.id);
  if (members.length + placements.length > ACCOUNT_LIMITS.exclusionsPerPlacementList) googleFail("TOO_MANY", { field: base, params: { max: ACCOUNT_LIMITS.exclusionsPerPlacementList.toLocaleString("en-US"), thing: "placements" } });
  const seen = new Set(members.map((m) => JSON.stringify(m.target)));
  placements.forEach((pl, i) => {
    const t = placementTarget(pl, `${base}.${i}`);
    const k = JSON.stringify(t);
    if (seen.has(k)) googleFail("DUPLICATE_ELEMENT", { field: `${base}.${i}`, params: { thing: "placements" } });
    seen.add(k);
    const target: GoogleSharedCriterion["target"] = t.kind === "YOUTUBE_CHANNEL" ? { kind: "YOUTUBE_CHANNEL", channelId: t.channelId } : t.kind === "YOUTUBE_VIDEO" ? { kind: "PLACEMENT", url: `youtube.com/watch?v=${t.videoId}` } : { kind: "PLACEMENT", url: t.kind === "PLACEMENT" ? t.url : pl };
    newSharedCriterion(draft, ctx, set, target);
  });
}

/** Attach a shared set to a campaign with type checks. */
export function attachSharedSet(draft: SimState, ctx: Ctx, c: GoogleCampaign, set: GoogleSharedSet): void {
  const t = c.type;
  const ok =
    (set.type === "NEGATIVE_KEYWORDS" && CAMPAIGN_TYPES[t].supportsNegativeKeywords) ||
    (set.type === "NEGATIVE_PLACEMENTS" && ["DISPLAY", "VIDEO", "DEMAND_GEN", "PERFORMANCE_MAX"].includes(t)) ||
    (set.type === "BRAND_LIST" && (t === "PERFORMANCE_MAX" || t === "SEARCH")) ||
    (set.type === "WEBPAGE_LIST" && (t === "SEARCH" || t === "PERFORMANCE_MAX"));
  if (!ok) googleFail("SHARED_SET_TYPE_MISMATCH");
  if (c.sharedSetIds.includes(set.id)) return;
  const sameType = c.sharedSetIds.map((id) => draft.google.sharedSets[id]).filter((s) => s?.type === set.type).length;
  if (set.type === "NEGATIVE_KEYWORDS" && sameType >= ACCOUNT_LIMITS.negativeKeywordListsPerAccount) googleFail("TOO_MANY", { params: { max: ACCOUNT_LIMITS.negativeKeywordListsPerAccount, thing: "negative keyword lists" } });
  c.sharedSetIds.push(set.id);
  if (set.type === "BRAND_LIST") {
    if (c.performanceMax && !c.performanceMax.brandExclusionSetIds.includes(set.id)) c.performanceMax.brandExclusionSetIds.push(set.id);
    if (c.search && !c.search.aiMax.brandExclusionSetIds.includes(set.id)) c.search.aiMax.brandExclusionSetIds.push(set.id);
  }
  logChange(draft, ctx, { customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null, changedFields: ["sharedSetIds"], oldValue: null, newValue: { sharedSetId: set.id }, summary: `List "${set.name}" applied to campaign` });
}

export { FIELD_LIMITS };
