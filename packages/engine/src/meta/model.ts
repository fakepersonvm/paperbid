// OWNER: meta-spec. Shared Meta selectors and helpers used by the commands team, the delivery
// team and the web UI. Pure functions only (no state mutation) EXCEPT ensureMetaAccount() and
// newMetaId(), which take the draft + ctx and are documented as such.

import { hash } from "../core/rng.ts";
import { addDays, daysBetween, localDateOf, UTC_ZONE, type ISODateTime } from "../core/time.ts";
import { accountDate } from "../core/clock.ts";
import type { AdAccount, Actor, Ctx, SimError, SimState } from "../core/types.ts";
import { SimFailure } from "../core/types.ts";
import type {
  MetaAccountId,
  MetaAd,
  MetaAdReview,
  MetaAdSet,
  MetaAdSetEditable,
  MetaAdAccountSettings,
  MetaAdvantageState,
  MetaAttributionSetting,
  MetaAudienceTargeting,
  MetaBudget,
  MetaCampaign,
  MetaCampaignEditable,
  MetaAdEditable,
  MetaCreativeSpec,
  MetaDeliveryRuntime,
  MetaLearningState,
  MetaLevel,
  MetaPlacementSettings,
  MetaState,
} from "./types.ts";
import { META_ERRORS, type MetaErrorKey } from "./spec/errors.ts";
import { DEFAULT_ATTRIBUTION, type MetaAttributionWindow } from "./spec/attribution.ts";
import { BID_STRATEGIES, minimumBudgetRow, minimumBudgetTier, type MetaBidStrategy } from "./spec/bidding.ts";
import { OBJECTIVES, PERFORMANCE_GOALS, type MetaPerformanceGoal, type MetaBillingEvent } from "./spec/objectives.ts";
import { ADSET_SIGNIFICANT_EDITS, CAMPAIGN_SIGNIFICANT_EDITS, AD_SIGNIFICANT_EDITS, LEARNING_PHASE, type SignificantEditRule } from "./spec/learning.ts";
import { DELIVERY_STATUS_INFO, type MetaDeliveryStatus, type MetaEffectiveStatus } from "./spec/statuses.ts";
import { ALL_LOCATIONS, DETAILED_TARGETING_OPTIONS, type DetailedTargetingOption, type MetaLocationOption } from "./spec/targeting.ts";
import { BILLING } from "./spec/tools.ts";

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

