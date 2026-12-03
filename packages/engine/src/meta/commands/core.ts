// OWNER: meta commands team. The commit engine shared by every campaign / ad set / ad command:
//   - entity builders (defaults that mirror the Ads Manager creation flow)
//   - stage(): save changes as a draft (lenient validation)
//   - commitBatch(): validate a set of changes with FULL validation, then apply them live
//     (publish semantics: first publish, significant edits / learning reset, re-review, creative
//     snapshots, advantage_state). Used by meta.drafts.publish and by every live (API) write.
import type { Ctx, SimError, SimState } from "../../core/types.ts";
import type { MetaAd, MetaAdCreative, MetaAdSet, MetaCampaign, MetaLevel, MetaCreativeSpec, MetaAdEditable, MetaAdSetEditable, MetaCampaignEditable } from "../types.ts";
import {
  adSetsOf,
  adsOf,
  computeAdvantageState,
  emptyCreativeSpec,
  emptyDeliveryRuntime,
  emptyLearningState,
  emptyReview,
  newMetaId,
  significantEdits,
  withDraft,
  LEVEL_LABEL,
  defaultAttribution,
  defaultAudience,
  defaultPlacements,
} from "../model.ts";
import { OBJECTIVES, PERFORMANCE_GOALS, defaultGoalFor, LOCATIONS_REQUIRING_APP, LOCATIONS_USING_DATASET, type MetaConversionLocation } from "../spec/objectives.ts";
import { PLACEMENTS } from "../spec/placements.ts";
import { CTAS_BY_DESTINATION, type MetaAdDestination, type MetaCtaType } from "../spec/creative.ts";
import { COUNTRIES } from "../spec/targeting.ts";
import { err, raise, same, defaultEnhancements, metaAccount } from "./shared.ts";
import { validateAd, validateAdSet, validateCampaign, audienceCountries, type ValidationMode, type VCtx } from "./validate.ts";
import { submitForReview } from "./review.ts";
import { estimateTargetingSize } from "./audience-size.ts";

export type AnyEntity = MetaCampaign | MetaAdSet | MetaAd;
export interface Item {
  level: MetaLevel;
  id: string;
  changes: Record<string, unknown>;
}
const ORDER: Record<MetaLevel, number> = { campaign: 0, adset: 1, ad: 2 };
const EU = new Set(COUNTRIES.filter((c) => c.eu).map((c) => c.key));

export function rawEntity(state: SimState, level: MetaLevel, id: string): AnyEntity | undefined {
  return level === "campaign" ? state.meta.campaigns[id] : level === "adset" ? state.meta.adSets[id] : state.meta.ads[id];
}

export function requireEntity(state: SimState, ctx: Ctx, level: MetaLevel, id: string): AnyEntity {
  const e = rawEntity(state, level, id);
  if (!e) raise(err(ctx, "notFound", { id }, level === "campaign" ? "campaignId" : level === "adset" ? "adSetId" : "adId"));
  return e;
}

// ---------------------------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------------------------

export function defaultEventFor(objective: MetaCampaignEditable["objective"], loc: MetaConversionLocation): NonNullable<MetaAdSetEditable["conversionEvent"]>["eventName"] {
  if (loc === "APP") return "fb_mobile_purchase";
  if (objective === "OUTCOME_LEADS") return "Lead";
  if (objective === "OUTCOME_ENGAGEMENT") return "ViewContent";
  return "Purchase";
}

export function defaultDestination(loc: MetaConversionLocation, goal: MetaAdSetEditable["performanceGoal"], messagingApps: string[]): MetaAdDestination {
  switch (loc) {
    case "APP":
      return "APP";
    case "MESSAGING_APPS":
      return messagingApps[0] === "whatsapp" ? "WHATSAPP" : messagingApps[0] === "instagram" ? "INSTAGRAM_DIRECT" : "MESSENGER";
    case "INSTANT_FORMS":
    case "INSTANT_FORMS_AND_MESSENGER":
      return "INSTANT_FORM";
    case "CALLS":
      return "PHONE_CALL";
    case "FACEBOOK_PAGE":
      return "FACEBOOK_PAGE";
    case "INSTAGRAM_OR_FACEBOOK":
      return goal === "VISIT_INSTAGRAM_PROFILE" ? "INSTAGRAM_PROFILE" : "FACEBOOK_PAGE";
    default:
      return "WEBSITE";
  }
}

