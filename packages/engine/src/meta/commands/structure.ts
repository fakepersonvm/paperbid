// OWNER: meta commands team. Campaign structure commands: create / update campaigns, ad sets and ads,
// quick creation, status toggles, archive / delete, rename, duplicate, bulk budget edits, budget
// scheduling, Advantage+ migration, drafts publish / discard, request review.
import { z } from "zod";
import { defineCommand, type CommandDef, type Ctx, type SimState } from "../../core/types.ts";
import type { MetaAd, MetaAdEditable, MetaAdSet, MetaAdSetEditable, MetaCampaign, MetaCampaignEditable, MetaLevel } from "../types.ts";
import { adSetsOf, adsOf, draftsOf, getAd, getAdSet, getCampaign, withDraft, LEVEL_LABEL, significantEdits, formatMoney, minDailyBudget } from "../model.ts";
import { META_OBJECTIVES, META_CONVERSION_LOCATIONS, META_PERFORMANCE_GOALS, META_BILLING_EVENTS, OBJECTIVES, PERFORMANCE_GOALS, defaultGoalFor, goalsFor } from "../spec/objectives.ts";
import { META_SPECIAL_AD_CATEGORIES } from "../spec/special-ad-categories.ts";
import { OBJECT_LIMITS } from "../spec/tools.ts";
import { BUDGET_SCHEDULING } from "../spec/bidding.ts";
import {
  zId,
  zAsDraft,
  zLevel,
  zBudget,
  zBidStrategy,
  zMoney,
  zBudgetSchedule,
  zBudgetScheduleInput,
  zSchedule,
  zDaypart,
  zAttribution,
  zAudience,
  zPlacements,
  zConversionEvent,
  zCreative,
  zIdentity,
  zTracking,
  err,
  customErr,
  raise,
  failCustom,
  metaAccount,
  brandCountry,
  resolveAsDraft,
  isoNorm,
  round2,
  applyAudienceInput,
  normalizePlacements,
  normalizeAttribution,
  applyCreativeInput,
  deepMerge,
  copyName,
  defined,
} from "./shared.ts";
import {
  type Item,
  type AnyEntity,
  rawEntity,
  stageItems,
  commitBatch,
  lenientCheck,
  newCampaign,
  newAdSet,
  newAd,
  defaultAdSetFields,
  defaultAdFields,
  filterPositions,
  fillDsa,
  recomputeAdvantage,
  resetLearning,
  ORDER,
  defaultDestination,
  defaultCtaFor,
} from "./core.ts";
import { requestAdReview } from "./review.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

const zStatus = z.enum(["ACTIVE", "PAUSED"]);

const campaignFields = {
  name: z.string().max(1000).optional().describe('Campaign name (max 400 characters). Defaults to "New <Objective> Campaign" in Ads Manager.'),
  buyingType: z.enum(["AUCTION", "RESERVED"]).optional(),
  specialAdCategories: z.array(z.enum(META_SPECIAL_AD_CATEGORIES)).optional().describe("Special ad categories (special_ad_categories). Immutable after publish."),
  specialAdCategoryCountries: z.array(z.string().length(2)).optional().describe("ISO country codes where the special ad category ads run (special_ad_category_country)."),
  advantagePlusSetup: z.boolean().optional().describe("Advantage+ campaign setup (Sales, App promotion, Leads). Defaults to on for those objectives."),
  advantageCampaignBudget: z.boolean().optional().describe("Advantage+ campaign budget (formerly campaign budget optimization)."),
  budget: zBudget.nullable().optional(),
  bidStrategy: zBidStrategy.nullable().optional(),
  bidAmount: zMoney.nullable().optional().describe("Cost per result goal or bid cap in USD."),
  roasGoal: z.number().positive().nullable().optional().describe("ROAS goal as a multiplier (2.5 = 250%)."),
  spendCap: zMoney.nullable().optional().describe("Campaign spending limit (USD, at least $100)."),
  schedule: zSchedule.nullable().optional(),
  budgetSchedules: z.array(zBudgetSchedule).optional(),
  catalogId: z.string().nullable().optional().describe("Advantage+ catalog ads: catalog to promote."),
  abTestEnabled: z.boolean().optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  status: zStatus.optional(),
};

const zCampaignCreateBody = z.object({ objective: z.enum(META_OBJECTIVES), ...campaignFields });
const zCampaignChanges = z.object({ objective: z.enum(META_OBJECTIVES).optional(), ...campaignFields });

const adSetFields = {
  name: z.string().max(1000).optional(),
  conversionLocation: z.enum(META_CONVERSION_LOCATIONS).optional(),
  performanceGoal: z.enum(META_PERFORMANCE_GOALS).optional(),
  conversionEvent: zConversionEvent.nullable().optional(),
  pageId: z.string().nullable().optional(),
  appId: z.string().nullable().optional(),
  messagingApps: z.array(z.enum(["messenger", "instagram", "whatsapp"])).optional(),
  budget: zBudget.nullable().optional(),
  budgetSchedules: z.array(zBudgetSchedule).optional(),
  bidStrategy: zBidStrategy.nullable().optional(),
  bidAmount: zMoney.nullable().optional(),
  roasGoal: z.number().positive().nullable().optional(),
  billingEvent: z.enum(META_BILLING_EVENTS).optional(),
  spendLimits: z.object({ min: zMoney.nullable(), max: zMoney.nullable() }).nullable().optional().describe("Ad set spend limits (Advantage+ campaign budget only)."),
  schedule: zSchedule.optional(),
  dayparting: z.array(zDaypart).optional().describe("Ad scheduling (lifetime budgets only)."),
  attribution: zAttribution.optional(),
  audience: zAudience.optional(),
  placements: zPlacements.optional(),
  frequencyCap: z.object({ impressions: z.number().int(), days: z.number().int() }).nullable().optional(),
  productSetId: z.string().nullable().optional(),
  dynamicCreative: z.boolean().optional(),
  dsaBeneficiary: z.string().max(512).nullable().optional(),
  dsaPayor: z.string().max(512).nullable().optional(),
  valueRuleSetId: z.string().nullable().optional(),
  status: zStatus.optional(),
};
const zAdSetBody = z.object(adSetFields);

const adFields = {
  name: z.string().max(1000).optional(),
  identity: zIdentity.optional(),
  creative: zCreative.optional(),
  creativeId: zId.optional().describe("Use an existing ad creative (meta.creative.create / meta.creatives.list) instead of creative + identity, like the Marketing API's creative: {creative_id}."),
  tracking: zTracking.optional(),
  status: zStatus.optional(),
};
const zAdBody = z.object(adFields);

type CampaignBody = z.infer<typeof zCampaignChanges>;
type AdSetBody = z.infer<typeof zAdSetBody>;
type AdBody = z.infer<typeof zAdBody>;

// ---------------------------------------------------------------------------------------------
// Normalizers: partial payload -> editable changes
// ---------------------------------------------------------------------------------------------

function scheduleIds(ctx: Ctx, list: z.infer<typeof zBudgetSchedule>[]): MetaCampaignEditable["budgetSchedules"] {
  return list.map((s) => ({ id: s.id ?? `bs_${ctx.nextId("meta:id:budgetSchedule")}`, startTime: isoNorm(s.startTime), endTime: isoNorm(s.endTime), increaseType: s.increaseType, value: s.value }));
}