export function emptyMetaState(): MetaState {
  return {
    version: 1,
    businesses: {},
    pages: {},
    instagramAccounts: {},
    apps: {},
    accounts: {},
    campaigns: {},
    adSets: {},
    ads: {},
    creatives: {},
    images: {},
    videos: {},
    posts: {},
    customAudiences: {},
    savedAudiences: {},
    datasets: {},
    customConversions: {},
    catalogs: {},
    products: {},
    productSets: {},
    leadForms: {},
    leads: {},
    experiments: {},
    rules: {},
    recommendations: {},
    columnPresets: {},
    savedReports: {},
    adLibrary: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------------------------

export type MetaIdKind =
  | "campaign"
  | "adset"
  | "ad"
  | "creative"
  | "business"
  | "page"
  | "instagram"
  | "app"
  | "dataset"
  | "audience"
  | "savedAudience"
  | "customConversion"
  | "video"
  | "post"
  | "catalog"
  | "product"
  | "productSet"
  | "form"
  | "lead"
  | "experiment"
  | "rule"
  | "recommendation"
  | "transaction"
  | "misc";

const ID_SHAPES: Record<Exclude<MetaIdKind, "campaign" | "adset" | "ad" | "creative">, { prefix: string; length: number }> = {
  business: { prefix: "10", length: 16 },
  page: { prefix: "1", length: 15 },
  instagram: { prefix: "17841", length: 17 },
  app: { prefix: "1", length: 16 },
  dataset: { prefix: "1", length: 16 },
  audience: { prefix: "238", length: 17 },
  savedAudience: { prefix: "238", length: 17 },
  customConversion: { prefix: "1", length: 16 },
  video: { prefix: "1", length: 16 },
  post: { prefix: "1", length: 16 },
  catalog: { prefix: "1", length: 16 },
  product: { prefix: "2", length: 16 },
  productSet: { prefix: "1", length: 16 },
  form: { prefix: "1", length: 16 },
  lead: { prefix: "1", length: 16 },
  experiment: { prefix: "6", length: 16 },
  rule: { prefix: "238", length: 17 },
  recommendation: { prefix: "rec_", length: 16 },
  transaction: { prefix: "", length: 16 },
  misc: { prefix: "", length: 15 },
};

const digits = (n: number, len: number) => String(n % 10 ** Math.min(len, 15)).padStart(len, "0").slice(-len);

/**
 * Deterministic Meta-style id. MUTATES draft.counters via ctx.nextId.
 * - campaign/adset/ad/creative: 18 digits "1202" + 8-digit sequence + 6-digit hash. They share one
 *   counter so they're unique across levels and increase over time (like real ids).
 * - others: kind-specific prefix and length (pages 15, IG 17 "17841...", audiences 17 "238...").
 */
export function newMetaId(draft: SimState, ctx: Ctx, kind: MetaIdKind): string {
  if (kind === "campaign" || kind === "adset" || kind === "ad" || kind === "creative") {
    const n = ctx.nextId("meta:id");
    return `1202${digits(n, 8)}${digits(hash(draft.seed, kind, n), 6)}`;
  }
  const shape = ID_SHAPES[kind];
  const n = ctx.nextId(`meta:id:${kind}`);
  const seq = digits(n, 6);
  const fillLen = Math.max(1, shape.length - shape.prefix.length - seq.length);
  let fill = "";
  let i = 0;
  while (fill.length < fillLen) fill += String(hash(draft.seed, kind, n, i++));
  return `${shape.prefix}${fill.slice(0, fillLen)}${seq}`;
}

/** 32-hex image hash (Marketing API image_hash). MUTATES counters via ctx.nextId. */
export function newImageHash(draft: SimState, ctx: Ctx, name: string): string {
  const n = ctx.nextId("meta:id:image");
  let out = "";
  for (let i = 0; out.length < 32; i++) out += hash(draft.seed, "image", name, n, i).toString(16).padStart(8, "0");
  return out.slice(0, 32);
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

const API_ACTORS: Actor[] = ["api", "mcp", "cli"];

/** Build a platform-shaped SimError from a template. `{var}` placeholders are filled from vars.
 * API-ish actors get the Graph API "(#code) " prefix. */
export function metaError(key: MetaErrorKey, vars: Record<string, string | number> = {}, opts: { field?: string; actor?: Actor } = {}): SimError {
  const t = META_ERRORS[key];
  const fill = (s: string) =>
    s.replace(/\{(a:)?(\w+)\}/g, (_, art: string | undefined, k: string) => {
      // {a:level} -> "a campaign" / "an ad set" (English indefinite article before the value).
      if (art && k in vars) {
        const v = String(vars[k]);
        return `${/^[aeiou]/i.test(v) ? "an" : "a"} ${v}`;
      }
      if (k in vars) return String(vars[k]);
      const lower = k.charAt(0).toLowerCase() + k.slice(1);
      if (lower in vars) {
        const v = String(vars[lower]);
        return v.charAt(0).toUpperCase() + v.slice(1);
      }
      return `{${k}}`;
    });
  const message = fill(t.message);
  const prefix = opts.actor && API_ACTORS.includes(opts.actor) ? `(#${t.platformCode}) ` : "";
  return {
    code: t.code,
    title: fill(t.title),
    message: prefix + message,
    platformCode: t.platformCode,
    field: opts.field,
    transient: t.code === "transient" || undefined,
  };
}

/** Throw a Meta error (use inside command handlers). */
export function metaFail(ctx: Pick<Ctx, "actor"> | null, key: MetaErrorKey, vars: Record<string, string | number> = {}, field?: string): never {
  throw new SimFailure(metaError(key, vars, { field, actor: ctx?.actor }));
}

// ---------------------------------------------------------------------------------------------
// Getters
// ---------------------------------------------------------------------------------------------

export const LEVEL_LABEL: Record<MetaLevel, string> = { campaign: "campaign", adset: "ad set", ad: "ad" };

export function getMetaAdAccount(state: SimState, accountId: string, ctx?: Pick<Ctx, "actor">): AdAccount {
  const acct = state.accounts[accountId];
  if (!acct) metaFail(ctx ?? null, "notFound", { id: accountId }, "accountId");
  if (acct.platform !== "meta") metaFail(ctx ?? null, "wrongPlatform", { id: accountId }, "accountId");
  return acct;
}

export function getCampaign(state: SimState, id: string, ctx?: Pick<Ctx, "actor">): MetaCampaign {
  return state.meta.campaigns[id] ?? metaFail(ctx ?? null, "notFound", { id }, "campaignId");
}
export function getAdSet(state: SimState, id: string, ctx?: Pick<Ctx, "actor">): MetaAdSet {
  return state.meta.adSets[id] ?? metaFail(ctx ?? null, "notFound", { id }, "adSetId");
}
export function getAd(state: SimState, id: string, ctx?: Pick<Ctx, "actor">): MetaAd {
  return state.meta.ads[id] ?? metaFail(ctx ?? null, "notFound", { id }, "adId");
}
export function getEntity(state: SimState, level: MetaLevel, id: string, ctx?: Pick<Ctx, "actor">): MetaCampaign | MetaAdSet | MetaAd {
  return level === "campaign" ? getCampaign(state, id, ctx) : level === "adset" ? getAdSet(state, id, ctx) : getAd(state, id, ctx);
}
/** Find the level of an 18-digit id. */
export function levelOf(state: SimState, id: string): MetaLevel | null {
  if (state.meta.campaigns[id]) return "campaign";
  if (state.meta.adSets[id]) return "adset";
  if (state.meta.ads[id]) return "ad";
  return null;
}

/** Throws if the entity is deleted, or archived and `field` isn't the name. */
export function assertEditable(entity: { status: string; deletedAt: string | null }, level: MetaLevel, ctx?: Pick<Ctx, "actor">, onlyName = false) {
  if (entity.status === "DELETED" || entity.deletedAt) metaFail(ctx ?? null, "deleted", { level: LEVEL_LABEL[level] });
  if (entity.status === "ARCHIVED" && !onlyName) metaFail(ctx ?? null, "archived", { level: LEVEL_LABEL[level] });
}

const live = (e: { status: string }) => e.status !== "DELETED";

export function campaignsOf(state: SimState, accountId: MetaAccountId, includeDeleted = false): MetaCampaign[] {
  return Object.values(state.meta.campaigns).filter((c) => c.accountId === accountId && (includeDeleted || live(c)));
}
export function adSetsOf(state: SimState, campaignId: string, includeDeleted = false): MetaAdSet[] {
  return Object.values(state.meta.adSets).filter((s) => s.campaignId === campaignId && (includeDeleted || live(s)));
}
export function adsOf(state: SimState, adSetId: string, includeDeleted = false): MetaAd[] {
  return Object.values(state.meta.ads).filter((a) => a.adSetId === adSetId && (includeDeleted || live(a)));
}
export function adsOfCampaign(state: SimState, campaignId: string, includeDeleted = false): MetaAd[] {
  return Object.values(state.meta.ads).filter((a) => a.campaignId === campaignId && (includeDeleted || live(a)));
}
export function metaAccountIds(state: SimState): MetaAccountId[] {
  return Object.values(state.accounts).filter((a) => a.platform === "meta").map((a) => a.id);
}

// ---------------------------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------------------------

/** Entity with unpublished edits overlaid (what the edit panel and tables show). */
export function withDraft<T extends { draft: { changes: object } | null }>(entity: T): T {
  if (!entity.draft) return entity;
  return { ...entity, ...entity.draft.changes };
}
export const hasDraft = (e: { draft: unknown; publishedAt: string | null }) => e.draft !== null || e.publishedAt === null;
export const isPublished = (e: { publishedAt: string | null }) => e.publishedAt !== null;

/** Every campaign/ad set/ad with unpublished work in an account (publish bar count). */
export function draftsOf(state: SimState, accountId: MetaAccountId): { level: MetaLevel; id: string; isNew: boolean }[] {
  const out: { level: MetaLevel; id: string; isNew: boolean }[] = [];
  const push = (level: MetaLevel, e: MetaCampaign | MetaAdSet | MetaAd) => {
    if (e.accountId !== accountId || e.status === "DELETED") return;
    if (e.publishedAt === null || e.draft) out.push({ level, id: e.id, isNew: e.publishedAt === null });
  };
  for (const c of Object.values(state.meta.campaigns)) push("campaign", c);
  for (const s of Object.values(state.meta.adSets)) push("adset", s);
  for (const a of Object.values(state.meta.ads)) push("ad", a);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Defaults (used by creation commands and the creation UI)
// ---------------------------------------------------------------------------------------------

export function defaultAttribution(): MetaAttributionSetting {
  return { ...DEFAULT_ATTRIBUTION };
}

export function defaultAudience(countryCode = "US"): MetaAudienceTargeting {
  const loc = ALL_LOCATIONS.find((l) => l.key === countryCode);
  return {
    advantageAudience: true,
    locations: {
      include: [{ key: countryCode, name: loc?.name ?? countryCode, type: "country", countryCode, radius: null, radiusUnit: null }],
      exclude: [],
      locationType: "home_and_recent",
    },
    minAgeControl: 18,
    languages: [],
    excludedCustomAudienceIds: [],
    ageMin: 18,
    ageMax: 65,
    gender: "all",
    customAudienceIds: [],
    detailedTargeting: [],
    detailedTargetingExclusions: [],
    advantageDetailedTargeting: false,
    advantageLookalike: false,
    advantageCustomAudience: false,
    savedAudienceId: null,
    connections: { pageIds: [], excludePageIds: [] },
  };
}

export function defaultPlacements(): MetaPlacementSettings {
  return { mode: "advantage", devices: "all", platforms: [], positions: [], mobileOs: "all", wifiOnly: false };
}

export function emptyCreativeSpec(): MetaCreativeSpec {
  return {
    format: "SINGLE_IMAGE",
    media: [],
    primaryTexts: [""],
    headlines: [""],
    descriptions: [""],
    callToAction: "LEARN_MORE",
    destination: { type: "WEBSITE", url: null, displayLink: null, deepLink: null, phoneNumber: null, leadFormId: null, appId: null, messageTemplate: null, instantExperienceId: null },
    carousel: null,
    collection: null,
    catalog: null,
    existingPost: null,
    placementCustomizations: {},
    enhancements: {},
    multiAdvertiserAds: true,
    partnership: null,
    translations: {},
  };
}

export function emptyDeliveryRuntime(): MetaDeliveryRuntime {
  return {
    status: "draft",
    spendToday: 0,
    spendTodayDate: null,
    spendThisWeek: 0,
    weekStart: null,
    lifetimeSpend: 0,
    lifetimeImpressions: 0,
    lastDeliveredAt: null,
    firstDeliveredAt: null,
    pacing: 1,
    budgetExhaustedToday: false,
    completedAt: null,
  };
}

export function emptyLearningState(goal?: MetaPerformanceGoal): MetaLearningState {
  return {
    phase: goal && !PERFORMANCE_GOALS[goal].learningPhase ? "not_applicable" : "not_started",
    startedAt: null,
    eventsSinceStart: 0,
    eventsLast7d: 0,
    dailyEvents: [],
    exitedAt: null,
    limitedReason: null,
    lastSignificantEditAt: null,
    resetCount: 0,
  };
}

export function emptyReview(): MetaAdReview {
  return { status: "NOT_SUBMITTED", submittedAt: null, completesAt: null, decision: null, reviewedAt: null, reasons: [], appeal: null, reviewCount: 0 };
}

// ---------------------------------------------------------------------------------------------
// Account bootstrap (Business portfolio, Page, Instagram account per brand)
// ---------------------------------------------------------------------------------------------

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "business";

/**
 * Make sure a Meta ad account has its Meta-side settings and a Business portfolio, Facebook Page and
 * Instagram account (one set per brand, shared by that brand's accounts). Idempotent.
 * MUTATES draft. Commands call this before touching an account; metaSystem.tick calls it for new accounts.
 */
export function ensureMetaAccount(draft: SimState, ctx: Ctx, accountId: MetaAccountId): MetaAdAccountSettings {
  const existing = draft.meta.accounts[accountId];
  if (existing) return existing;
  const acct = getMetaAdAccount(draft, accountId, ctx);
  const brand = draft.brands[acct.brandId];
  const brandName = brand?.name ?? acct.name;
  let business = Object.values(draft.meta.businesses).find((b) => b.brandId === acct.brandId);
  if (!business) {
    const businessId = newMetaId(draft, ctx, "business");
    business = {
      id: businessId,
      name: brandName,
      brandId: acct.brandId,
      createdAt: draft.now,
      verificationStatus: "not_verified",
      primaryPageId: null,
      adAccountIds: [],
      pageIds: [],
      instagramAccountIds: [],
      datasetIds: [],
      catalogIds: [],
      appIds: [],
      people: [{ id: "you", name: "You", email: "you@example.com", role: "full_control", isYou: true, addedAt: draft.now }],
      domains: [],
      blockLists: [],
      politicalAuthorization: { status: "none", disclaimers: [] },
    };
    draft.meta.businesses[businessId] = business;
    const pageId = newMetaId(draft, ctx, "page");
    const website = brand?.website ?? null;
    draft.meta.pages[pageId] = {
      id: pageId,
      businessId,
      name: brandName,
      username: slug(brandName),
      category: brand?.vertical ?? "Brand",
      profileImage: null,
      coverImage: null,
      website,
      phone: null,
      followers: 200 + (hash(draft.seed, pageId) % 4800),
      likes: 180 + (hash(draft.seed, pageId, "likes") % 4500),
      createdAt: draft.now,
      whatsappNumber: null,
      messengerEnabled: true,
    };
    const igId = newMetaId(draft, ctx, "instagram");
    draft.meta.instagramAccounts[igId] = {
      id: igId,
      businessId,
      pageId,
      username: slug(brandName),
      name: brandName,
      profileImage: null,
      accountType: "business",
      followers: 300 + (hash(draft.seed, igId) % 9000),
      createdAt: draft.now,
    };
    business.pageIds.push(pageId);
    business.instagramAccountIds.push(igId);
    business.primaryPageId = pageId;
  }
  if (!business.adAccountIds.includes(accountId)) business.adAccountIds.push(accountId);
  const pageId = business.primaryPageId;
  const igId = Object.values(draft.meta.instagramAccounts).find((i) => i.pageId === pageId)?.id ?? null;
  const datasetId = business.datasetIds.find((d) => draft.meta.datasets[d]?.accountIds.includes(accountId)) ?? null;
  const settings: MetaAdAccountSettings = {
    accountId,
    businessId: business.id,
    defaultPageId: pageId,
    defaultInstagramAccountId: igId,
    defaultDatasetId: datasetId,
    defaultAttribution: defaultAttribution(),
    placementExclusions: [],
    placementExclusionsByObjective: {},
    brandSafety: { inventoryFilter: "MODERATE", blockListIds: [], contentTypeExclusions: [] },
    spendingLimit: acct.spendCap,
    spendingLimitBaseline: 0,
    spendingLimitResetAt: null,
    billing: {
      paymentModel: "automatic",
      paymentMethods: [
        { id: `pm_${ctx.nextId("meta:id:pm")}`, type: "prepaid_funds", label: "Paperbid paper money", last4: null, expires: null, isPrimary: true, simulateFailure: false, addedAt: draft.now },
      ],
      threshold: BILLING.thresholdLadderUSD[0],
      thresholdLadderStep: 0,
      unbilledSpend: 0,
      billingDay: Number(accountDate(draft, acct.id, acct.createdAt).slice(8, 10)),
      nextBillDate: addDays(accountDate(draft, acct.id), 30),
      transactions: [],
      failedPayment: null,
    },
    tablePrefs: { columnPresetId: "performance", datePreset: "last_7d", breakdown: null, attributionComparison: false },
    opportunityScore: { score: 0, updatedAt: null },
    accountQuality: { status: "ok", issues: [] },
    runtime: { spendToday: 0, spendTodayDate: null, highestMonthlySpend: 0 },
    createdAt: draft.now,
  };
  draft.meta.accounts[accountId] = settings;
  // Opening paper money shows in Payment activity as prepaid funds added.
  recordPrepaidFunding(draft, ctx, settings, acct.balance + acct.amountSpent, "Opening paper money");
  return settings;
}

/** True when the account pays from prepaid funds / ad credit (no threshold charges). */
export function isPrepaid(s: MetaAdAccountSettings): boolean {
  const pm = s.billing.paymentMethods.find((m) => m.isPrimary) ?? s.billing.paymentMethods[0] ?? null;
  return s.billing.paymentModel === "manual" || !pm || pm.type === "prepaid_funds" || pm.type === "ad_credit";
}

/**
 * Record paper money added to a prepaid Meta account as a "Funds added" transaction (kind
 * prepaid_funding), like Payment activity shows for prepaid funds / manual payments. Called for the
 * opening balance when the account is set up (ensureMetaAccount) and on account.addFunds
 * (metaSystem.onFundsAdded). Threshold-billed accounts get no row: the money is only the sim's wallet.
 */
export function recordPrepaidFunding(draft: SimState, ctx: Ctx, s: MetaAdAccountSettings, amount: number, description?: string): void {
  if (!(amount > 0) || !isPrepaid(s)) return;
  const pm = s.billing.paymentMethods.find((m) => m.isPrimary) ?? s.billing.paymentMethods[0] ?? null;
  const id = `${newMetaId(draft, ctx, "transaction")}-${String(1_000_000 + ctx.nextId("meta:txSuffix")).slice(-7)}`;
  s.billing.transactions.unshift({ id, at: ctx.now, kind: "prepaid_funding", amount: Math.round(amount * 100) / 100, status: "paid", paymentMethodId: pm?.id ?? null, periodFrom: null, periodTo: null, ...(description ? { description } : {}) });
  if (s.billing.transactions.length > 500) s.billing.transactions.length = 500;
}

// ---------------------------------------------------------------------------------------------
// Budget / bidding resolution
// ---------------------------------------------------------------------------------------------

export interface ResolvedBudget {
  /** Where the budget lives. */
  level: "campaign" | "adset";
  budget: MetaBudget | null;
  bidStrategy: MetaBidStrategy;
  bidAmount: number | null;
  roasGoal: number | null;
}

/** Budget and bid strategy that apply to an ad set (campaign-level when Advantage+ campaign budget). */
export function resolveBudget(campaign: MetaCampaignEditable, adSet: MetaAdSetEditable): ResolvedBudget {
  if (campaign.advantageCampaignBudget) {
    return { level: "campaign", budget: campaign.budget, bidStrategy: campaign.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP", bidAmount: campaign.bidAmount, roasGoal: campaign.roasGoal };
  }
  return { level: "adset", budget: adSet.budget, bidStrategy: adSet.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP", bidAmount: adSet.bidAmount, roasGoal: adSet.roasGoal };
}

/** Bid strategy label as Ads Manager shows it ("Highest value" for value goals). */
export function bidStrategyLabel(strategy: MetaBidStrategy, goal: MetaPerformanceGoal | null): string {
  const info = BID_STRATEGIES[strategy];
  return goal === "VALUE" && info.valueLabel ? info.valueLabel : info.label;
}

/** Minimum daily budget for an ad set, in the account currency's major unit, read from the sim's minimum_budgets
 * table (spec/bidding.ts, sim values) by the tier its billing event falls in. The goal is kept for callers: in the
 * Marketing API the tier follows what the ad set is billed on. Unknown currencies fall back to the USD row. */
export function minDailyBudget(goal: MetaPerformanceGoal, billingEvent: MetaBillingEvent, currency = "USD"): number {
  void goal;
  const row = minimumBudgetRow(currency) ?? minimumBudgetRow("USD")!;
  return row[minimumBudgetTier(billingEvent)] / row.offset;
}

/** Minimum lifetime budget = daily minimum x scheduled days (rounded up, at least 1 day). */
export function minLifetimeBudget(dailyMin: number, startTime: ISODateTime, endTime: ISODateTime): number {
  const days = Math.max(1, Math.ceil((new Date(endTime).getTime() - new Date(startTime).getTime()) / 86_400_000));
  return Math.round(dailyMin * days * 100) / 100;
}

/** Effective daily budget today including active budget schedules (daily budgets only). */
export function effectiveDailyBudget(budget: MetaBudget | null, schedules: { startTime: string; endTime: string; increaseType: "PERCENT" | "AMOUNT"; value: number }[], now: ISODateTime): number | null {
  if (!budget || budget.type !== "DAILY") return null;
  let amount = budget.amount;
  for (const s of schedules) {
    if (s.startTime <= now && now < s.endTime) amount += s.increaseType === "PERCENT" ? (budget.amount * s.value) / 100 : s.value;
  }
  return Math.round(amount * 100) / 100;
}

// ---------------------------------------------------------------------------------------------
// Advantage+ state
// ---------------------------------------------------------------------------------------------

/** advantage_state per the Marketing API rules: Advantage+ campaign budget + Advantage+ audience on
 * at least one ad set + Advantage+ placements (no placement targeting) on every ad set. */
export function computeAdvantageState(campaign: MetaCampaignEditable, adSets: MetaAdSetEditable[]): MetaAdvantageState {
  const budgetOk = campaign.advantageCampaignBudget && campaign.budget !== null;
  const live = adSets.filter((s) => s.status !== "DELETED" && s.status !== "ARCHIVED");
  const audienceOk = live.some((s) => s.audience.advantageAudience);
  const placementOk = live.length > 0 && live.every((s) => s.placements.mode === "advantage");
  const target = OBJECTIVES[campaign.objective].advantageState;
  const all = budgetOk && audienceOk && placementOk && target !== null;
  return {
    state: all && target ? target : "DISABLED",
    budget: budgetOk ? "ENABLED" : "DISABLED",
    audience: audienceOk ? "ENABLED" : "DISABLED",
    placement: placementOk ? "ENABLED" : "DISABLED",
  };
}

// ---------------------------------------------------------------------------------------------
// Significant edits
// ---------------------------------------------------------------------------------------------

function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const p of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function ruleTriggered(rule: SignificantEditRule, before: unknown, after: unknown): boolean {
  if (rule.kind === "never" || same(before, after)) return false;
  if (rule.kind === "any") return true;
  const b = typeof before === "number" ? before : null;
  const a = typeof after === "number" ? after : null;
  if (b === null || a === null || b === 0) return a !== b;
  return Math.abs(a - b) / Math.abs(b) > rule.threshold;
}

/** Which changed fields count as significant edits (learning phase reset). `changes` is a Partial
 * of the entity's editable fields as stored in a draft or an update payload. */
export function significantEdits(level: MetaLevel, before: object, changes: object): string[] {
  const rules = level === "campaign" ? CAMPAIGN_SIGNIFICANT_EDITS : level === "adset" ? ADSET_SIGNIFICANT_EDITS : AD_SIGNIFICANT_EDITS;
  const after = { ...before, ...changes };
  const out: string[] = [];
  for (const [path, rule] of Object.entries(rules)) {
    const top = path.split(".")[0]!;
    if (!(top in changes)) continue;
    if (ruleTriggered(rule, getPath(before, path), getPath(after, path))) out.push(path);
  }
  return out;
}

/** True when an ad set paused at `pausedAt` and re-enabled at `now` re-enters learning (7+ days). */
export function pauseResetsLearning(pausedAt: ISODateTime | null, now: ISODateTime, tz: string = UTC_ZONE): boolean {
  if (!pausedAt) return false;
  return daysBetween(localDateOf(pausedAt, tz), localDateOf(now, tz)) >= LEARNING_PHASE.pauseResetDays;
}

// ---------------------------------------------------------------------------------------------
// Delivery status (Delivery column)
// ---------------------------------------------------------------------------------------------

export interface DeliveryStatusResult {
  status: MetaDeliveryStatus;
  label: string;
  tone: "green" | "gray" | "yellow" | "red" | "blue";
  /** Secondary line under the status (e.g. "12 of 50 optimization events", "Budget spent"). */
  detail: string | null;
  /** Shown next to the status when the entity has unpublished edits. */
  inDraft: boolean;
  /** API effective_status. */
  effectiveStatus: MetaEffectiveStatus;
}

const result = (status: MetaDeliveryStatus, effectiveStatus: MetaEffectiveStatus, inDraft: boolean, detail: string | null = null): DeliveryStatusResult => {
  const info = DELIVERY_STATUS_INFO[status];
  return { status, label: info.label, tone: info.tone, detail, inDraft, effectiveStatus };
};

function accountBlock(state: SimState, accountId: string, inDraft: boolean): DeliveryStatusResult | null {
  const acct = state.accounts[accountId];
  if (!acct) return null;
  if (acct.status === "disabled" || acct.status === "closed") return result("account_disabled", "PAUSED", inDraft);
  if (acct.status === "unsettled") return result("account_unsettled", "PENDING_BILLING_INFO", inDraft);
  const settings = state.meta.accounts[accountId];
  if (settings && settings.billing.paymentMethods.length === 0) return result("pending_billing_info", "PENDING_BILLING_INFO", inDraft);
  if (acct.spendCap !== null && acct.amountSpent >= acct.spendCap) return result("spending_limit_reached", "PAUSED", inDraft);
  return null;
}

function scheduleState(schedule: { startTime: string; endTime: string | null } | null, now: string): "scheduled" | "running" | "completed" {
  if (!schedule) return "running";
  if (schedule.startTime > now) return "scheduled";
  if (schedule.endTime && schedule.endTime <= now) return "completed";
  return "running";
}

/** Ad-level delivery status, considering parents, review and account. */
export function adDeliveryStatus(state: SimState, ad: MetaAd): DeliveryStatusResult {
  const inDraft = ad.draft !== null;
  if (ad.status === "DELETED") return result("deleted", "DELETED", false);
  if (ad.status === "ARCHIVED") return result("archived", "ARCHIVED", false);
  if (ad.publishedAt === null) return result("draft", "PAUSED", false);
  const adSet = state.meta.adSets[ad.adSetId];
  const campaign = state.meta.campaigns[ad.campaignId];
  if (ad.status === "PAUSED") return result("off", "PAUSED", inDraft);
  if (ad.review.status === "REJECTED") return result("rejected", "DISAPPROVED", inDraft, ad.review.reasons[0]?.title ?? null);
  if (ad.review.status === "PENDING_REVIEW" || ad.review.status === "APPEAL_IN_REVIEW") return result("in_review", "PENDING_REVIEW", inDraft);
  if (ad.issues.some((i) => i.severity === "error")) return result("error", "WITH_ISSUES", inDraft, ad.issues.find((i) => i.severity === "error")!.title);
  const block = accountBlock(state, ad.accountId, inDraft);
  if (block) return block;
  if (campaign && campaign.status !== "ACTIVE") return result("campaign_off", "CAMPAIGN_PAUSED", inDraft);
  if (adSet && adSet.status !== "ACTIVE") return result("ad_set_off", "ADSET_PAUSED", inDraft);
  if (adSet) {
    const sched = scheduleState(adSet.schedule, state.now);
    if (sched === "scheduled") return result("scheduled", "ACTIVE", inDraft);
    if (sched === "completed") return result("completed", "ACTIVE", inDraft);
  }
  if (ad.review.status === "APPROVED_LIMITED" || ad.issues.some((i) => i.severity === "warning")) return result("with_issues", "WITH_ISSUES", inDraft, ad.issues[0]?.title ?? ad.review.reasons[0]?.title ?? null);
  return result("active", "ACTIVE", inDraft);
}

/** Ad set delivery status (learning, learning limited, ads off, ...). */
export function adSetDeliveryStatus(state: SimState, adSet: MetaAdSet): DeliveryStatusResult {
  const inDraft = adSet.draft !== null;
  if (adSet.status === "DELETED") return result("deleted", "DELETED", false);
  if (adSet.status === "ARCHIVED") return result("archived", "ARCHIVED", false);
  if (adSet.publishedAt === null) return result("draft", "PAUSED", false);
  const campaign = state.meta.campaigns[adSet.campaignId];
  if (adSet.status === "PAUSED") return result("off", "PAUSED", inDraft);
  if (adSet.issues.some((i) => i.severity === "error")) return result("error", "WITH_ISSUES", inDraft, adSet.issues.find((i) => i.severity === "error")!.title);
  const block = accountBlock(state, adSet.accountId, inDraft);
  if (block) return block;
  if (campaign && campaign.status !== "ACTIVE") return result("campaign_off", "CAMPAIGN_PAUSED", inDraft);
  const sched = scheduleState(adSet.schedule, state.now);
  if (sched === "scheduled") return result("scheduled", "ACTIVE", inDraft);
  if (sched === "completed") {
    const recent = adSet.schedule.endTime !== null && daysBetween(accountDate(state, adSet.accountId, adSet.schedule.endTime), accountDate(state, adSet.accountId)) <= 2;
    return result(recent ? "recently_completed" : "completed", "ACTIVE", inDraft);
  }
  const ads = adsOf(state, adSet.id).filter((a) => a.publishedAt !== null && a.status !== "ARCHIVED");
  if (ads.length === 0) return result("no_ads", "ACTIVE", inDraft);
  const adStatuses = ads.map((a) => adDeliveryStatus(state, a).status);
  if (adStatuses.every((s) => s === "off")) return result("ads_off", "ACTIVE", inDraft);
  if (adStatuses.every((s) => s === "in_review")) return result("in_review", "ACTIVE", inDraft);
  if (adStatuses.every((s) => s === "rejected" || s === "off")) return result("not_delivering", "ACTIVE", inDraft, "Ads rejected");
  if (!adStatuses.some((s) => s === "active" || s === "with_issues")) return result("not_delivering", "ACTIVE", inDraft);
  if (adSet.learning.phase === "learning") return result("learning", "ACTIVE", inDraft, `${adSet.learning.eventsSinceStart} of ${LEARNING_PHASE.exitEvents} optimization events`);
  if (adSet.learning.phase === "learning_limited") return result("learning_limited", "ACTIVE", inDraft, adSet.learning.limitedReason);
  if (adSet.issues.some((i) => i.severity === "warning")) return result("with_issues", "WITH_ISSUES", inDraft, adSet.issues[0]!.title);
  return result("active", "ACTIVE", inDraft);
}

/** Campaign delivery status (rolls up ad sets). */
export function campaignDeliveryStatus(state: SimState, campaign: MetaCampaign): DeliveryStatusResult {
  const inDraft = campaign.draft !== null;
  if (campaign.status === "DELETED") return result("deleted", "DELETED", false);
  if (campaign.status === "ARCHIVED") return result("archived", "ARCHIVED", false);
  if (campaign.publishedAt === null) return result("draft", "PAUSED", false);
  if (campaign.status === "PAUSED") return result("off", "PAUSED", inDraft);
  if (campaign.issues.some((i) => i.severity === "error")) return result("error", "WITH_ISSUES", inDraft, campaign.issues.find((i) => i.severity === "error")!.title);
  const block = accountBlock(state, campaign.accountId, inDraft);
  if (block) return block;
  const sets = adSetsOf(state, campaign.id).filter((s) => s.publishedAt !== null && s.status !== "ARCHIVED");
  if (sets.length === 0) return result("not_delivering", "ACTIVE", inDraft, "No ad sets");
  const statuses = sets.map((s) => adSetDeliveryStatus(state, s).status);
  const pri: MetaDeliveryStatus[] = ["active", "learning", "learning_limited", "with_issues", "in_review", "scheduled", "recently_completed", "completed", "not_delivering", "no_ads", "ads_off", "off"];
  if (statuses.every((s) => s === "off")) return result("off", "ACTIVE", inDraft, "Ad sets off");
  if (statuses.every((s) => s === "completed" || s === "recently_completed")) return result(statuses.includes("recently_completed") ? "recently_completed" : "completed", "ACTIVE", inDraft);
  for (const p of pri) {
    if (statuses.includes(p)) {
      if (p === "active" || p === "learning" || p === "learning_limited") return result("active", "ACTIVE", inDraft);
      return result(p, "ACTIVE", inDraft);
    }
  }
  return result("not_delivering", "ACTIVE", inDraft);
}

export function computeDeliveryStatus(state: SimState, level: MetaLevel, id: string): DeliveryStatusResult | null {
  if (level === "campaign") {
    const c = state.meta.campaigns[id];
    return c ? campaignDeliveryStatus(state, c) : null;
  }
  if (level === "adset") {
    const s = state.meta.adSets[id];
    return s ? adSetDeliveryStatus(state, s) : null;
  }
  const a = state.meta.ads[id];
  return a ? adDeliveryStatus(state, a) : null;
}

/** Whether an ad can spend this hour (delivery team's gate; parents, review, schedule, account). */
export function adCanDeliver(state: SimState, ad: MetaAd): boolean {
  const s = adDeliveryStatus(state, ad).status;
  return s === "active" || s === "with_issues";
}

// ---------------------------------------------------------------------------------------------
// Reporting keys
// ---------------------------------------------------------------------------------------------

/** Stored windowed conversion metric key, e.g. attrKey("purchases","7d_click") = "purchases@7d_click". */
export const attrKey = (metric: string, window: MetaAttributionWindow) => `${metric}@${window}`;

/** Sum a windowed conversion metric under an attribution setting (click window + engage + view). */
export function attributedValue(metrics: Record<string, number>, metric: string, setting: MetaAttributionSetting, compareWindow?: MetaAttributionWindow): number {
  if (compareWindow) return metrics[attrKey(metric, compareWindow)] ?? 0;
  let v = metrics[attrKey(metric, setting.clickThroughDays === 1 ? "1d_click" : "7d_click")] ?? 0;
  if (setting.engageThroughDays) v += metrics[attrKey(metric, "1d_ev")] ?? 0;
  if (setting.viewThroughDays) v += metrics[attrKey(metric, "1d_view")] ?? 0;
  return v;
}

// ---------------------------------------------------------------------------------------------
// Targeting lookups
// ---------------------------------------------------------------------------------------------

export function findLocation(key: string): MetaLocationOption | undefined {
  return ALL_LOCATIONS.find((l) => l.key === key);
}

export function searchLocations(q: string, limit = 20): MetaLocationOption[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return ALL_LOCATIONS.filter((l) => l.name.toLowerCase().includes(s) || l.key.toLowerCase() === s).slice(0, limit);
}

export function searchDetailedTargeting(q: string, opts: { specialAdCategory?: boolean; limit?: number } = {}): DetailedTargetingOption[] {
  const s = q.trim().toLowerCase();
  return DETAILED_TARGETING_OPTIONS.filter(
    (o) => (!s || o.name.toLowerCase().includes(s) || o.path.some((p) => p.toLowerCase().includes(s))) && (!opts.specialAdCategory || o.allowedInSpecialAdCategories),
  ).slice(0, opts.limit ?? 25);
}

// ---------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------

/** "$1,234.56" (USD only in the sim). */
export function formatMoney(amount: number): string {
  return "$" + amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Rounds audience size like Ads Manager ("1.2M - 1.4M"). */
export function formatAudienceRange(lower: number, upper: number): string {
  const f = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
  if (upper < 1000) return "Below 1,000";
  return `${f(lower)} - ${f(upper)}`.replace(/\.0(?=[KMB])/g, "");
}

/** Strips "act_" for the ?act= URL param and adds it back. */
export const actParam = (accountId: string) => accountId.replace(/^act_/, "");
export const accountFromAct = (act: string) => (act.startsWith("act_") ? act : `act_${act}`);

/** Typed re-export so consumers can import the editable shapes from model. */
export type { MetaCampaignEditable, MetaAdSetEditable, MetaAdEditable };