export function defaultCtaFor(dest: MetaAdDestination, objective: MetaCampaignEditable["objective"]): MetaCtaType {
  const list = CTAS_BY_DESTINATION[dest] ?? CTAS_BY_DESTINATION.NONE!;
  if (dest === "WEBSITE" && objective === "OUTCOME_SALES") return "SHOP_NOW";
  if (dest === "INSTANT_FORM") return "SIGN_UP";
  return list.includes("LEARN_MORE") ? "LEARN_MORE" : list[0]!;
}

export function defaultCreativeFor(state: SimState, ctx: Ctx, adSet: MetaAdSetEditable & { accountId: string }, campaign: MetaCampaignEditable): MetaCreativeSpec {
  const acct = state.accounts[adSet.accountId];
  const brand = acct ? state.brands[acct.brandId] : undefined;
  const spec = emptyCreativeSpec();
  const dest = defaultDestination(adSet.conversionLocation, adSet.performanceGoal, adSet.messagingApps);
  spec.destination.type = dest;
  spec.callToAction = defaultCtaFor(dest, campaign.objective);
  if (dest === "WEBSITE") spec.destination.url = brand?.website ?? null;
  if (dest === "PHONE_CALL") spec.destination.phoneNumber = brand?.identity?.phone ?? null;
  if (dest === "APP") spec.destination.appId = adSet.appId;
  if (campaign.catalogId) {
    spec.format = "CATALOG";
    spec.catalog = { catalogId: campaign.catalogId, productSetId: adSet.productSetId, mediaStyle: "carousel" };
  }
  if (ctx.actor === "user") spec.enhancements = defaultEnhancements();
  return spec;
}

/** Remove manual positions not available for the objective (Ads Manager greys them out). */
export function filterPositions(placements: MetaAdSetEditable["placements"], objective: string): MetaAdSetEditable["placements"] {
  if (placements.mode !== "manual") return placements;
  const positions = placements.positions.filter((p) => !PLACEMENTS[p].excludedObjectives?.includes(objective));
  return { ...placements, positions, platforms: [...new Set(positions.map((p) => PLACEMENTS[p].platform))] };
}

/** Fill DSA beneficiary/payer with the Page name when the audience reaches the EU (Meta prefills it). */
export function fillDsa(state: SimState, s: MetaAdSetEditable & { accountId: string }): void {
  if (!audienceCountries(s.audience).some((c) => EU.has(c))) return;
  const settings = state.meta.accounts[s.accountId];
  const page = state.meta.pages[s.pageId ?? settings?.defaultPageId ?? ""];
  if (!s.dsaBeneficiary && page) s.dsaBeneficiary = page.name;
  if (!s.dsaPayor && page) s.dsaPayor = page.name;
}

export function seedAudienceSize(state: SimState, s: MetaAdSet): void {
  const campaign = state.meta.campaigns[s.campaignId];
  const est = estimateTargetingSize(state, s.accountId, s.audience, { specialAdCategories: campaign?.specialAdCategories, placements: s.placements });
  s.audienceSize = { lower: est.lower, upper: est.upper };
}

// ---------------------------------------------------------------------------------------------
// Validation dispatch
// ---------------------------------------------------------------------------------------------

type Overlay = Map<string, Record<string, unknown>>;

function effective<T extends AnyEntity>(e: T, overlay: Overlay, useDraft: boolean): T {
  const base = useDraft ? withDraft(e as never) as T : e;
  const ch = overlay.get(e.id);
  return ch ? ({ ...base, ...ch } as T) : base;
}