function campaignChanges(ctx: Ctx, base: MetaCampaignEditable, p: CampaignBody): Partial<MetaCampaignEditable> {
  const ch: Partial<MetaCampaignEditable> = defined({
    name: p.name,
    status: p.status,
    objective: p.objective,
    buyingType: p.buyingType,
    specialAdCategories: p.specialAdCategories ? [...new Set(p.specialAdCategories)] : undefined,
    specialAdCategoryCountries: p.specialAdCategoryCountries?.map((c) => c.toUpperCase()),
    advantagePlusSetup: p.advantagePlusSetup,
    advantageCampaignBudget: p.advantageCampaignBudget,
    budget: p.budget === undefined ? undefined : p.budget ? { type: p.budget.type, amount: round2(p.budget.amount) } : null,
    bidStrategy: p.bidStrategy,
    bidAmount: p.bidAmount,
    roasGoal: p.roasGoal,
    spendCap: p.spendCap,
    catalogId: p.catalogId,
    abTestEnabled: p.abTestEnabled,
    tags: p.tags,
  });
  if (p.budgetSchedules) ch.budgetSchedules = scheduleIds(ctx, p.budgetSchedules);
  if (p.schedule !== undefined)
    ch.schedule = p.schedule === null ? null : { startTime: p.schedule.startTime ? isoNorm(p.schedule.startTime) : (base.schedule?.startTime ?? ctx.now), endTime: p.schedule.endTime === undefined ? (base.schedule?.endTime ?? null) : p.schedule.endTime ? isoNorm(p.schedule.endTime) : null };
  if (ch.advantagePlusSetup === true && ch.advantageCampaignBudget === undefined) ch.advantageCampaignBudget = true;
  return ch;
}

function adSetChanges(draft: SimState, ctx: Ctx, base: MetaAdSetEditable, campaign: MetaCampaignEditable & { accountId: string }, p: AdSetBody): Partial<MetaAdSetEditable> {
  const ch: Partial<MetaAdSetEditable> = defined({
    name: p.name,
    status: p.status,
    conversionLocation: p.conversionLocation,
    performanceGoal: p.performanceGoal,
    pageId: p.pageId,
    appId: p.appId,
    messagingApps: p.messagingApps,
    budget: p.budget === undefined ? undefined : p.budget ? { type: p.budget.type, amount: round2(p.budget.amount) } : null,
    bidStrategy: p.bidStrategy,
    bidAmount: p.bidAmount,
    roasGoal: p.roasGoal,
    billingEvent: p.billingEvent,
    spendLimits: p.spendLimits,
    frequencyCap: p.frequencyCap,
    productSetId: p.productSetId,
    dynamicCreative: p.dynamicCreative,
    dsaBeneficiary: p.dsaBeneficiary,
    dsaPayor: p.dsaPayor,
    valueRuleSetId: p.valueRuleSetId,
    dayparting: p.dayparting,
  });
  // Changing the conversion location picks the location's default goal (Ads Manager behavior).
  if (ch.conversionLocation && ch.conversionLocation !== base.conversionLocation && !ch.performanceGoal) {
    const allowed = goalsFor(campaign.objective, ch.conversionLocation);
    if (!allowed.includes(base.performanceGoal)) ch.performanceGoal = defaultGoalFor(campaign.objective, ch.conversionLocation) ?? base.performanceGoal;
  }
  const goal = ch.performanceGoal ?? base.performanceGoal;
  if (ch.performanceGoal && !ch.billingEvent && !PERFORMANCE_GOALS[goal].billingEvents.includes(base.billingEvent)) ch.billingEvent = "IMPRESSIONS";
  if (ch.performanceGoal && ch.performanceGoal !== base.performanceGoal) {
    if (PERFORMANCE_GOALS[goal].requiresConversionEvent && !base.conversionEvent && p.conversionEvent === undefined) {
      const settings = draft.meta.accounts[campaign.accountId]!;
      ch.conversionEvent = { datasetId: settings.defaultDatasetId, appId: null, eventName: campaign.objective === "OUTCOME_LEADS" ? "Lead" : "Purchase", customConversionId: null };
    }
    if (!PERFORMANCE_GOALS[goal].requiresConversionEvent && p.conversionEvent === undefined) ch.conversionEvent = null;
    const bs = ch.bidStrategy ?? base.bidStrategy;
    if (bs && !PERFORMANCE_GOALS[goal].bidStrategies.includes(bs) && p.bidStrategy === undefined && !campaign.advantageCampaignBudget) ch.bidStrategy = "LOWEST_COST_WITHOUT_CAP";
    if (!PERFORMANCE_GOALS[goal].frequencyCap && base.frequencyCap && p.frequencyCap === undefined) ch.frequencyCap = null;
  }
  if (p.conversionEvent !== undefined)
    ch.conversionEvent = p.conversionEvent ? { datasetId: p.conversionEvent.datasetId ?? null, appId: p.conversionEvent.appId ?? null, eventName: p.conversionEvent.eventName, customConversionId: p.conversionEvent.customConversionId ?? null } : null;
  if (p.budgetSchedules) ch.budgetSchedules = scheduleIds(ctx, p.budgetSchedules);
  if (p.schedule)
    ch.schedule = {
      startTime: p.schedule.startTime ? isoNorm(p.schedule.startTime) : base.schedule.startTime,
      endTime: p.schedule.endTime === undefined ? base.schedule.endTime : p.schedule.endTime ? isoNorm(p.schedule.endTime) : null,
    };
  if (p.attribution) ch.attribution = normalizeAttribution(p.attribution, base.attribution);
  if (ch.attribution?.model === "INCREMENTAL") ch.attribution = { model: "INCREMENTAL", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 };
  if (p.audience) ch.audience = applyAudienceInput(base.audience, p.audience);
  if (p.placements) ch.placements = filterPositions(normalizePlacements(p.placements, base.placements), campaign.objective);
  if (campaign.advantagePlusSetup) {
    // Advantage+ setup keeps the audience and placement levers on.
    if (ch.audience && p.audience?.advantageAudience === undefined) ch.audience.advantageAudience = true;
  }
  const merged = { ...base, ...ch, accountId: campaign.accountId };
  if (ch.audience || ch.pageId !== undefined) {
    const before = { b: merged.dsaBeneficiary, p: merged.dsaPayor };
    fillDsa(draft, merged);
    if (merged.dsaBeneficiary !== before.b) ch.dsaBeneficiary = merged.dsaBeneficiary;
    if (merged.dsaPayor !== before.p) ch.dsaPayor = merged.dsaPayor;
  }
  return ch;
}

function adChanges(ctx: Ctx, base: MetaAdEditable, p: AdBody): Partial<MetaAdEditable> {
  const ch: Partial<MetaAdEditable> = defined({ name: p.name, status: p.status });
  if (p.identity) ch.identity = deepMerge(base.identity, p.identity);
  if (p.tracking) ch.tracking = deepMerge(base.tracking, p.tracking);
  if (p.creative) {
    const c = applyCreativeInput(base.creative, p.creative, ctx);
    // Single image <-> single video follows the chosen media.
    if ((c.format === "SINGLE_IMAGE" || c.format === "SINGLE_VIDEO") && c.media[0]) c.format = c.media[0].kind === "video" ? "SINGLE_VIDEO" : "SINGLE_IMAGE";
    if (c.format === "CAROUSEL" && !c.carousel) c.carousel = { cards: [], autoOrderByPerformance: true, endCard: true };
    ch.creative = c;
  }
  return ch;
}

// ---------------------------------------------------------------------------------------------
// Builders used by create commands, createWithChildren, duplicate
// ---------------------------------------------------------------------------------------------

function buildCampaign(draft: SimState, ctx: Ctx, accountId: string, p: z.infer<typeof zCampaignCreateBody>, asDraft: boolean, defaultNames = asDraft): MetaCampaign {
  const obj = OBJECTIVES[p.objective];
  const setup = p.advantagePlusSetup ?? (obj.advantagePlusEligible && ctx.actor === "user");
  const cbo = p.advantageCampaignBudget ?? setup;
  const base: MetaCampaignEditable = {
    name: p.name ?? (defaultNames ? `New ${obj.label} Campaign` : ""),
    status: p.status ?? "ACTIVE",
    objective: p.objective,
    buyingType: p.buyingType ?? "AUCTION",
    specialAdCategories: [],
    specialAdCategoryCountries: [],
    advantagePlusSetup: setup,
    advantageCampaignBudget: cbo,
    budget: cbo && asDraft && p.budget === undefined ? { type: "DAILY", amount: 20 } : null,
    bidStrategy: cbo ? "LOWEST_COST_WITHOUT_CAP" : null,
    bidAmount: null,
    roasGoal: null,
    budgetSchedules: [],
    spendCap: null,
    catalogId: null,
    schedule: null,
    abTestEnabled: false,
    tags: [],
  };
  const ch = campaignChanges(ctx, base, { ...p, advantagePlusSetup: setup, advantageCampaignBudget: cbo });
  return newCampaign(draft, ctx, accountId, { ...base, ...ch });
}

