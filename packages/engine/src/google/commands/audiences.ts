// OWNER: google-commands. Audience manager: saved audiences (PMax signals, Demand Gen), "Your data" segments
// (Customer Match, website visitors, YouTube, app users, lookalikes) and custom segments.
// Rules: spec/targeting.ts (USER_LIST_RULES, AUDIENCE_SEGMENTS). Sources: SOURCES.customerMatch,
// SOURCES.audienceSegments, SOURCES.demandGen (lookalike segments). Verified 2026-11.

import { z } from "zod";
import { defineCommand, type Ctx, type SimState } from "../../core/types.ts";
import { googleFail, googleId } from "../model.ts";
import type { GoogleAudience, GoogleCustomSegment, GoogleUserList } from "../types.ts";
import { AUDIENCE_SEGMENTS, USER_LIST_RULES } from "../spec/targeting.ts";
import { accountPolicyHistory } from "../../policy/index.ts";
import { checkName, checkUrl, customerFor, logChange, zId } from "./shared.ts";
import { zAgeRange, zGender, zIncome, zParental } from "./targeting.ts";

const zDemos = z.object({ ageRanges: z.array(zAgeRange).default([]), genders: z.array(zGender).default([]), parentalStatuses: z.array(zParental).default([]), incomeRanges: z.array(zIncome).default([]) });

function checkUserListIds(draft: SimState, customerId: string, ids: string[], field: string) {
  return ids.map((id, i) => {
    const u = draft.google.userLists[id];
    if (!u || u.customerId !== customerId) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience segment" }, field: `${field}.${i}` });
    return id;
  });
}
function checkCustomSegmentIds(draft: SimState, customerId: string, ids: string[], field: string) {
  return ids.map((id, i) => {
    const s = draft.google.customSegments[id];
    if (!s || s.customerId !== customerId || s.status === "REMOVED") googleFail("RESOURCE_NOT_FOUND", { params: { entity: "custom segment" }, field: `${field}.${i}` });
    return id;
  });
}
function checkGoogleSegments(ids: string[], field: string) {
  return ids.map((id, i) => {
    if (!AUDIENCE_SEGMENTS.some((s) => s.id === id)) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience segment" }, field: `${field}.${i}` });
    return id;
  });
}

/** Customer Match eligibility: policy compliance and good payment history (sim relaxes Google's spend history requirement). */
export function customerMatchEligible(draft: SimState, customerId: string): boolean {
  const c = draft.google.customers[customerId];
  if (!c) return false;
  if (c.settings.customerMatchEligible) return true;
  const h = accountPolicyHistory(draft, customerId);
  return h.priorViolations === 0 && (c.billing.issue === null || c.billing.issue.kind === "VERIFICATION_REQUIRED") && c.status === "ENABLED";
}

function audienceInUse(draft: SimState, id: string): boolean {
  return Object.values(draft.google.assetGroupSignals).some((s) => s.signal.kind === "AUDIENCE" && s.signal.audienceId === id) || Object.values(draft.google.adGroupCriteria).some((k) => k.status !== "REMOVED" && k.target.kind === "AUDIENCE" && k.target.audienceId === id);
}

function userListInUse(draft: SimState, id: string): boolean {
  const crit = (t: { kind: string; segmentType?: string; segmentId?: string }) => t.kind === "AUDIENCE_SEGMENT" && t.segmentType === "USER_LIST" && t.segmentId === id;
  return (
    Object.values(draft.google.adGroupCriteria).some((k) => k.status !== "REMOVED" && crit(k.target as never)) ||
    Object.values(draft.google.campaignCriteria).some((k) => crit(k.target as never)) ||
    Object.values(draft.google.audiences).some((a) => a.status !== "REMOVED" && (a.userListIds.includes(id) || a.excludedUserListIds.includes(id))) ||
    Object.values(draft.google.userLists).some((u) => u.lookalike?.seedUserListIds.includes(id))
  );
}

const zUserListType = z.enum(["CRM_BASED", "RULE_BASED", "YOUTUBE", "APP", "LOOKALIKE"]);