/** Validate one entity in the context of (possibly overlaid) parents/siblings. */
export function validateEntity(v: VCtx, level: MetaLevel, id: string, overlay: Overlay, useDraft: boolean): SimError[] {
  const s = v.state;
  const out: SimError[] = [];
  const raw = rawEntity(s, level, id);
  if (!raw) return [err(v.ctx, "notFound", { id })];
  const eff = effective(raw, overlay, useDraft);
  if (raw.status === "DELETED") return [err(v.ctx, "deleted", { level: LEVEL_LABEL[level] })];
  if (raw.status === "ARCHIVED") {
    const ch = overlay.get(id) ?? {};
    if (Object.keys(ch).some((k) => k !== "name")) return [err(v.ctx, "archived", { level: LEVEL_LABEL[level] })];
  }
  const published = raw.publishedAt ? raw : null;
  if (level === "campaign") {
    const c = eff as MetaCampaign;
    const sets = adSetsOf(s, c.id).map((x) => effective(x, overlay, useDraft));
    out.push(...validateCampaign(v, c, published as MetaCampaign | null, sets));
  } else if (level === "adset") {
    const a = eff as MetaAdSet;
    const parentRaw = s.meta.campaigns[a.campaignId];
    if (!parentRaw) return [err(v.ctx, "notFound", { id: a.campaignId }, "campaignId")];
    if (parentRaw.status === "DELETED") return [err(v.ctx, "deleted", { level: "campaign" }, "campaignId")];
    const parent = effective(parentRaw, overlay, useDraft);
    const siblings = adSetsOf(s, a.campaignId).map((x) => (x.id === a.id ? a : effective(x, overlay, useDraft)));
    out.push(...validateAdSet(v, a, parent, published as MetaAdSet | null, siblings));
  } else {
    const ad = eff as MetaAd;
    const setRaw = s.meta.adSets[ad.adSetId];
    const campRaw = s.meta.campaigns[ad.campaignId];
    if (!setRaw || !campRaw) return [err(v.ctx, "notFound", { id: ad.adSetId }, "adSetId")];
    if (setRaw.status === "DELETED") return [err(v.ctx, "deleted", { level: "ad set" }, "adSetId")];
    out.push(...validateAd(v, ad, effective(setRaw, overlay, useDraft), effective(campRaw, overlay, useDraft), published as MetaAd | null));
  }
  return out;
}

export function vctx(state: SimState, ctx: Ctx, mode: ValidationMode): VCtx {
  return { state, ctx, mode, now: ctx.now };
}

/** Lenient check after staging/creating a draft: throws the first error. */
export function lenientCheck(draft: SimState, ctx: Ctx, items: { level: MetaLevel; id: string }[], prefix?: (level: MetaLevel) => string): void {
  for (const it of items) {
    const errors = validateEntity(vctx(draft, ctx, "lenient"), it.level, it.id, new Map(), true);
    if (errors.length) raise(prefix ? { ...errors[0]!, field: errors[0]!.field ? `${prefix(it.level)}.${errors[0]!.field}` : prefix(it.level) } : errors[0]!);
  }
}

// ---------------------------------------------------------------------------------------------
// Staging (drafts)
// ---------------------------------------------------------------------------------------------

/** Save changes as drafts: unpublished entities get the changes directly; published ones get
 * `draft.changes`. Then lenient validation. */
export function stageItems(draft: SimState, ctx: Ctx, items: Item[]): void {
  for (const it of items) {
    const e = rawEntity(draft, it.level, it.id)!;
    if (e.publishedAt === null) {
      Object.assign(e, it.changes);
      e.updatedAt = ctx.now;
    } else {
      const merged: Record<string, unknown> = { ...((e.draft?.changes as Record<string, unknown>) ?? {}) };
      for (const [k, val] of Object.entries(it.changes)) {
        if (same((e as unknown as Record<string, unknown>)[k], val)) delete merged[k];
        else merged[k] = val;
      }
      e.draft = Object.keys(merged).length ? ({ changes: merged, createdAt: e.draft?.createdAt ?? ctx.now, updatedAt: ctx.now, actor: ctx.actor } as never) : null;
      e.updatedAt = ctx.now;
    }
    ctx.ref(it.id);
  }
  lenientCheck(draft, ctx, items);
}

// ---------------------------------------------------------------------------------------------
// Commit (publish / live write)
// ---------------------------------------------------------------------------------------------

export interface CommitResult {
  published: { level: MetaLevel; id: string }[];
  reviewSubmitted: string[];
  learningReset: string[];
}

export interface ItemErrors {
  level: MetaLevel;
  id: string;
  name: string;
  errors: SimError[];
}