function buildAdSet(draft: SimState, ctx: Ctx, campaign: MetaCampaign, p: AdSetBody, asDraft: boolean, defaultNames = asDraft): MetaAdSet {
  const eff = withDraft(campaign);
  const defaults = defaultAdSetFields(draft, ctx, eff, brandCountry(draft, campaign.accountId), asDraft);
  if (!defaultNames) defaults.name = "";
  const ch = adSetChanges(draft, ctx, defaults, eff, p);
  return newAdSet(draft, ctx, campaign, { ...defaults, ...ch });
}

/** Resolve creativeId for meta.ad.create / meta.ad.update (it replaces creative + identity). */
function useCreative(draft: SimState, ctx: Ctx, accountId: string, creativeId: string, body: { creative?: unknown; identity?: unknown }) {
  if (body.creative !== undefined || body.identity !== undefined)
    raise(customErr(ctx, { code: "invalid_parameter", title: "Invalid parameter", message: "Invalid parameter: pass either creativeId or creative/identity, not both.", field: "creativeId" }));
  const cr = draft.meta.creatives[creativeId];
  if (!cr || cr.accountId !== accountId) raise(customErr(ctx, { code: "not_found", title: "Ad creative not found", message: `Invalid parameter: ad creative ${creativeId} doesn't exist in this ad account.`, field: "creativeId" }));
  return cr;
}

function buildAd(draft: SimState, ctx: Ctx, adSet: MetaAdSet, p: AdBody, asDraft: boolean, defaultNames = asDraft): MetaAd {
  const campaign = withDraft(draft.meta.campaigns[adSet.campaignId]!);
  const defaults = defaultAdFields(draft, ctx, withDraft(adSet), campaign);
  if (!defaultNames) defaults.name = "";
  const ch = adChanges(ctx, defaults, p);
  return newAd(draft, ctx, adSet, { ...defaults, ...ch });
}

function assertParentUsable(ctx: Ctx, e: { status: string }, level: MetaLevel) {
  if (e.status === "DELETED") raise(err(ctx, "deleted", { level: LEVEL_LABEL[level] }));
  if (e.status === "ARCHIVED") raise(err(ctx, "archived", { level: LEVEL_LABEL[level] }));
}

/** Write items as drafts or live. */
function write(draft: SimState, ctx: Ctx, items: Item[], asDraft: boolean, opts: { forceLearningReset?: boolean } = {}) {
  if (asDraft) {
    stageItems(draft, ctx, items);
    return { published: [], reviewSubmitted: [], learningReset: [] };
  }
  // Unpublished (UI draft) entities stay drafts when edited by API actors: the edit lands on them
  // directly, and they're published with meta.drafts.publish.
  const live = items.filter((i) => rawEntity(draft, i.level, i.id)!.publishedAt !== null);
  const unpublished = items.filter((i) => rawEntity(draft, i.level, i.id)!.publishedAt === null);
  if (unpublished.length) stageItems(draft, ctx, unpublished);
  if (!live.length) return { published: [], reviewSubmitted: [], learningReset: [] };
  return commitBatch(draft, ctx, live, { fromDrafts: false, forceLearningReset: opts.forceLearningReset });
}

// ---------------------------------------------------------------------------------------------
// Advantage+ campaign budget toggles
// ---------------------------------------------------------------------------------------------

function cboToggleItems(ctx: Ctx, draft: SimState, campaign: MetaCampaign, effC: MetaCampaignEditable, turnOn: boolean, ch: Partial<MetaCampaignEditable>, useDraft: boolean): Item[] {
  const sets = adSetsOf(draft, campaign.id).filter((s) => s.status !== "ARCHIVED");
  const eff = (s: MetaAdSet) => (useDraft ? withDraft(s) : s);
  const items: Item[] = [];
  if (turnOn) {
    const budgets = sets.map((s) => eff(s).budget).filter((b): b is NonNullable<typeof b> => b !== null);
    const types = new Set(budgets.map((b) => b.type));
    if (types.size > 1)
      raise(customErr(ctx, { title: "Budgets don't match", message: "To turn on Advantage+ campaign budget, all ad sets must use the same budget type (daily or lifetime).", field: "advantageCampaignBudget" }));
    if (ch.budget === undefined) ch.budget = budgets.length ? { type: budgets[0]!.type, amount: round2(budgets.reduce((a, b) => a + b.amount, 0)) } : (effC.budget ?? { type: "DAILY", amount: 20 });
    const first = sets[0] ? eff(sets[0]) : null;
    if (ch.bidStrategy === undefined) ch.bidStrategy = first?.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP";
    if (ch.bidAmount === undefined) ch.bidAmount = first?.bidAmount ?? null;
    if (ch.roasGoal === undefined) ch.roasGoal = first?.roasGoal ?? null;
    for (const s of sets) items.push({ level: "adset", id: s.id, changes: { budget: null, bidStrategy: null, bidAmount: null, roasGoal: null, budgetSchedules: [] } });
  } else {
    const b = ch.budget ?? effC.budget;
    if (campaign.publishedAt && b?.type === "LIFETIME")
      raise(customErr(ctx, { title: "Can't turn off Advantage+ campaign budget", message: "Advantage+ campaign budget can't be turned off for published campaigns with a lifetime budget.", field: "advantageCampaignBudget" }));
    const n = Math.max(1, sets.length);
    for (const s of sets)
      items.push({
        level: "adset",
        id: s.id,
        changes: {
          budget: b ? { type: b.type, amount: Math.max(minDailyBudget(eff(s).performanceGoal, eff(s).billingEvent), round2(b.amount / n)) } : { type: "DAILY", amount: 20 },
          bidStrategy: effC.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP",
          bidAmount: effC.bidAmount,
          roasGoal: effC.roasGoal,
          spendLimits: null,
        },
      });
    Object.assign(ch, { budget: null, bidStrategy: null, bidAmount: null, roasGoal: null, budgetSchedules: [] });
  }
  return items;
}