function newUserList(draft: SimState, ctx: Ctx, base: Omit<GoogleUserList, "id" | "createdAt" | "updatedAt" | "sizeForSearch" | "sizeForDisplay" | "sizeForYouTube" | "sizeForGmail" | "eligibleForSearch" | "eligibleForDisplay" | "systemDefined" | "membershipStatus">): GoogleUserList {
  const id = googleId(ctx, "userList");
  const u: GoogleUserList = { ...base, id, membershipStatus: "OPEN", sizeForSearch: 0, sizeForDisplay: 0, sizeForYouTube: 0, sizeForGmail: 0, eligibleForSearch: false, eligibleForDisplay: false, systemDefined: false, createdAt: ctx.now, updatedAt: ctx.now };
  draft.google.userLists[id] = u;
  return u;
}

export const audienceCommands = [
  defineCommand({
    type: "google.audience.create",
    description: "Audience manager > Audiences: build a reusable audience from your data segments, custom segments, Google segments (affinity, in-market, life events, detailed demographics) and demographics. Used as Performance Max audience signals and in Demand Gen ad groups.",
    schema: z.object({
      customerId: zId,
      name: z.string(),
      description: z.string().max(500).default(""),
      userListIds: z.array(zId).default([]),
      customSegmentIds: z.array(zId).default([]),
      googleSegmentIds: z.array(z.string()).default([]),
      demographics: zDemos.default({ ageRanges: [], genders: [], parentalStatuses: [], incomeRanges: [] }),
      excludedUserListIds: z.array(zId).default([]),
    }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 255);
      if (Object.values(draft.google.audiences).some((a) => a.customerId === p.customerId && a.status !== "REMOVED" && a.name.toLowerCase() === name.toLowerCase())) googleFail("USER_LIST_DUPLICATE_NAME", { field: "name", message: "An audience with this name already exists" });
      const userListIds = checkUserListIds(draft, p.customerId, p.userListIds, "userListIds");
      const excluded = checkUserListIds(draft, p.customerId, p.excludedUserListIds, "excludedUserListIds");
      if (userListIds.some((id) => excluded.includes(id))) googleFail("TARGET_AND_EXCLUDE", { field: "excludedUserListIds", params: { thing: "segment" } });
      const id = googleId(ctx, "audience");
      const a: GoogleAudience = { id, customerId: p.customerId, name, description: p.description, status: "ENABLED", userListIds, customSegmentIds: checkCustomSegmentIds(draft, p.customerId, p.customSegmentIds, "customSegmentIds"), googleSegmentIds: checkGoogleSegments(p.googleSegmentIds, "googleSegmentIds"), demographics: p.demographics, excludedUserListIds: excluded, createdAt: ctx.now };
      if (!a.userListIds.length && !a.customSegmentIds.length && !a.googleSegmentIds.length && !Object.values(a.demographics).some((x) => x.length)) googleFail("REQUIRED_NONEMPTY_LIST", { field: "userListIds", params: { thing: "segment or demographic" } });
      draft.google.audiences[id] = a;
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "AUDIENCE", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name"], oldValue: null, newValue: { name }, summary: `Audience "${name}" created` });
      ctx.ref(id);
      return { id };
    },
  }),
  defineCommand({
    type: "google.audience.update",
    description: "Edit a saved audience (name, description, segments, demographics, exclusions). Changes apply everywhere the audience is used.",
    schema: z.object({
      audienceId: zId,
      name: z.string().optional(),
      description: z.string().max(500).optional(),
      userListIds: z.array(zId).optional(),
      customSegmentIds: z.array(zId).optional(),
      googleSegmentIds: z.array(z.string()).optional(),
      demographics: zDemos.optional(),
      excludedUserListIds: z.array(zId).optional(),
    }),
    handler(draft, p, ctx) {
      const a = draft.google.audiences[p.audienceId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience" }, field: "audienceId" });
      customerFor(draft, ctx, a.customerId);
      if (a.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "audience" }, field: "audienceId" });
      const before = structuredClone(a);
      if (p.name !== undefined) {
        const name = checkName(p.name, 255);
        if (Object.values(draft.google.audiences).some((o) => o.id !== a.id && o.customerId === a.customerId && o.status !== "REMOVED" && o.name.toLowerCase() === name.toLowerCase())) googleFail("USER_LIST_DUPLICATE_NAME", { field: "name", message: "An audience with this name already exists" });
        a.name = name;
      }
      if (p.description !== undefined) a.description = p.description;
      if (p.userListIds) a.userListIds = checkUserListIds(draft, a.customerId, p.userListIds, "userListIds");
      if (p.excludedUserListIds) a.excludedUserListIds = checkUserListIds(draft, a.customerId, p.excludedUserListIds, "excludedUserListIds");
      if (p.customSegmentIds) a.customSegmentIds = checkCustomSegmentIds(draft, a.customerId, p.customSegmentIds, "customSegmentIds");
      if (p.googleSegmentIds) a.googleSegmentIds = checkGoogleSegments(p.googleSegmentIds, "googleSegmentIds");
      if (p.demographics) a.demographics = p.demographics;
      if (a.userListIds.some((id) => a.excludedUserListIds.includes(id))) googleFail("TARGET_AND_EXCLUDE", { field: "excludedUserListIds", params: { thing: "segment" } });
      logChange(draft, ctx, { customerId: a.customerId, resourceType: "AUDIENCE", resourceId: a.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["audience"], oldValue: before as unknown as Record<string, unknown>, newValue: structuredClone(a) as unknown as Record<string, unknown>, summary: `Audience "${a.name}" edited` });
      ctx.ref(a.id);
      return { id: a.id };
    },
  }),
  defineCommand({
    type: "google.audience.remove",
    description: "Remove a saved audience. It can't be removed while an asset group signal or ad group uses it.",
    schema: z.object({ audienceId: zId }),
    handler(draft, p, ctx) {
      const a = draft.google.audiences[p.audienceId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience" }, field: "audienceId" });
      customerFor(draft, ctx, a.customerId);
      if (audienceInUse(draft, a.id)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "audienceId", params: { entity: "audience" }, message: "This audience is used by asset groups or ad groups. Remove it from them first." });
      a.status = "REMOVED";
      logChange(draft, ctx, { customerId: a.customerId, resourceType: "AUDIENCE", resourceId: a.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Audience "${a.name}" removed` });
      return { id: a.id };
    },
  }),
  defineCommand({
    type: "google.userList.create",
    description:
      "Audience manager > Your data segments: create a Customer Match list (CRM_BASED; needs accepted customer data terms and an eligible account), website visitors (RULE_BASED with URL/event rule; needs the Google tag), YouTube users, app users, or a lookalike segment (Demand Gen; Narrow/Balanced/Broad). Membership duration up to 540 days. Sizes populate within 6-48 hours.",
    schema: z.object({
      customerId: zId,
      name: z.string(),
      description: z.string().max(500).default(""),
      type: zUserListType,
      rule: z.object({ kind: z.enum(["URL_CONTAINS", "URL_EQUALS", "EVENT"]), value: z.string().min(1) }).optional(),
      lookalike: z.object({ seedUserListIds: z.array(zId).min(1), expansion: z.enum(["NARROW", "BALANCED", "BROAD"]).default("BALANCED"), countryCodes: z.array(z.string().length(2)).default(["US"]) }).optional(),
      membershipLifeSpanDays: z.number().int().optional(),
      uploadKeyType: z.enum(["CONTACT_INFO", "CRM_ID", "MOBILE_ADVERTISING_ID"]).default("CONTACT_INFO"),
    }),
    handler(draft, p, ctx) {
      const c = customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 255);
      if (Object.values(draft.google.userLists).some((u) => u.customerId === p.customerId && u.name.toLowerCase() === name.toLowerCase())) googleFail("USER_LIST_DUPLICATE_NAME", { field: "name" });
      const days = p.membershipLifeSpanDays ?? (p.type === "CRM_BASED" ? USER_LIST_RULES.maxMembershipDays : USER_LIST_RULES.defaultMembershipDays);
      if (!(days >= 1 && days <= USER_LIST_RULES.maxMembershipDays)) googleFail("MEMBERSHIP_DURATION", { field: "membershipLifeSpanDays" });
      if (p.type === "CRM_BASED") {
        if (!c.settings.customerDataTermsAccepted) googleFail("CUSTOMER_DATA_TERMS", { field: "type" });
        if (!customerMatchEligible(draft, c.id)) googleFail("CUSTOMER_MATCH_NOT_ELIGIBLE", { field: "type" });
      }
      if (p.type === "RULE_BASED") {
        if (!p.rule) googleFail("REQUIRED", { field: "rule", message: "Add a rule for which visitors to include" });
        if (p.rule.kind === "URL_EQUALS") checkUrl(p.rule.value, "rule.value");
      } else if (p.rule) googleFail("VALUE_MUST_BE_UNSET", { field: "rule" });
      if (p.type === "LOOKALIKE") {
        if (!p.lookalike) googleFail("REQUIRED", { field: "lookalike", message: "Choose seed lists for your lookalike segment" });
        p.lookalike.seedUserListIds.forEach((id, i) => {
          const s = draft.google.userLists[id];
          if (!s || s.customerId !== c.id) googleFail("RESOURCE_NOT_FOUND", { params: { entity: "seed list" }, field: `lookalike.seedUserListIds.${i}` });
          if (s.type === "LOOKALIKE") googleFail("INVALID_VALUE", { field: `lookalike.seedUserListIds.${i}`, message: "Lookalike segments can't be used as seed lists" });
        });
      } else if (p.lookalike) googleFail("VALUE_MUST_BE_UNSET", { field: "lookalike" });
      const u = newUserList(draft, ctx, {
        customerId: c.id,
        name,
        description: p.description,
        type: p.type,
        crm: p.type === "CRM_BASED" ? { uploadKeyType: p.uploadKeyType, recordsUploaded: 0, matchRate: 0, lastUploadAt: null } : null,
        rule: p.rule ?? null,
        lookalike: p.lookalike ? { seedUserListIds: p.lookalike.seedUserListIds, expansion: p.lookalike.expansion, countryCodes: p.lookalike.countryCodes } : null,
        membershipLifeSpanDays: days,
      });
      logChange(draft, ctx, { customerId: c.id, resourceType: "USER_LIST", resourceId: u.id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name", "type"], oldValue: null, newValue: { name, type: p.type }, summary: `Segment "${name}" created` });
      ctx.ref(u.id);
      return { id: u.id, warnings: p.type === "RULE_BASED" && !c.googleTag.installed ? ["Install the Google tag on your website to start collecting website visitors."] : [] };
    },
  }),
  defineCommand({
    type: "google.userList.upload",
    description: "Upload customer data to a Customer Match list (records = number of hashed rows or the rows themselves; operation ADD, REMOVE or REPLACE). Match rate is typically 29-62%. Lists need at least 1,000 matched active users to serve on Search and YouTube (100 for Display).",
    schema: z.object({ userListId: zId, records: z.union([z.number().int().positive().max(100_000_000), z.array(z.string()).min(1).max(100_000)]), keyType: z.enum(["CONTACT_INFO", "CRM_ID", "MOBILE_ADVERTISING_ID"]).optional(), operation: z.enum(["ADD", "REMOVE", "REPLACE"]).default("ADD") }),
    handler(draft, p, ctx) {
      const u = draft.google.userLists[p.userListId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience segment" }, field: "userListId" });
      const c = customerFor(draft, ctx, u.customerId);
      if (u.type !== "CRM_BASED" || !u.crm) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "userListId", params: { entity: "segment" }, message: "You can only upload customer data to Customer Match lists" });
      if (!c.settings.customerDataTermsAccepted) googleFail("CUSTOMER_DATA_TERMS", { field: "userListId" });
      if (p.keyType && p.keyType !== u.crm.uploadKeyType) googleFail("INVALID_VALUE", { field: "keyType", message: `This list uses ${u.crm.uploadKeyType.toLowerCase().replace(/_/g, " ")} keys` });
      const n = typeof p.records === "number" ? p.records : p.records.length;
      const [lo, hi] = USER_LIST_RULES.matchRateRange;
      const rate = Math.round(ctx.rng.range(lo, hi) * 1000) / 1000;
      const prev = u.crm.recordsUploaded;
      u.crm.recordsUploaded = p.operation === "REPLACE" ? n : p.operation === "ADD" ? prev + n : Math.max(0, prev - n);
      u.crm.matchRate = prev && p.operation === "ADD" ? Math.round(((u.crm.matchRate * prev + rate * n) / (prev + n)) * 1000) / 1000 : rate;
      u.crm.lastUploadAt = ctx.now;
      u.updatedAt = ctx.now;
      logChange(draft, ctx, { customerId: c.id, resourceType: "USER_LIST", resourceId: u.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["crm"], oldValue: { recordsUploaded: prev }, newValue: { recordsUploaded: u.crm.recordsUploaded, operation: p.operation }, summary: `${n.toLocaleString("en-US")} customer records ${p.operation === "REMOVE" ? "removed from" : "uploaded to"} "${u.name}"` });
      return { id: u.id, recordsUploaded: u.crm.recordsUploaded, status: "PROCESSING", message: "Your upload is being processed. Match results appear within 48 hours." };
    },
  }),
  defineCommand({
    type: "google.userList.update",
    description: "Edit a your-data segment: name, description, membership duration (≤540 days), open/closed membership, rule (website visitors) or lookalike expansion.",
    schema: z.object({ userListId: zId, name: z.string().optional(), description: z.string().max(500).optional(), membershipLifeSpanDays: z.number().int().optional(), membershipStatus: z.enum(["OPEN", "CLOSED"]).optional(), rule: z.object({ kind: z.enum(["URL_CONTAINS", "URL_EQUALS", "EVENT"]), value: z.string().min(1) }).optional(), expansion: z.enum(["NARROW", "BALANCED", "BROAD"]).optional() }),
    handler(draft, p, ctx) {
      const u = draft.google.userLists[p.userListId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience segment" }, field: "userListId" });
      customerFor(draft, ctx, u.customerId);
      if (u.systemDefined && (p.name !== undefined || p.rule !== undefined)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "userListId", params: { entity: "segment" }, message: "System-defined segments can't be renamed or edited" });
      const before = structuredClone(u);
      if (p.name !== undefined) {
        const name = checkName(p.name, 255);
        if (Object.values(draft.google.userLists).some((o) => o.id !== u.id && o.customerId === u.customerId && o.name.toLowerCase() === name.toLowerCase())) googleFail("USER_LIST_DUPLICATE_NAME", { field: "name" });
        u.name = name;
      }
      if (p.description !== undefined) u.description = p.description;
      if (p.membershipLifeSpanDays !== undefined) {
        if (!(p.membershipLifeSpanDays >= 1 && p.membershipLifeSpanDays <= USER_LIST_RULES.maxMembershipDays)) googleFail("MEMBERSHIP_DURATION", { field: "membershipLifeSpanDays" });
        u.membershipLifeSpanDays = p.membershipLifeSpanDays;
      }
      if (p.membershipStatus) u.membershipStatus = p.membershipStatus;
      if (p.rule) {
        if (u.type !== "RULE_BASED") googleFail("VALUE_MUST_BE_UNSET", { field: "rule" });
        if (p.rule.kind === "URL_EQUALS") checkUrl(p.rule.value, "rule.value");
        u.rule = p.rule;
      }
      if (p.expansion) {
        if (!u.lookalike) googleFail("VALUE_MUST_BE_UNSET", { field: "expansion" });
        u.lookalike.expansion = p.expansion;
      }
      u.updatedAt = ctx.now;
      logChange(draft, ctx, { customerId: u.customerId, resourceType: "USER_LIST", resourceId: u.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["userList"], oldValue: { name: before.name, membershipLifeSpanDays: before.membershipLifeSpanDays, membershipStatus: before.membershipStatus }, newValue: { name: u.name, membershipLifeSpanDays: u.membershipLifeSpanDays, membershipStatus: u.membershipStatus }, summary: `Segment "${u.name}" edited` });
      return { id: u.id };
    },
  }),
  defineCommand({
    type: "google.userList.remove",
    description: "Remove a your-data segment. It can't be removed while campaigns, audiences or lookalikes use it. System-defined segments can't be removed.",
    schema: z.object({ userListId: zId }),
    handler(draft, p, ctx) {
      const u = draft.google.userLists[p.userListId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "audience segment" }, field: "userListId" });
      customerFor(draft, ctx, u.customerId);
      if (u.systemDefined) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "userListId", params: { entity: "segment" }, message: "System-defined segments can't be removed" });
      if (userListInUse(draft, u.id)) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "userListId", params: { entity: "segment" }, message: "This segment is in use. Remove it from campaigns, audiences and lookalike segments first." });
      delete draft.google.userLists[u.id];
      logChange(draft, ctx, { customerId: u.customerId, resourceType: "USER_LIST", resourceId: u.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { name: u.name }, newValue: null, summary: `Segment "${u.name}" removed` });
      return { id: u.id };
    },
  }),
  defineCommand({
    type: "google.customSegment.create",
    description: "Create a custom segment: people with interests or purchase intentions (keywords/URLs/apps), people who searched for terms on Google (SEARCH), or let Google decide (AUTO).",
    schema: z.object({ customerId: zId, name: z.string(), type: z.enum(["AUTO", "INTEREST", "PURCHASE_INTENT", "SEARCH"]).default("AUTO"), members: z.array(z.object({ kind: z.enum(["KEYWORD", "URL", "APP", "PLACE_CATEGORY"]), value: z.string().min(1) })).min(1).max(2000) }),
    handler(draft, p, ctx) {
      customerFor(draft, ctx, p.customerId);
      const name = checkName(p.name, 255);
      if (Object.values(draft.google.customSegments).some((s) => s.customerId === p.customerId && s.status !== "REMOVED" && s.name.toLowerCase() === name.toLowerCase())) googleFail("USER_LIST_DUPLICATE_NAME", { field: "name" });
      const members = validateMembers(p.type, p.members);
      const id = googleId(ctx, "customSegment");
      const s: GoogleCustomSegment = { id, customerId: p.customerId, name, type: p.type, members, status: "ENABLED", createdAt: ctx.now };
      draft.google.customSegments[id] = s;
      logChange(draft, ctx, { customerId: p.customerId, resourceType: "AUDIENCE", resourceId: id, operation: "CREATE", campaignId: null, adGroupId: null, changedFields: ["name"], oldValue: null, newValue: { name, members: members.length }, summary: `Custom segment "${name}" created` });
      ctx.ref(id);
      return { id };
    },
  }),
  defineCommand({
    type: "google.customSegment.update",
    description: "Edit a custom segment's name, type or members.",
    schema: z.object({ customSegmentId: zId, name: z.string().optional(), type: z.enum(["AUTO", "INTEREST", "PURCHASE_INTENT", "SEARCH"]).optional(), members: z.array(z.object({ kind: z.enum(["KEYWORD", "URL", "APP", "PLACE_CATEGORY"]), value: z.string().min(1) })).min(1).max(2000).optional() }),
    handler(draft, p, ctx) {
      const s = draft.google.customSegments[p.customSegmentId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "custom segment" }, field: "customSegmentId" });
      customerFor(draft, ctx, s.customerId);
      if (s.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "custom segment" }, field: "customSegmentId" });
      if (p.name !== undefined) s.name = checkName(p.name, 255);
      if (p.type !== undefined) s.type = p.type;
      if (p.members) s.members = validateMembers(s.type, p.members);
      logChange(draft, ctx, { customerId: s.customerId, resourceType: "AUDIENCE", resourceId: s.id, operation: "UPDATE", campaignId: null, adGroupId: null, changedFields: ["customSegment"], oldValue: null, newValue: { name: s.name, members: s.members.length }, summary: `Custom segment "${s.name}" edited` });
      return { id: s.id };
    },
  }),
  defineCommand({
    type: "google.customSegment.remove",
    description: "Remove a custom segment.",
    schema: z.object({ customSegmentId: zId }),
    handler(draft, p, ctx) {
      const s = draft.google.customSegments[p.customSegmentId] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "custom segment" }, field: "customSegmentId" });
      customerFor(draft, ctx, s.customerId);
      s.status = "REMOVED";
      logChange(draft, ctx, { customerId: s.customerId, resourceType: "AUDIENCE", resourceId: s.id, operation: "REMOVE", campaignId: null, adGroupId: null, changedFields: ["status"], oldValue: { status: "ENABLED" }, newValue: { status: "REMOVED" }, summary: `Custom segment "${s.name}" removed` });
      return { id: s.id };
    },
  }),
];

function validateMembers(type: GoogleCustomSegment["type"], members: GoogleCustomSegment["members"]): GoogleCustomSegment["members"] {
  const seen = new Set<string>();
  return members.map((m, i) => {
    const v = m.value.trim();
    if (type === "SEARCH" && m.kind !== "KEYWORD") googleFail("INVALID_VALUE", { field: `members.${i}.kind`, message: "Search-based custom segments only use search terms" });
    if (m.kind === "KEYWORD" && v.length > 80) googleFail("TOO_LONG", { field: `members.${i}.value`, params: { max: 80 } });
    if (m.kind === "URL" && !/^(https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(v)) googleFail("INVALID_URL", { field: `members.${i}.value` });
    const k = `${m.kind}:${v.toLowerCase()}`;
    if (seen.has(k)) googleFail("DUPLICATE_ELEMENT", { field: `members.${i}.value`, params: { thing: "entries" } });
    seen.add(k);
    return { kind: m.kind, value: v };
  });
}