/** Full validation of a batch without mutating. */
export function validateBatch(state: SimState, ctx: Ctx, items: Item[], useDraft: boolean): ItemErrors[] {
  const overlay: Overlay = new Map(items.map((i) => [i.id, i.changes]));
  const ids = new Set(items.map((i) => i.id));
  const v = vctx(state, ctx, "full");
  const out: ItemErrors[] = [];
  for (const it of [...items].sort((a, b) => ORDER[a.level] - ORDER[b.level])) {
    const raw = rawEntity(state, it.level, it.id);
    const errors: SimError[] = [];
    if (raw) {
      const parentIds = it.level === "adset" ? [[(raw as MetaAdSet).campaignId, "campaign"]] : it.level === "ad" ? [[(raw as MetaAd).campaignId, "campaign"], [(raw as MetaAd).adSetId, "ad set"]] : [];
      for (const [pid, plabel] of parentIds) {
        const p = state.meta.campaigns[pid!] ?? state.meta.adSets[pid!];
        if (p && p.publishedAt === null && !ids.has(pid!)) errors.push(err(ctx, "parentNotPublished", { parent: plabel!, level: LEVEL_LABEL[it.level] }, it.level === "ad" ? "adSetId" : "campaignId"));
      }
    }
    if (!errors.length) errors.push(...validateEntity(v, it.level, it.id, overlay, useDraft));
    const eff = raw ? effective(raw, overlay, useDraft) : null;
    if (errors.length) out.push({ level: it.level, id: it.id, name: eff?.name ?? it.id, errors });
  }
  return out;
}

function resetLearning(s: MetaAdSet, now: string): boolean {
  if (s.publishedAt === null) return false;
  s.learning.lastSignificantEditAt = now;
  s.learning.resetCount += 1;
  if (PERFORMANCE_GOALS[s.performanceGoal].learningPhase) {
    s.learning.phase = "learning";
    s.learning.startedAt = now;
    s.learning.eventsSinceStart = 0;
    s.learning.exitedAt = null;
    s.learning.limitedReason = null;
  } else s.learning.phase = "not_applicable";
  return true;
}

export { resetLearning };

function snapshotCreative(draft: SimState, ctx: Ctx, ad: MetaAd): void {
  if (ad.creativeId) {
    const old = draft.meta.creatives[ad.creativeId];
    if (old) old.adIds = old.adIds.filter((x) => x !== ad.id);
  }
  // Reuse an identical ad creative (e.g. one made with meta.creative.create and passed as creativeId),
  // like the Marketing API's creative: {creative_id}; otherwise snapshot a new one.
  const matches = (c: MetaAdCreative | undefined) => !!c && c.accountId === ad.accountId && same(c.spec, ad.creative) && same(c.identity, ad.identity);
  const pinned = ad.creativeId ? draft.meta.creatives[ad.creativeId] : undefined;
  const reuse = matches(pinned) ? pinned : Object.values(draft.meta.creatives).find((c) => c.adIds.length === 0 && matches(c));
  if (reuse) {
    reuse.adIds.push(ad.id);
    ad.creativeId = reuse.id;
  } else {
    const id = newMetaId(draft, ctx, "creative");
    draft.meta.creatives[id] = { id, accountId: ad.accountId, name: `${ad.name} ${ctx.now.slice(0, 10)}-${id.slice(-6)}`, spec: structuredClone(ad.creative), identity: { ...ad.identity }, createdAt: ctx.now, adIds: [ad.id] };
    ad.creativeId = id;
  }
  // Ad ("dark") post shown in the feed; existing posts are reused.
  if (ad.creative.format === "EXISTING_POST" && ad.creative.existingPost) {
    ad.postId = ad.creative.existingPost.postId;
    return;
  }
  const pageId = ad.identity.pageId;
  if (!pageId) return;
  const postId = `${pageId}_${newMetaId(draft, ctx, "post")}`;
  draft.meta.posts[postId] = {
    id: postId,
    platform: "facebook",
    pageId,
    instagramAccountId: ad.identity.instagramAccountId,
    kind: "ad",
    message: ad.creative.primaryTexts[0] ?? "",
    media: ad.creative.format === "CAROUSEL" ? (ad.creative.carousel?.cards.map((c) => c.media) ?? []) : ad.creative.media.slice(0, 10),
    link: ad.creative.destination.url,
    createdAt: ctx.now,
    engagement: { reactions: 0, comments: 0, shares: 0, saves: 0 },
    comments: [],
    eligibleForAds: false,
  };
  ad.postId = postId;
}

export function recomputeAdvantage(draft: SimState, campaignId: string): void {
  const c = draft.meta.campaigns[campaignId];
  if (!c) return;
  c.advantageState = computeAdvantageState(c, adSetsOf(draft, campaignId).filter((s) => s.publishedAt !== null || c.publishedAt === null));
}