function advantageLeverItems(draft: SimState, campaign: MetaCampaign, useDraft: boolean, existing: Item[]): Item[] {
  const out: Item[] = [];
  for (const s of adSetsOf(draft, campaign.id)) {
    if (s.status === "ARCHIVED") continue;
    const eff = useDraft ? withDraft(s) : s;
    const item = existing.find((i) => i.id === s.id) ?? { level: "adset" as const, id: s.id, changes: {} };
    item.changes.audience = { ...((item.changes.audience as MetaAdSetEditable["audience"]) ?? eff.audience), advantageAudience: true };
    item.changes.placements = { ...eff.placements, mode: "advantage", platforms: [], positions: [] };
    if (!existing.includes(item)) out.push(item);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

function levelEntity(draft: SimState, ctx: Ctx, level: MetaLevel, id: string): AnyEntity {
  return level === "campaign" ? getCampaign(draft, id, ctx) : level === "adset" ? getAdSet(draft, id, ctx) : getAd(draft, id, ctx);
}

function childrenOf(draft: SimState, level: MetaLevel, id: string, includeDeleted = false): { level: MetaLevel; e: AnyEntity }[] {
  if (level === "campaign") {
    const sets = adSetsOf(draft, id, includeDeleted);
    return [...sets.map((s) => ({ level: "adset" as const, e: s as AnyEntity })), ...sets.flatMap((s) => adsOf(draft, s.id, includeDeleted).map((a) => ({ level: "ad" as const, e: a as AnyEntity })))];
  }
  if (level === "adset") return adsOf(draft, id, includeDeleted).map((a) => ({ level: "ad" as const, e: a }));
  return [];
}

function deleteRaw(draft: SimState, level: MetaLevel, id: string) {
  if (level === "campaign") delete draft.meta.campaigns[id];
  else if (level === "adset") delete draft.meta.adSets[id];
  else delete draft.meta.ads[id];
}

/** Duplicate one entity (and optionally its children) as unpublished copies. Returns new ids. */
function duplicateTree(
  draft: SimState,
  ctx: Ctx,
  level: MetaLevel,
  src: AnyEntity,
  opts: { targetCampaign?: MetaCampaign; targetAdSet?: MetaAdSet; includeChildren: boolean; topName?: string; paused: boolean },
  created: { level: MetaLevel; id: string }[],
): string {
  const e = withDraft(src as never) as AnyEntity;
  const strip = (x: AnyEntity) => {
    const o = structuredClone(x) as unknown as Record<string, unknown>;
    for (const k of ["id", "accountId", "createdAt", "updatedAt", "publishedAt", "draft", "archivedAt", "deletedAt", "issues", "duplicatedFrom", "experimentId", "advantageState", "lastSignificantEditAt", "delivery", "budgetAllocation", "learning", "audienceSize", "pausedAt", "campaignId", "adSetId", "creativeId", "review", "rankings", "creativeHealth", "postId"])
      delete o[k];
    return o;
  };
  const fields = strip(e);
  if (opts.topName) fields.name = opts.topName;
  if (opts.paused) fields.status = "PAUSED";
  else if (fields.status === "ARCHIVED" || fields.status === "DELETED") fields.status = "PAUSED";
  if (level === "campaign") {
    const c = newCampaign(draft, ctx, src.accountId, fields as unknown as MetaCampaignEditable);
    c.duplicatedFrom = src.id;
    c.budgetSchedules = c.budgetSchedules.map((s) => ({ ...s, id: `bs_${ctx.nextId("meta:id:budgetSchedule")}` }));
    created.push({ level, id: c.id });
    if (opts.includeChildren)
      for (const s of adSetsOf(draft, src.id)) if (s.status !== "ARCHIVED") duplicateTree(draft, ctx, "adset", s, { targetCampaign: c, includeChildren: true, paused: false }, created);
    return c.id;
  }
  if (level === "adset") {
    const target = opts.targetCampaign ?? draft.meta.campaigns[(src as MetaAdSet).campaignId]!;
    const srcCampaign = withDraft(draft.meta.campaigns[(src as MetaAdSet).campaignId]!);
    const t = withDraft(target);
    if (t.objective !== srcCampaign.objective)
      raise(customErr(ctx, { title: "Objective doesn't match", message: `You can only copy this ad set to a campaign with the ${OBJECTIVES[srcCampaign.objective].label} objective.`, field: "targetCampaignId" }));
    const f = fields as unknown as MetaAdSetEditable;
    if (t.advantageCampaignBudget) {
      f.budget = null;
      f.bidStrategy = null;
      f.bidAmount = null;
      f.roasGoal = null;
      f.budgetSchedules = [];
    } else if (!f.budget) {
      f.budget = srcCampaign.budget ? { type: srcCampaign.budget.type, amount: srcCampaign.budget.amount } : { type: "DAILY", amount: 20 };
      f.bidStrategy = srcCampaign.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP";
      f.bidAmount = srcCampaign.bidAmount;
      f.spendLimits = null;
    }
    f.budgetSchedules = f.budgetSchedules.map((s) => ({ ...s, id: `bs_${ctx.nextId("meta:id:budgetSchedule")}` }));
    if (f.schedule.startTime < ctx.now) f.schedule = { startTime: ctx.now, endTime: f.schedule.endTime && f.schedule.endTime > ctx.now ? f.schedule.endTime : null };
    const s = newAdSet(draft, ctx, target, f);
    s.duplicatedFrom = src.id;
    created.push({ level, id: s.id });
    if (opts.includeChildren) for (const a of adsOf(draft, src.id)) if (a.status !== "ARCHIVED") duplicateTree(draft, ctx, "ad", a, { targetAdSet: s, includeChildren: false, paused: false }, created);
    return s.id;
  }
  const target = opts.targetAdSet ?? draft.meta.adSets[(src as MetaAd).adSetId]!;
  const f = fields as unknown as MetaAdEditable;
  if (f.creative.carousel) f.creative.carousel.cards = f.creative.carousel.cards.map((c) => ({ ...c, id: `card_${ctx.nextId("meta:id:card")}` }));
  const a = newAd(draft, ctx, target, f);
  a.duplicatedFrom = src.id;
  created.push({ level: "ad", id: a.id });
  return a.id;
}

const zLevelIds = { level: zLevel, ids: z.array(zId).min(1).max(1000) };

export const structureCommands: CommandDef[] = [
  defineCommand({
    type: "meta.campaign.create",
    description:
      "Create a Meta campaign (Ads Manager '+ Create'). Choose one of the six objectives (OUTCOME_AWARENESS, OUTCOME_TRAFFIC, OUTCOME_ENGAGEMENT, OUTCOME_LEADS, OUTCOME_APP_PROMOTION, OUTCOME_SALES), optional special ad categories, Advantage+ campaign setup and Advantage+ campaign budget (budget + bid strategy at campaign level). UI actors save a draft; API actors publish live with full validation (a campaign with no ad sets shows 'Not delivering'). Returns {id}.",
    schema: z.object({ accountId: zId, ...zCampaignCreateBody.shape, asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      if (Object.values(draft.meta.campaigns).filter((c) => c.accountId === p.accountId && c.status !== "DELETED").length >= OBJECT_LIMITS.campaignsPerAccount)
        failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `You've reached the limit of ${OBJECT_LIMITS.campaignsPerAccount.toLocaleString("en-US")} campaigns for this ad account.` });
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      const { accountId: _a, asDraft: _d, ...body } = p;
      void _a;
      void _d;
      const c = buildCampaign(draft, ctx, p.accountId, body, asDraft);
      if (asDraft) lenientCheck(draft, ctx, [{ level: "campaign", id: c.id }]);
      else commitBatch(draft, ctx, [{ level: "campaign", id: c.id, changes: {} }], { fromDrafts: true, aggregate: false });
      return { id: c.id };
    },
  }),

  defineCommand({
    type: "meta.campaign.createWithChildren",
    description:
      "Quick creation: create a campaign with one ad set and one ad in a single step (what the 'Create new campaign' dialog's Continue does). Missing values use Ads Manager defaults: brand country audience with Advantage+ audience, Advantage+ placements, default attribution (7-day click, 1-day engage-through, 1-day view), the objective's default conversion location and performance goal, the account's default Page / Instagram account / dataset. Errors use fields prefixed 'campaign.', 'adSet.' or 'ad.'. Returns {campaignId, adSetId, adId}.",
    schema: z.object({ accountId: zId, campaign: zCampaignCreateBody, adSet: zAdSetBody.optional(), ad: zAdBody.optional(), asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      const c = buildCampaign(draft, ctx, p.accountId, p.campaign, asDraft, true);
      const s = buildAdSet(draft, ctx, c, p.adSet ?? {}, asDraft, true);
      const a = buildAd(draft, ctx, s, p.ad ?? {}, asDraft, true);
      recomputeAdvantage(draft, c.id);
      const prefix = (l: MetaLevel) => (l === "campaign" ? "campaign" : l === "adset" ? "adSet" : "ad");
      const items: Item[] = [
        { level: "campaign", id: c.id, changes: {} },
        { level: "adset", id: s.id, changes: {} },
        { level: "ad", id: a.id, changes: {} },
      ];
      if (asDraft) lenientCheck(draft, ctx, items, prefix);
      else commitBatch(draft, ctx, items, { fromDrafts: true, aggregate: false, fieldPrefix: prefix });
      return { campaignId: c.id, adSetId: s.id, adId: a.id };
    },
  }),

  defineCommand({
    type: "meta.campaign.update",
    description:
      "Edit a campaign. Objective and special ad categories can't change after publish; daily/lifetime budget type can't switch after publish. Toggling advantageCampaignBudget moves budgets between the campaign and its ad sets (on: sum ad set budgets; off: split evenly). Turning advantagePlusSetup on also turns on Advantage+ audience and placements on its ad sets. UI actors save a draft ('In draft'); API actors write live. Large budget or bid strategy changes on Advantage+ campaign budget campaigns reset learning for all ad sets.",
    schema: z.object({ campaignId: zId, changes: zCampaignChanges, asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      const c = getCampaign(draft, p.campaignId, ctx);
      metaAccount(draft, ctx, c.accountId);
      const onlyName = Object.keys(defined(p.changes)).every((k) => k === "name");
      if (c.status === "DELETED") raise(err(ctx, "deleted", { level: "campaign" }));
      if (c.status === "ARCHIVED" && !onlyName) raise(err(ctx, "archived", { level: "campaign" }));
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      const useDraft = asDraft || c.publishedAt === null;
      const base = useDraft ? withDraft(c) : c;
      const ch = campaignChanges(ctx, base, p.changes);
      const items: Item[] = [];
      if (ch.advantageCampaignBudget !== undefined && ch.advantageCampaignBudget !== base.advantageCampaignBudget) items.push(...cboToggleItems(ctx, draft, c, base, ch.advantageCampaignBudget, ch, useDraft));
      if (ch.advantagePlusSetup === true && !base.advantagePlusSetup) {
        if (!base.advantageCampaignBudget && ch.advantageCampaignBudget === undefined) {
          ch.advantageCampaignBudget = true;
          items.push(...cboToggleItems(ctx, draft, c, base, true, ch, useDraft));
        }
        items.push(...advantageLeverItems(draft, c, useDraft, items));
      }
      if (ch.advantageCampaignBudget === false && base.advantagePlusSetup && ch.advantagePlusSetup === undefined) ch.advantagePlusSetup = false;
      const all: Item[] = [{ level: "campaign", id: c.id, changes: ch }, ...items];
      const res = write(draft, ctx, all, asDraft);
      recomputeAdvantage(draft, c.id);
      return { id: c.id, asDraft, learningReset: res.learningReset, reviewSubmitted: res.reviewSubmitted };
    },
  }),

  defineCommand({
    type: "meta.adset.create",
    description:
      "Create an ad set in a campaign. Defaults follow the objective (conversion location, performance goal, dataset + conversion event for conversion goals), the account's default Page/app/dataset, brand-country audience with Advantage+ audience, Advantage+ placements and the account attribution setting. Validates goals per objective/location, dataset connection, budgets (at least the account currency's minimum daily budget for how the ad set is billed, from meta.adAccount.minimumBudgets (sim values); a lifetime budget needs an end date and that minimum for each scheduled day), bid strategies, audience rules (special ad categories, Advantage+ age control <= 25, no detailed targeting exclusions), placements, EU beneficiary/payer. Adding to a live campaign as an API actor publishes immediately. Returns {id}.",
    schema: z.object({ campaignId: zId, ...adSetFields, asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      const c = getCampaign(draft, p.campaignId, ctx);
      metaAccount(draft, ctx, c.accountId);
      assertParentUsable(ctx, c, "campaign");
      if (adSetsOf(draft, c.id).length >= OBJECT_LIMITS.adSetsPerCampaign) raise(err(ctx, "tooManyAdSets", {}, "campaignId"));
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      const { campaignId: _c, asDraft: _d, ...body } = p;
      void _c;
      void _d;
      const s = buildAdSet(draft, ctx, c, body, asDraft);
      if (asDraft || c.publishedAt === null) {
        if (!asDraft && c.publishedAt === null) raise(err(ctx, "parentNotPublished", { parent: "campaign", level: "ad set" }, "campaignId"));
        lenientCheck(draft, ctx, [{ level: "adset", id: s.id }]);
      } else commitBatch(draft, ctx, [{ level: "adset", id: s.id, changes: {} }], { fromDrafts: true, aggregate: false });
      recomputeAdvantage(draft, c.id);
      return { id: s.id };
    },
  }),

  defineCommand({
    type: "meta.adset.update",
    description:
      "Edit an ad set. Nested objects (audience, placements, attribution, schedule) are merged with the current values; arrays replace. Significant edits (any audience/placement change, performance goal, conversion event, bid strategy, attribution, budget or bid change over 20%) reset the learning phase; audience/placement changes send the ad set's ads to review again. Changing the conversion location picks the location's default performance goal. UI actors save a draft; API actors write live.",
    schema: z.object({ adSetId: zId, changes: zAdSetBody, asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      const s = getAdSet(draft, p.adSetId, ctx);
      metaAccount(draft, ctx, s.accountId);
      const onlyName = Object.keys(defined(p.changes)).every((k) => k === "name");
      if (s.status === "DELETED") raise(err(ctx, "deleted", { level: "ad set" }));
      if (s.status === "ARCHIVED" && !onlyName) raise(err(ctx, "archived", { level: "ad set" }));
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      const useDraft = asDraft || s.publishedAt === null;
      const base = useDraft ? withDraft(s) : s;
      const campaign = draft.meta.campaigns[s.campaignId]!;
      const ch = adSetChanges(draft, ctx, base, useDraft ? withDraft(campaign) : campaign, p.changes);
      const before = { ...base };
      const res = write(draft, ctx, [{ level: "adset", id: s.id, changes: ch }], asDraft);
      recomputeAdvantage(draft, s.campaignId);
      return { id: s.id, asDraft, significantEdits: significantEdits("adset", before, ch), learningReset: res.learningReset, reviewSubmitted: res.reviewSubmitted };
    },
  }),

  defineCommand({
    type: "meta.ad.create",
    description:
      "Create an ad in an ad set. Identity defaults to the account's Facebook Page and Instagram account. Creative: format (SINGLE_IMAGE, SINGLE_VIDEO, CAROUSEL 2-10 cards, COLLECTION, FLEXIBLE up to 10 media, EXISTING_POST, CATALOG), media from the media library, up to 5 primary texts / headlines / descriptions, call to action valid for the destination, destination (website URL, instant form, messaging, call, app). Publishing creates a creative snapshot and sends the ad to review ('In review'; most ads are reviewed within 24 hours). Adding an ad to a live ad set is a significant edit (learning resets). Returns {id}.",
    schema: z.object({ adSetId: zId, ...adFields, asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      const s = getAdSet(draft, p.adSetId, ctx);
      metaAccount(draft, ctx, s.accountId);
      assertParentUsable(ctx, s, "adset");
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      const { adSetId: _s, asDraft: _d, creativeId, ...body } = p;
      void _s;
      void _d;
      const ad = buildAd(draft, ctx, s, body, asDraft);
      if (creativeId) {
        const cr = useCreative(draft, ctx, s.accountId, creativeId, body);
        ad.creative = structuredClone(cr.spec);
        ad.identity = { ...cr.identity };
        ad.creativeId = cr.id;
      }
      if (asDraft || s.publishedAt === null) {
        if (!asDraft && s.publishedAt === null) raise(err(ctx, "parentNotPublished", { parent: "ad set", level: "ad" }, "adSetId"));
        lenientCheck(draft, ctx, [{ level: "ad", id: ad.id }]);
        return { id: ad.id };
      }
      const r = commitBatch(draft, ctx, [{ level: "ad", id: ad.id, changes: {} }], { fromDrafts: true, aggregate: false });
      return { id: ad.id, reviewSubmitted: r.reviewSubmitted, learningReset: r.learningReset };
    },
  }),

  defineCommand({
    type: "meta.ad.update",
    description:
      "Edit an ad. Creative fields merge into the current creative (arrays such as media and text options replace). Creative or identity changes create a new creative, send the ad to review again and reset learning for its ad set; name, status and tracking changes don't. UI actors save a draft; API actors write live.",
    schema: z.object({ adId: zId, changes: zAdBody, asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      const ad = getAd(draft, p.adId, ctx);
      metaAccount(draft, ctx, ad.accountId);
      const onlyName = Object.keys(defined(p.changes)).every((k) => k === "name");
      if (ad.status === "DELETED") raise(err(ctx, "deleted", { level: "ad" }));
      if (ad.status === "ARCHIVED" && !onlyName) raise(err(ctx, "archived", { level: "ad" }));
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      const base = asDraft || ad.publishedAt === null ? withDraft(ad) : ad;
      const ch = adChanges(ctx, base, p.changes);
      if (p.changes.creativeId) {
        const cr = useCreative(draft, ctx, ad.accountId, p.changes.creativeId, p.changes);
        ch.creative = structuredClone(cr.spec);
        ch.identity = { ...cr.identity };
      }
      const res = write(draft, ctx, [{ level: "ad", id: ad.id, changes: ch }], asDraft);
      return { id: ad.id, asDraft, reviewSubmitted: res.reviewSubmitted, learningReset: res.learningReset };
    },
  }),

  defineCommand({
    type: "meta.entities.setStatus",
    description:
      "The on/off toggle for campaigns, ad sets or ads (bulk: pass several ids). Always immediate, never a draft. Turning an ad set back on after it was off for 7 or more days restarts the learning phase. Deleted or archived items can't be turned on or off.",
    schema: z.object({ ...zLevelIds, status: zStatus }),
    handler(draft, p, ctx) {
      const ents = p.ids.map((id) => levelEntity(draft, ctx, p.level, id));
      const accountIds = new Set(ents.map((e) => e.accountId));
      for (const id of accountIds) metaAccount(draft, ctx, id);
      for (const e of ents) {
        if (e.status === "DELETED") raise(err(ctx, "deleted", { level: LEVEL_LABEL[p.level] }, "ids"));
        if (e.status === "ARCHIVED") raise(err(ctx, "archived", { level: LEVEL_LABEL[p.level] }, "ids"));
      }
      if (p.status === "ACTIVE") for (const id of accountIds) if (draft.accounts[id]!.status === "disabled") raise(err(ctx, "accountDisabled", {}, "ids"));
      const updated: string[] = [];
      const learningReset: string[] = [];
      for (const e of ents) {
        if (e.draft && "status" in (e.draft.changes as object)) {
          const ch = { ...(e.draft.changes as Record<string, unknown>) };
          delete ch.status;
          e.draft = Object.keys(ch).length ? ({ ...e.draft, changes: ch } as never) : null;
        }
        if (e.status === p.status) continue;
        if (p.level === "adset" && e.publishedAt !== null) {
          const s = e as MetaAdSet;
          if (p.status === "PAUSED") s.pausedAt = ctx.now;
          else {
            if (s.pausedAt && (new Date(ctx.now).getTime() - new Date(s.pausedAt).getTime()) / 86_400_000 >= 7 && resetLearning(s, ctx.now)) learningReset.push(s.id);
            s.pausedAt = null;
          }
        }
        e.status = p.status;
        e.updatedAt = ctx.now;
        updated.push(e.id);
        ctx.ref(e.id);
      }
      return { updated, learningReset };
    },
  }),

  defineCommand({
    type: "meta.entities.archive",
    description: "Archive campaigns, ad sets or ads (and everything inside them). Archived items stop delivering and can only be renamed or deleted. Drafts that were never published can't be archived: delete them instead.",
    schema: z.object(zLevelIds),
    handler(draft, p, ctx) {
      const archived: string[] = [];
      for (const id of p.ids) {
        const e = levelEntity(draft, ctx, p.level, id);
        metaAccount(draft, ctx, e.accountId);
        if (e.status === "DELETED") raise(err(ctx, "deleted", { level: LEVEL_LABEL[p.level] }, "ids"));
        if (e.publishedAt === null) failCustom(ctx, { title: "Can't archive a draft", message: `This ${LEVEL_LABEL[p.level]} hasn't been published yet. Delete the draft instead.`, field: "ids" });
        for (const t of [{ level: p.level, e }, ...childrenOf(draft, p.level, id)]) {
          if (t.e.status === "ARCHIVED" || t.e.status === "DELETED") continue;
          if (t.e.publishedAt === null) {
            deleteRaw(draft, t.level, t.e.id);
            continue;
          }
          t.e.status = "ARCHIVED";
          t.e.archivedAt = ctx.now;
          t.e.draft = null;
          t.e.updatedAt = ctx.now;
          archived.push(t.e.id);
          ctx.ref(t.e.id);
        }
        if (p.level !== "campaign") recomputeAdvantage(draft, p.level === "adset" ? (e as MetaAdSet).campaignId : (e as MetaAd).campaignId);
      }
      return { archived };
    },
  }),

  defineCommand({
    type: "meta.entities.delete",
    description: "Delete campaigns, ad sets or ads (and everything inside them). Published items become 'Deleted' (still reported with 'Include deleted'); drafts that were never published are removed completely.",
    schema: z.object(zLevelIds),
    handler(draft, p, ctx) {
      const deleted: string[] = [];
      const removed: string[] = [];
      for (const id of p.ids) {
        const e = rawEntity(draft, p.level, id);
        if (!e) {
          if (removed.includes(id)) continue;
          raise(err(ctx, "notFound", { id }, "ids"));
        }
        metaAccount(draft, ctx, e.accountId);
        if (e.status === "DELETED") continue;
        const tree = [{ level: p.level, e }, ...childrenOf(draft, p.level, id)];
        for (const t of tree) {
          if (t.e.publishedAt === null) {
            deleteRaw(draft, t.level, t.e.id);
            removed.push(t.e.id);
          } else if (t.e.status !== "DELETED") {
            t.e.status = "DELETED";
            t.e.deletedAt = ctx.now;
            t.e.draft = null;
            t.e.updatedAt = ctx.now;
            deleted.push(t.e.id);
          }
          ctx.ref(t.e.id);
        }
        if (p.level !== "campaign") recomputeAdvantage(draft, p.level === "adset" ? (e as MetaAdSet).campaignId : (e as MetaAd).campaignId);
      }
      return { deleted, removed };
    },
  }),

  defineCommand({
    type: "meta.entities.rename",
    description: "Rename a campaign, ad set or ad (inline rename, applied immediately). Works on archived items too.",
    schema: z.object({ level: zLevel, id: zId, name: z.string() }),
    handler(draft, p, ctx) {
      const e = levelEntity(draft, ctx, p.level, p.id);
      metaAccount(draft, ctx, e.accountId);
      if (e.status === "DELETED") raise(err(ctx, "deleted", { level: LEVEL_LABEL[p.level] }));
      const name = p.name.trim();
      if (!name) raise(err(ctx, "nameRequired", { level: LEVEL_LABEL[p.level] }, "name"));
      if (name.length > 400) raise(err(ctx, "nameTooLong", { level: LEVEL_LABEL[p.level], max: 400 }, "name"));
      e.name = name;
      if (e.draft && "name" in (e.draft.changes as object)) {
        const ch = { ...(e.draft.changes as Record<string, unknown>) };
        delete ch.name;
        e.draft = Object.keys(ch).length ? ({ ...e.draft, changes: ch } as never) : null;
      }
      e.updatedAt = ctx.now;
      ctx.ref(e.id);
      return { id: e.id, name };
    },
  }),

  defineCommand({
    type: "meta.entities.duplicate",
    description:
      "Duplicate a campaign, ad set or ad (Ads Manager 'Duplicate'). Copies are named '<name> - Copy' ('- Copy 2', ...), get new ids, fresh learning, delivery and review, and start off (statusOption PAUSED, the default) or keep the original status (INHERITED). Ad sets can go to another campaign with the same objective (targetCampaignId); ads to another ad set (targetAdSetId). UI actors get drafts; API actors publish the copies (they go through review). Returns {ids, created}.",
    schema: z.object({
      level: zLevel,
      id: zId,
      targetCampaignId: zId.optional(),
      targetAdSetId: zId.optional(),
      copies: z.number().int().min(1).max(OBJECT_LIMITS.duplicateCopiesMax).default(1),
      includeChildren: z.boolean().default(true),
      statusOption: z.enum(["PAUSED", "INHERITED"]).default("PAUSED"),
      asDraft: zAsDraft,
    }),
    handler(draft, p, ctx) {
      const src = levelEntity(draft, ctx, p.level, p.id);
      metaAccount(draft, ctx, src.accountId);
      if (src.status === "DELETED") raise(err(ctx, "deleted", { level: LEVEL_LABEL[p.level] }));
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      let targetCampaign: MetaCampaign | undefined;
      let targetAdSet: MetaAdSet | undefined;
      if (p.targetCampaignId) {
        if (p.level !== "adset") failCustom(ctx, { title: "Invalid parameter", message: "targetCampaignId can only be used when duplicating ad sets.", field: "targetCampaignId" });
        targetCampaign = getCampaign(draft, p.targetCampaignId, ctx);
        if (targetCampaign.accountId !== src.accountId) raise(err(ctx, "wrongAccount", { kind: "campaign" }, "targetCampaignId"));
        assertParentUsable(ctx, targetCampaign, "campaign");
      }
      if (p.targetAdSetId) {
        if (p.level !== "ad") failCustom(ctx, { title: "Invalid parameter", message: "targetAdSetId can only be used when duplicating ads.", field: "targetAdSetId" });
        targetAdSet = getAdSet(draft, p.targetAdSetId, ctx);
        if (targetAdSet.accountId !== src.accountId) raise(err(ctx, "wrongAccount", { kind: "ad set" }, "targetAdSetId"));
        assertParentUsable(ctx, targetAdSet, "adset");
      }
      const siblings =
        p.level === "campaign"
          ? Object.values(draft.meta.campaigns).filter((c) => c.accountId === src.accountId)
          : p.level === "adset"
            ? adSetsOf(draft, targetCampaign?.id ?? (src as MetaAdSet).campaignId, true)
            : adsOf(draft, targetAdSet?.id ?? (src as MetaAd).adSetId, true);
      const taken = new Set(siblings.map((x) => x.name));
      const created: { level: MetaLevel; id: string }[] = [];
      const ids: string[] = [];
      for (let i = 0; i < p.copies; i++) {
        ids.push(duplicateTree(draft, ctx, p.level, src, { targetCampaign, targetAdSet, includeChildren: p.includeChildren, topName: copyName(withDraft(src as never as MetaCampaign).name, taken), paused: p.statusOption === "PAUSED" }, created));
      }
      for (const c of new Set(created.map((x) => (x.level === "campaign" ? x.id : x.level === "adset" ? draft.meta.adSets[x.id]!.campaignId : draft.meta.ads[x.id]!.campaignId)))) recomputeAdvantage(draft, c);
      const parentLive = p.level === "campaign" || (p.level === "adset" ? (targetCampaign ?? draft.meta.campaigns[(src as MetaAdSet).campaignId]!).publishedAt !== null : (targetAdSet ?? draft.meta.adSets[(src as MetaAd).adSetId]!).publishedAt !== null);
      if (!asDraft && parentLive) {
        const r = commitBatch(draft, ctx, created.map((c) => ({ ...c, changes: {} })), { fromDrafts: true, aggregate: false });
        return { ids, created, reviewSubmitted: r.reviewSubmitted };
      }
      lenientCheck(draft, ctx, created);
      return { ids, created };
    },
  }),

  defineCommand({
    type: "meta.entities.setBudget",
    description:
      "Bulk budget edit for campaigns (Advantage+ campaign budget) or ad sets: set exact amounts with `updates`, or adjust several at once with `ids` + `adjust` (set, increase/decrease by percent or amount). Applies immediately by default, like editing the Budget column in Ads Manager; pass asDraft: true to save drafts. Changes of more than 20% reset the learning phase. Returns {updated: [{id, from, to}], learningReset}.",
    schema: z.object({
      level: z.enum(["campaign", "adset"]),
      updates: z.array(z.object({ id: zId, amount: z.number().positive() })).max(1000).optional(),
      ids: z.array(zId).max(1000).optional(),
      adjust: z.object({ type: z.enum(["set", "increase_percent", "decrease_percent", "increase_amount", "decrease_amount"]), value: z.number().positive() }).optional(),
      asDraft: z.boolean().default(false),
    }),
    handler(draft, p, ctx) {
      const targets: { id: string; amount?: number }[] = p.updates ?? (p.ids ?? []).map((id) => ({ id }));
      if (!targets.length) failCustom(ctx, { title: "Nothing to update", message: "Select at least one campaign or ad set.", field: "ids" });
      if (!p.updates && !p.adjust) failCustom(ctx, { title: "Enter a budget", message: "Choose how to change the budget.", field: "adjust" });
      const items: Item[] = [];
      const updated: { id: string; from: number; to: number }[] = [];
      for (const t of targets) {
        const e = levelEntity(draft, ctx, p.level, t.id) as MetaCampaign | MetaAdSet;
        metaAccount(draft, ctx, e.accountId);
        const eff = p.asDraft ? withDraft(e as MetaCampaign) : e;
        if (p.level === "campaign" && !(eff as MetaCampaign).advantageCampaignBudget)
          failCustom(ctx, { title: "Budget is set at the ad set level", message: `"${eff.name}" doesn't use Advantage+ campaign budget. Edit the budgets of its ad sets instead.`, field: "ids" });
        if (p.level === "adset" && withDraft(draft.meta.campaigns[(e as MetaAdSet).campaignId]!).advantageCampaignBudget)
          raise({ ...err(ctx, "adSetBudgetWithCbo", {}, "ids") });
        const b = eff.budget;
        if (!b) raise(err(ctx, "adSetBudgetRequired", {}, "ids"));
        let to = t.amount ?? b.amount;
        if (p.adjust && t.amount === undefined) {
          const v = p.adjust.value;
          to = p.adjust.type === "set" ? v : p.adjust.type === "increase_percent" ? b.amount * (1 + v / 100) : p.adjust.type === "decrease_percent" ? b.amount * (1 - v / 100) : p.adjust.type === "increase_amount" ? b.amount + v : b.amount - v;
        }
        to = round2(to);
        if (to <= 0) raise(err(ctx, "budgetTooLow", { min: formatMoney(1) }, "adjust.value"));
        items.push({ level: p.level, id: e.id, changes: { budget: { type: b.type, amount: to } } });
        updated.push({ id: e.id, from: b.amount, to });
      }
      const res = write(draft, ctx, items, p.asDraft);
      return { updated, learningReset: res.learningReset };
    },
  }),

  defineCommand({
    type: "meta.budgetSchedule.set",
    description:
      "Schedule budget increases ('Budget scheduling') on a campaign with Advantage+ campaign budget or an ad set with its own budget. Daily budgets only. Each period raises the daily budget by a percent or an amount between startTime and endTime; periods can't overlap (max 50). Replaces the current list; pass [] to clear.",
    schema: z.object({ level: z.enum(["campaign", "adset"]), id: zId, schedules: z.array(zBudgetScheduleInput).max(BUDGET_SCHEDULING.maxPeriods * 2), asDraft: zAsDraft }),
    handler(draft, p, ctx) {
      const e = levelEntity(draft, ctx, p.level, p.id) as MetaCampaign | MetaAdSet;
      metaAccount(draft, ctx, e.accountId);
      assertParentUsable(ctx, e, p.level);
      const schedules = p.schedules.map((s) => ({ id: `bs_${ctx.nextId("meta:id:budgetSchedule")}`, startTime: isoNorm(s.startTime), endTime: isoNorm(s.endTime), increaseType: s.increaseType, value: s.value }));
      for (const [i, s] of schedules.entries()) if (s.endTime <= ctx.now) raise(err(ctx, "endInPast", {}, `schedules.${i}.endTime`));
      const asDraft = resolveAsDraft(ctx, p.asDraft);
      write(draft, ctx, [{ level: p.level, id: e.id, changes: { budgetSchedules: schedules } }], asDraft);
      return { id: e.id, schedules };
    },
  }),

  defineCommand({
    type: "meta.campaign.migrateToAdvantagePlus",
    description:
      "Turn a Sales, App promotion or Leads campaign into an Advantage+ campaign: Advantage+ campaign budget (ad set budgets summed into the campaign), Advantage+ audience and Advantage+ placements on every ad set. 'migrate' changes the campaign in place; 'copy_and_migrate' duplicates it first and migrates the copy (the original keeps running). Migrated ad sets re-enter the learning phase. Returns {campaignId}.",
    schema: z.object({ campaignId: zId, mode: z.enum(["migrate", "copy_and_migrate"]) }),
    handler(draft, p, ctx) {
      const src = getCampaign(draft, p.campaignId, ctx);
      metaAccount(draft, ctx, src.accountId);
      assertParentUsable(ctx, src, "campaign");
      const obj = OBJECTIVES[src.objective];
      if (!obj.advantagePlusEligible)
        failCustom(ctx, { title: "Advantage+ unavailable", message: `Advantage+ campaigns are available for Sales, App promotion and Leads campaigns. This campaign uses the ${obj.label} objective.`, field: "campaignId" });
      let c = src;
      const created: { level: MetaLevel; id: string }[] = [];
      if (p.mode === "copy_and_migrate") {
        const taken = new Set(Object.values(draft.meta.campaigns).filter((x) => x.accountId === src.accountId).map((x) => x.name));
        const id = duplicateTree(draft, ctx, "campaign", src, { includeChildren: true, topName: copyName(src.name, taken), paused: false }, created);
        c = draft.meta.campaigns[id]!;
      }
      const base = withDraft(c);
      const ch: Partial<MetaCampaignEditable> = { advantagePlusSetup: true };
      const items: Item[] = [];
      if (!base.advantageCampaignBudget) {
        ch.advantageCampaignBudget = true;
        items.push(...cboToggleItems(ctx, draft, c, base, true, ch, true));
      }
      items.push(...advantageLeverItems(draft, c, true, items));
      const all: Item[] = [{ level: "campaign", id: c.id, changes: ch }, ...items];
      if (p.mode === "copy_and_migrate") {
        for (const it of all) Object.assign(rawEntity(draft, it.level, it.id)!, it.changes);
        if (src.publishedAt !== null) commitBatch(draft, ctx, created.map((x) => ({ ...x, changes: {} })), { fromDrafts: true, aggregate: false });
      } else if (c.publishedAt === null) stageItems(draft, ctx, all);
      else commitBatch(draft, ctx, all, { fromDrafts: false, forceLearningReset: true });
      for (const s of adSetsOf(draft, c.id)) if (s.publishedAt !== null) resetLearning(s, ctx.now);
      recomputeAdvantage(draft, c.id);
      ctx.ref(c.id);
      return { campaignId: c.id, advantageState: draft.meta.campaigns[c.id]!.advantageState };
    },
  }),

  defineCommand({
    type: "meta.drafts.publish",
    description:
      "'Review and publish': validate and publish drafts in an ad account (all of them, or the given ids). Every item gets full validation first; if anything fails, nothing is published and the error lists each problem. Publishing merges draft edits, applies learning-phase resets for significant edits, creates creative snapshots and sends new or edited ads to review. Requires a payment method. Returns {published: [{level, id}], reviewSubmitted: adIds, learningReset: adSetIds}.",
    schema: z.object({ accountId: zId, ids: z.array(zId).max(5000).optional() }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      let drafts = draftsOf(draft, p.accountId);
      if (p.ids) {
        const want = new Set(p.ids);
        for (const id of p.ids) {
          const e = draft.meta.campaigns[id] ?? draft.meta.adSets[id] ?? draft.meta.ads[id];
          if (!e) raise(err(ctx, "notFound", { id }, "ids"));
          if (e.accountId !== p.accountId) raise(err(ctx, "wrongAccount", { kind: "item" }, "ids"));
        }
        drafts = drafts.filter((d) => want.has(d.id));
      }
      if (!drafts.length) raise(err(ctx, "nothingToPublish", {}, "ids"));
      const items: Item[] = drafts.map((d) => {
        const e = rawEntity(draft, d.level, d.id)!;
        return { level: d.level, id: d.id, changes: { ...((e.draft?.changes as Record<string, unknown>) ?? {}) } };
      });
      items.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
      return commitBatch(draft, ctx, items, { fromDrafts: true });
    },
  }),

  defineCommand({
    type: "meta.drafts.discard",
    description: "'Discard drafts': drop unpublished edits from published items and delete items that were never published (with their unpublished children). All drafts in the account, or the given ids.",
    schema: z.object({ accountId: zId, ids: z.array(zId).max(5000).optional() }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      let drafts = draftsOf(draft, p.accountId);
      if (p.ids) {
        const want = new Set(p.ids);
        drafts = drafts.filter((d) => want.has(d.id));
      }
      if (!drafts.length) raise(err(ctx, "nothingToPublish", {}, "ids"));
      const discarded: string[] = [];
      const removed: string[] = [];
      for (const d of drafts.sort((a, b) => ORDER[a.level] - ORDER[b.level])) {
        const e = rawEntity(draft, d.level, d.id);
        if (!e) continue;
        if (e.publishedAt === null) {
          for (const t of [{ level: d.level, e }, ...childrenOf(draft, d.level, d.id, true)]) {
            if (t.e.publishedAt === null) {
              deleteRaw(draft, t.level, t.e.id);
              removed.push(t.e.id);
            }
          }
          if (d.level !== "campaign") recomputeAdvantage(draft, (e as MetaAdSet | MetaAd).campaignId);
        } else {
          e.draft = null;
          discarded.push(e.id);
        }
        ctx.ref(d.id);
      }
      return { discarded, removed };
    },
  }),

  defineCommand({
    type: "meta.ad.requestReview",
    description:
      "'Request review' for a rejected ad (Account quality / Ads Manager). Only rejected ads; one request per rejected version. The ad shows 'In review' until the decision arrives (usually within 24-48 hours): approved ads start delivering, denied ads stay rejected and must be edited. Returns the ad's review state.",
    schema: z.object({ adId: zId, reason: z.string().max(1000).optional() }),
    handler(draft, p, ctx) {
      const ad = getAd(draft, p.adId, ctx);
      metaAccount(draft, ctx, ad.accountId);
      if (ad.status === "DELETED") raise(err(ctx, "deleted", { level: "ad" }));
      const review = requestAdReview(draft, ctx, ad);
      ctx.ref(ad.id);
      return { adId: ad.id, review: { status: review.status, appeal: { status: review.appeal!.status, requestedAt: review.appeal!.requestedAt, completesAt: review.appeal!.completesAt } } };
    },
  }),
];

export { defaultDestination, defaultCtaFor, campaignChanges, adSetChanges, adChanges };
export type { CampaignBody, AdSetBody, AdBody };