/**
 * Validate (full) and apply a batch of changes live. `fromDrafts`: the changes come from
 * entity drafts (publish), so drafts are cleared; otherwise existing UI drafts are kept.
 * On validation failure: publish -> publishBlocked with every error; live -> the first error.
 */
export function commitBatch(draft: SimState, ctx: Ctx, items: Item[], opts: { fromDrafts: boolean; aggregate?: boolean; forceLearningReset?: boolean; fieldPrefix?: (level: MetaLevel) => string }): CommitResult {
  const { settings } = metaAccount(draft, ctx, rawEntity(draft, items[0]!.level, items[0]!.id)!.accountId);
  const acct = draft.accounts[settings.accountId]!;
  if (acct.status === "disabled" || acct.status === "closed") raise(err(ctx, "accountDisabled", {}, "accountId"));
  const publishesSomething = items.some((i) => {
    const e = rawEntity(draft, i.level, i.id);
    return e && (e.publishedAt === null || (i.changes.status === "ACTIVE" && e.status !== "ACTIVE"));
  });
  if (publishesSomething && settings.billing.paymentMethods.length === 0) raise(err(ctx, "noPaymentMethod", {}, "paymentMethod"));

  const failures = validateBatch(draft, ctx, items, false);
  if (failures.length) {
    if (!(opts.aggregate ?? opts.fromDrafts)) {
      const e0 = failures[0]!.errors[0]!;
      const pre = opts.fieldPrefix?.(failures[0]!.level);
      raise(pre ? { ...e0, field: e0.field ? `${pre}.${e0.field}` : pre } : e0);
    }
    const count = failures.length;
    const base = err(ctx, "publishBlocked", { count, noun: count === 1 ? "item" : "items" });
    const lines = failures.flatMap((f) => f.errors.map((e) => `• ${LEVEL_LABEL[f.level][0]!.toUpperCase()}${LEVEL_LABEL[f.level].slice(1)} "${f.name}": ${e.message.replace(/^\(#\d+\) /, "")}`));
    raise({ ...base, message: `${base.message}\n${lines.join("\n")}`, field: failures[0]!.errors[0]!.field });
  }

  const sorted = [...items].sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const publishedBefore = new Set(sorted.map((i) => rawEntity(draft, i.level, i.id)!).filter((e) => e.publishedAt !== null).map((e) => e.id));
  // Ad sets that were live before this batch (adding an ad to them is a significant edit).
  const adSetLiveBefore = (id: string) => draft.meta.adSets[id]?.publishedAt !== null && !sorted.some((i) => i.id === id && !publishedBefore.has(id));
  const result: CommitResult = { published: [], reviewSubmitted: [], learningReset: [] };
  const touchedCampaigns = new Set<string>();
  const reReviewAdSets = new Set<string>();
  const reviewed = new Set<string>();
  const reset = (s: MetaAdSet) => {
    if (resetLearning(s, ctx.now) && !result.learningReset.includes(s.id)) result.learningReset.push(s.id);
  };

  for (const it of sorted) {
    const e = rawEntity(draft, it.level, it.id)!;
    const before = structuredClone(e);
    const wasPublished = e.publishedAt !== null;
    Object.assign(e, it.changes);
    if (opts.fromDrafts) e.draft = null;
    else if (e.draft) {
      // Keep the UI draft but drop keys the live write made identical.
      const ch = { ...(e.draft.changes as Record<string, unknown>) };
      for (const k of Object.keys(ch)) if (same(ch[k], (e as unknown as Record<string, unknown>)[k])) delete ch[k];
      e.draft = Object.keys(ch).length ? ({ ...e.draft, changes: ch } as never) : null;
    }
    e.publishedAt ??= ctx.now;
    e.updatedAt = ctx.now;
    ctx.ref(e.id);
    result.published.push({ level: it.level, id: it.id });

    if (it.level === "campaign") {
      const c = e as MetaCampaign;
      touchedCampaigns.add(c.id);
      if (wasPublished) {
        const sig = significantEdits("campaign", before, it.changes);
        if (sig.length && (c.advantageCampaignBudget || (before as MetaCampaign).advantageCampaignBudget)) {
          c.lastSignificantEditAt = ctx.now;
          for (const s of adSetsOf(draft, c.id)) if (s.publishedAt !== null && !sorted.some((x) => x.id === s.id && !publishedBefore.has(s.id))) reset(s);
        }
      }
    } else if (it.level === "adset") {
      const s = e as MetaAdSet;
      const b = before as MetaAdSet;
      touchedCampaigns.add(s.campaignId);
      if (!wasPublished) {
        s.learning = emptyLearningState(s.performanceGoal);
        if (PERFORMANCE_GOALS[s.performanceGoal].learningPhase) {
          s.learning.phase = "learning";
          s.learning.startedAt = ctx.now;
        }
        s.pausedAt = s.status === "PAUSED" ? ctx.now : null;
      } else {
        const sig = significantEdits("adset", b, it.changes);
        if (sig.length || opts.forceLearningReset) reset(s);
        if (!same(b.audience, s.audience) || !same(b.placements, s.placements)) reReviewAdSets.add(s.id);
        if (it.changes.status === "PAUSED" && b.status !== "PAUSED") s.pausedAt = ctx.now;
        if (it.changes.status === "ACTIVE" && b.status === "PAUSED") {
          if (b.pausedAt && (new Date(ctx.now).getTime() - new Date(b.pausedAt).getTime()) / 86_400_000 >= 7) reset(s);
          s.pausedAt = null;
        }
      }
      seedAudienceSize(draft, s);
    } else {
      const ad = e as MetaAd;
      const b = before as MetaAd;
      touchedCampaigns.add(ad.campaignId);
      const parent = draft.meta.adSets[ad.adSetId]!;
      if (!wasPublished) {
        snapshotCreative(draft, ctx, ad);
        submitForReview(draft, ad, "create");
        reviewed.add(ad.id);
        result.reviewSubmitted.push(ad.id);
        if (adSetLiveBefore(parent.id)) reset(parent);
      } else if (!same(b.creative, ad.creative) || !same(b.identity, ad.identity)) {
        snapshotCreative(draft, ctx, ad);
        submitForReview(draft, ad, "edit");
        reviewed.add(ad.id);
        result.reviewSubmitted.push(ad.id);
        reset(parent);
      }
      const healthBase = ad.creative.media.map((m) => (m.kind === "image" ? draft.meta.images[m.id]?.appeal : draft.meta.videos[m.id]?.appeal)).filter((x): x is number => typeof x === "number");
      if (healthBase.length) ad.creativeHealth.baseQuality = Math.round((healthBase.reduce((a, x) => a + x, 0) / healthBase.length) * 1000) / 1000;
    }
  }
  for (const setId of reReviewAdSets) {
    for (const ad of adsOf(draft, setId)) {
      if (ad.publishedAt === null || ad.status === "ARCHIVED" || reviewed.has(ad.id)) continue;
      submitForReview(draft, ad, "edit");
      reviewed.add(ad.id);
      result.reviewSubmitted.push(ad.id);
    }
  }
  for (const cid of touchedCampaigns) recomputeAdvantage(draft, cid);
  return result;
}

// ---------------------------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------------------------

export function baseFields(id: string, accountId: string, now: string) {
  return { id, accountId, createdAt: now, updatedAt: now, publishedAt: null, draft: null, archivedAt: null, deletedAt: null, issues: [], duplicatedFrom: null, experimentId: null };
}

export function newCampaign(draft: SimState, ctx: Ctx, accountId: string, f: Omit<MetaCampaignEditable, never>): MetaCampaign {
  const id = newMetaId(draft, ctx, "campaign");
  const c: MetaCampaign = {
    ...baseFields(id, accountId, ctx.now),
    ...f,
    draft: null,
    advantageState: computeAdvantageState(f, []),
    lastSignificantEditAt: null,
    delivery: emptyDeliveryRuntime(),
    budgetAllocation: {},
  };
  draft.meta.campaigns[id] = c;
  ctx.ref(id);
  return c;
}

export function newAdSet(draft: SimState, ctx: Ctx, campaign: MetaCampaign, f: MetaAdSetEditable): MetaAdSet {
  const id = newMetaId(draft, ctx, "adset");
  const s: MetaAdSet = {
    ...baseFields(id, campaign.accountId, ctx.now),
    ...f,
    campaignId: campaign.id,
    draft: null,
    learning: emptyLearningState(f.performanceGoal),
    delivery: emptyDeliveryRuntime(),
    audienceSize: null,
    pausedAt: null,
  };
  s.placements = filterPositions(s.placements, campaign.objective);
  if (campaign.advantagePlusSetup) {
    s.audience = { ...s.audience, advantageAudience: true };
    s.placements = { ...s.placements, mode: "advantage", platforms: [], positions: [] };
  }
  fillDsa(draft, s);
  draft.meta.adSets[id] = s;
  seedAudienceSize(draft, s);
  ctx.ref(id);
  return s;
}

export function newAd(draft: SimState, ctx: Ctx, adSet: MetaAdSet, f: MetaAdEditable): MetaAd {
  const id = newMetaId(draft, ctx, "ad");
  const ad: MetaAd = {
    ...baseFields(id, adSet.accountId, ctx.now),
    ...f,
    campaignId: adSet.campaignId,
    adSetId: adSet.id,
    draft: null,
    creativeId: null,
    review: emptyReview(),
    delivery: emptyDeliveryRuntime(),
    rankings: { quality: "UNKNOWN", engagementRate: "UNKNOWN", conversionRate: "UNKNOWN", updatedAt: null },
    creativeHealth: { baseQuality: 0.5, fatigue: 0 },
    postId: null,
  };
  draft.meta.ads[id] = ad;
  ctx.ref(id);
  return ad;
}

/** Ad set editable defaults for a campaign (Ads Manager creation flow). */
export function defaultAdSetFields(draft: SimState, ctx: Ctx, campaign: MetaCampaignEditable & { accountId: string }, countryCode: string, prefillBudget: boolean): MetaAdSetEditable {
  const settings = draft.meta.accounts[campaign.accountId]!;
  const obj = OBJECTIVES[campaign.objective];
  const loc = (obj.defaultConversionLocation ?? "NONE") as MetaConversionLocation;
  const goal = defaultGoalFor(campaign.objective, loc) ?? "REACH";
  const business = draft.meta.businesses[settings.businessId];
  const appId = business?.appIds[0] ?? null;
  const requiresEvent = PERFORMANCE_GOALS[goal].requiresConversionEvent;
  const appGoal = LOCATIONS_REQUIRING_APP.includes(loc);
  return {
    name: `New ${obj.label} Ad Set`,
    status: "ACTIVE",
    conversionLocation: loc,
    performanceGoal: goal,
    conversionEvent: requiresEvent
      ? { datasetId: appGoal ? null : LOCATIONS_USING_DATASET.includes(loc) ? settings.defaultDatasetId : null, appId: appGoal ? appId : null, eventName: defaultEventFor(campaign.objective, loc), customConversionId: null }
      : null,
    pageId: settings.defaultPageId,
    appId: appGoal || campaign.objective === "OUTCOME_APP_PROMOTION" ? appId : null,
    messagingApps: loc === "MESSAGING_APPS" ? ["messenger"] : [],
    budget: campaign.advantageCampaignBudget ? null : prefillBudget ? { type: "DAILY", amount: 20 } : null,
    budgetSchedules: [],
    bidStrategy: campaign.advantageCampaignBudget ? null : "LOWEST_COST_WITHOUT_CAP",
    bidAmount: null,
    roasGoal: null,
    billingEvent: "IMPRESSIONS",
    spendLimits: null,
    schedule: { startTime: ctx.now, endTime: null },
    dayparting: [],
    attribution: settings.defaultAttribution ? { ...settings.defaultAttribution } : defaultAttribution(),
    audience: defaultAudience(countryCode),
    placements: defaultPlacements(),
    frequencyCap: null,
    productSetId: null,
    dynamicCreative: false,
    dsaBeneficiary: null,
    dsaPayor: null,
    valueRuleSetId: null,
  };
}

export function defaultAdFields(draft: SimState, ctx: Ctx, adSet: MetaAdSetEditable & { accountId: string }, campaign: MetaCampaignEditable): MetaAdEditable {
  const settings = draft.meta.accounts[adSet.accountId]!;
  const obj = OBJECTIVES[campaign.objective];
  const datasetId = adSet.conversionEvent?.datasetId ?? settings.defaultDatasetId;
  return {
    name: `New ${obj.label} Ad`,
    status: "ACTIVE",
    identity: { pageId: adSet.pageId ?? settings.defaultPageId, instagramAccountId: settings.defaultInstagramAccountId, useFacebookPageForInstagram: !settings.defaultInstagramAccountId },
    creative: defaultCreativeFor(draft, ctx, adSet, campaign),
    tracking: { websiteEvents: datasetId !== null, datasetId, appEvents: adSet.appId !== null, offlineEvents: false, urlParameters: "" },
  };
}

export { ORDER };
