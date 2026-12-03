// OWNER: api-compat. Google Ads API mutate services mapped onto engine commands (pure: state in, state out).
//
//   POST customers/{id}/campaignBudgets:mutate   -> google.budget.create / update / remove
//   POST customers/{id}/campaigns:mutate         -> google.campaign.create / update / setStatus / setBidding / setBudget / remove
//   POST customers/{id}/adGroups:mutate          -> google.adGroup.create / update / setStatus / remove
//   POST customers/{id}/adGroupCriteria:mutate   -> google.keyword.add / update / setStatus / remove, google.negativeKeyword.*
//   POST customers/{id}/adGroupAds:mutate        -> google.ad.create / setStatus / remove
//   POST customers/{id}/googleAds:mutate         -> any of the above in one atomic request, with temporary ids (-1, -2, ...)
//
// Request/response shapes follow the REST reference (https://developers.google.com/google-ads/api/rest/reference/rest/v26,
// verified 2026-11): {operations:[{create|update|remove, updateMask}], partialFailure, validateOnly,
// responseContentType} -> {results:[{resourceName, campaign?}], partialFailureError?}. Money is micros and
// must be a multiple of 10,000 (one cent). Without partialFailure the request is atomic: any failing
// operation rejects the whole request and nothing is saved.
//
// Sim mapping notes (see docs/compat.md):
//   - campaignBudgets:mutate creates a shared budget, or with explicitly_shared=false a standalone
//     campaign budget (google.budget.create {shared:false}) that one campaign can then use;
//     googleAds:mutate folds a non-shared budget created with a temporary id into the campaign that
//     uses it (the result resource name is that campaign's own budget).
//   - Geo targeting is the engine default (United States) because campaign_criterion isn't served yet.

import { apply } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { customerIdDigits } from "../../google/model.ts";
import { fromSimError, partialFailureStatus, requestIdFor, rpcStatus, type FieldPathElement, type GoogleAdsError } from "./errors.ts";
import { runGaql } from "./search.ts";
import { rn } from "./resources.ts";

export type MutateService = "campaignBudgets" | "campaigns" | "adGroups" | "adGroupCriteria" | "adGroupAds";
export const MUTATE_SERVICES: readonly MutateService[] = ["campaignBudgets", "campaigns", "adGroups", "adGroupCriteria", "adGroupAds"];

/** googleAds:mutate operation keys -> service. */
const MUTATE_OPERATION_KEYS: Record<string, MutateService> = {
  campaignBudgetOperation: "campaignBudgets",
  campaignOperation: "campaigns",
  adGroupOperation: "adGroups",
  adGroupCriterionOperation: "adGroupCriteria",
  adGroupAdOperation: "adGroupAds",
};
const RESULT_KEYS: Record<MutateService, string> = {
  campaignBudgets: "campaignBudgetResult",
  campaigns: "campaignResult",
  adGroups: "adGroupResult",
  adGroupCriteria: "adGroupCriterionResult",
  adGroupAds: "adGroupAdResult",
};
/** GAQL resource for MUTABLE_RESOURCE responses. */
const GAQL_RESOURCE: Record<MutateService, { from: string; field: string; select: string[] }> = {
  campaignBudgets: { from: "campaign_budget", field: "campaign_budget.resource_name", select: ["campaign_budget.id", "campaign_budget.name", "campaign_budget.amount_micros", "campaign_budget.status", "campaign_budget.explicitly_shared", "campaign_budget.delivery_method", "campaign_budget.period"] },
  campaigns: { from: "campaign", field: "campaign.resource_name", select: ["campaign.id", "campaign.name", "campaign.status", "campaign.advertising_channel_type", "campaign.bidding_strategy_type", "campaign.campaign_budget", "campaign.start_date", "campaign.end_date", "campaign.serving_status"] },
  adGroups: { from: "ad_group", field: "ad_group.resource_name", select: ["ad_group.id", "ad_group.name", "ad_group.status", "ad_group.type", "ad_group.campaign", "ad_group.cpc_bid_micros"] },
  adGroupCriteria: { from: "ad_group_criterion", field: "ad_group_criterion.resource_name", select: ["ad_group_criterion.criterion_id", "ad_group_criterion.status", "ad_group_criterion.negative", "ad_group_criterion.keyword.text", "ad_group_criterion.keyword.match_type", "ad_group_criterion.ad_group"] },
  adGroupAds: { from: "ad_group_ad", field: "ad_group_ad.resource_name", select: ["ad_group_ad.status", "ad_group_ad.ad.id", "ad_group_ad.ad.type", "ad_group_ad.ad.final_urls", "ad_group_ad.ad_group", "ad_group_ad.policy_summary.approval_status"] },
};
const RESOURCE_KEY: Record<MutateService, string> = { campaignBudgets: "campaignBudget", campaigns: "campaign", adGroups: "adGroup", adGroupCriteria: "adGroupCriterion", adGroupAds: "adGroupAd" };

export interface MutateOutcome {
  /** State to save (unchanged on validateOnly or atomic failure). */
  state: SimState;
  httpStatus: number;
  body: unknown;
  /** True when state changed and should be saved. */
  changed: boolean;
}

type Obj = Record<string, unknown>;

/** Actor for the request being executed (set by execute(); requests are synchronous). */
let currentActor: "api" | "mcp" | "cli" = "api";

class OpFailure extends Error {
  readonly httpStatus: number;
  readonly errors: GoogleAdsError[];
  constructor(httpStatus: number, errors: GoogleAdsError[]) {
    super(errors[0]?.message ?? "operation failed");
    this.httpStatus = httpStatus;
    this.errors = errors;
  }
}

const fail = (errorCode: Record<string, string>, message: string, location: FieldPathElement[], status = 400): never => {
  throw new OpFailure(status, [{ errorCode, message, location: { fieldPathElements: location } }]);
};

/** Recursively convert snake_case keys to lowerCamelCase (REST accepts both in practice). */
export function camelKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(camelKeys);
  if (!v || typeof v !== "object") return v;
  const out: Obj = {};
  for (const [k, x] of Object.entries(v as Obj)) out[k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = camelKeys(x);
  return out;
}

const camelPath = (p: string) => p.trim().replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function getPath(o: Obj, path: string): unknown {
  let cur: unknown = o;
  for (const k of path.split(".")) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Obj)[k];
  }
  return cur;
}

interface Ctx {
  cid: string;
  actor: "api" | "mcp" | "cli";
  tempIds: Map<string, string>;
  /** Non-shared budgets created with a temporary id in googleAds:mutate, waiting for their campaign. */
  pendingBudgets: Map<string, { name: string; amount: number | null; totalAmount: number | null; opIndex: number }>;
  /** Final resource names for pending budget ops, filled when the campaign is created. */
  budgetResults: Map<number, string>;
}

function micros(v: unknown, loc: FieldPathElement[]): number {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n) || !Number.isInteger(n)) fail({ fieldError: "INVALID_VALUE" }, "The value must be an integer number of micros.", loc);
  if (n % 10_000 !== 0) fail({ campaignBudgetError: "NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT" }, "Money amounts must be a multiple of the minimum currency unit (10,000 micros = 0.01 USD).", loc);
  return n / 1_000_000;
}

/** "customers/123/campaigns/456" -> "456" (resolving temporary ids). */
function parseRn(ctx: Ctx, value: unknown, kind: string, loc: FieldPathElement[]): string[] {
  if (typeof value !== "string") return fail({ fieldError: "REQUIRED" }, `The required field was not present: ${loc.at(-1)?.fieldName ?? "resource_name"}.`, loc);
  const m = /^customers\/(\d+)\/([A-Za-z]+)\/([-~\d]+)$/.exec(value);
  if (!m || m[2] !== kind) return fail({ requestError: "RESOURCE_NAME_MALFORMED" }, `Resource name '${value}' is malformed; expected customers/{customer_id}/${kind}/{id}.`, loc);
  if (m[1] !== customerIdDigits(ctx.cid)) return fail({ authorizationError: "USER_PERMISSION_DENIED" }, `Resource '${value}' belongs to another customer than customers/${customerIdDigits(ctx.cid)}.`, loc, 403);
  return m[3]!.split("~").map((id) => {
    if (!id.startsWith("-")) return id;
    const real = ctx.tempIds.get(`${kind}/${id}`);
    if (!real) fail({ mutateError: "RESOURCE_NOT_FOUND" }, `Temporary resource name '${value}' was not created earlier in this request.`, loc);
    return real!;
  });
}

function run(state: SimState, type: string, payload: unknown, loc: FieldPathElement[], actor: Ctx["actor"] = currentActor): { state: SimState; data: Obj } {
  const r = apply<Obj>(state, { type, payload, actor });
  if (!r.ok) {
    const m = fromSimError(r.error!, loc);
    throw new OpFailure(m.httpStatus, [m.error]);
  }
  return { state: r.state, data: (r.data ?? {}) as Obj };
}

const statusOf = (v: unknown, loc: FieldPathElement[], allowRemoved = false): "ENABLED" | "PAUSED" | undefined => {
  if (v === undefined) return undefined;
  if (v === "ENABLED" || v === "PAUSED") return v;
  if (v === "REMOVED" && !allowRemoved) fail({ fieldError: "INVALID_VALUE" }, "Status can't be set to REMOVED in an update. Use a remove operation instead.", loc);
  return fail({ fieldError: "INVALID_VALUE" }, `Invalid status '${String(v)}'.`, loc);
};

const dateOfApi = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.slice(0, 10);
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s;
};

function biddingFrom(state: SimState, ctx: Ctx, c: Obj, loc: FieldPathElement[]): Obj | null {
  const num = (v: unknown, l: string) => micros(v, [...loc, { fieldName: l }]);
  if (c.biddingStrategy !== undefined) {
    const [id] = parseRn(ctx, c.biddingStrategy, "biddingStrategies", [...loc, { fieldName: "bidding_strategy" }]);
    const p = state.google.biddingStrategies[id!];
    if (!p) fail({ mutateError: "RESOURCE_NOT_FOUND" }, `Bidding strategy ${id} was not found.`, [...loc, { fieldName: "bidding_strategy" }]);
    return { type: p!.settings.type, portfolioId: id };
  }
  if (c.manualCpc !== undefined) {
    if ((c.manualCpc as Obj)?.enhancedCpcEnabled === true) return { type: "ENHANCED_CPC" };
    return { type: "MANUAL_CPC" };
  }
  if (c.maximizeConversions !== undefined) {
    const t = (c.maximizeConversions as Obj).targetCpaMicros;
    return { type: "MAXIMIZE_CONVERSIONS", targetCpa: t !== undefined && Number(t) > 0 ? num(t, "target_cpa_micros") : null };
  }
  if (c.maximizeConversionValue !== undefined) {
    const t = (c.maximizeConversionValue as Obj).targetRoas;
    return { type: "MAXIMIZE_CONVERSION_VALUE", targetRoas: t !== undefined && Number(t) > 0 ? Number(t) : null };
  }
  if (c.targetCpa !== undefined) return { type: "TARGET_CPA", targetCpa: num((c.targetCpa as Obj).targetCpaMicros, "target_cpa_micros") };
  if (c.targetRoas !== undefined) return { type: "TARGET_ROAS", targetRoas: Number((c.targetRoas as Obj).targetRoas) };
  if (c.targetSpend !== undefined) {
    const ceil = (c.targetSpend as Obj).cpcBidCeilingMicros;
    return { type: "MAXIMIZE_CLICKS", maxCpcBidLimit: ceil !== undefined ? num(ceil, "cpc_bid_ceiling_micros") : null };
  }
  if (c.targetImpressionShare !== undefined) {
    const t = c.targetImpressionShare as Obj;
    return {
      type: "TARGET_IMPRESSION_SHARE",
      targetImpressionShare: {
        location: t.location ?? "ANYWHERE_ON_PAGE",
        fraction: Number(t.locationFractionMicros ?? 0) / 1_000_000,
        maxCpcBidLimit: t.cpcBidCeilingMicros !== undefined ? num(t.cpcBidCeilingMicros, "cpc_bid_ceiling_micros") : null,
      },
    };
  }
  if (c.manualCpm !== undefined) return { type: "MANUAL_CPM" };
  if (c.targetCpm !== undefined) return { type: "TARGET_CPM" };
  if (c.manualCpv !== undefined) return { type: "MANUAL_CPV" };
  return null;
}

const BIDDING_KEYS = ["biddingStrategy", "manualCpc", "maximizeConversions", "maximizeConversionValue", "targetCpa", "targetRoas", "targetSpend", "targetImpressionShare", "manualCpm", "targetCpm", "manualCpv"];

function networkSettings(ns: Obj | undefined): Obj | undefined {
  if (!ns) return undefined;
  const out: Obj = {};
  if (ns.targetGoogleSearch !== undefined) out.targetGoogleSearch = Boolean(ns.targetGoogleSearch);
  if (ns.targetSearchNetwork !== undefined) out.targetSearchNetwork = Boolean(ns.targetSearchNetwork);
  if (ns.targetContentNetwork !== undefined) out.targetContentNetwork = Boolean(ns.targetContentNetwork);
  if (ns.targetYoutube !== undefined) out.targetYouTube = Boolean(ns.targetYoutube);
  return Object.keys(out).length ? out : undefined;
}

interface OpResult {
  state: SimState;
  resourceName: string;
}

// ---------------------------------------------------------------------------------------------
// Per-service operation handlers
// ---------------------------------------------------------------------------------------------

function budgetOp(state: SimState, ctx: Ctx, op: Obj, loc: FieldPathElement[], index: number, allowFold: boolean): OpResult | null {
  if (op.create) {
    const b = op.create as Obj;
    const l = [...loc, { fieldName: "create" }];
    const name = typeof b.name === "string" ? b.name : "";
    const amount = b.amountMicros !== undefined ? micros(b.amountMicros, [...l, { fieldName: "amount_micros" }]) : null;
    const total = b.totalAmountMicros !== undefined ? micros(b.totalAmountMicros, [...l, { fieldName: "total_amount_micros" }]) : null;
    if (amount === null && total === null) fail({ fieldError: "REQUIRED" }, "The required field was not present: amount_micros.", [...l, { fieldName: "amount_micros" }]);
    const shared = b.explicitlyShared === undefined ? true : Boolean(b.explicitlyShared);
    const temp = typeof b.resourceName === "string" ? /\/(-\d+)$/.exec(b.resourceName)?.[1] : undefined;
    if (!shared && allowFold && temp) {
      ctx.pendingBudgets.set(`campaignBudgets/${temp}`, { name, amount, totalAmount: total, opIndex: index });
      return null; // resolved when the campaign that uses it is created
    }
    // A shared budget with total_amount_micros is rejected by google.budget.create (shared budgets are daily only).
    if (!name) fail({ fieldError: "REQUIRED" }, "The required field was not present: name.", [...l, { fieldName: "name" }]);
    const r = run(state, "google.budget.create", { customerId: ctx.cid, name, ...(total !== null ? { totalAmount: total } : { amount: amount! }), shared }, l);
    const id = String(r.data.id);
    if (temp) ctx.tempIds.set(`campaignBudgets/${temp}`, id);
    return { state: r.state, resourceName: rn(ctx.cid, "campaignBudgets", id) };
  }
  if (op.update) {
    const b = op.update as Obj;
    const l = [...loc, { fieldName: "update" }];
    const [id] = parseRn(ctx, b.resourceName, "campaignBudgets", [...l, { fieldName: "resource_name" }]);
    const mask = maskOf(op, loc);
    const payload: Obj = { budgetId: id };
    for (const p of mask) {
      if (p === "amountMicros") payload.amount = micros(b.amountMicros, [...l, { fieldName: "amount_micros" }]);
      else if (p === "totalAmountMicros") payload.totalAmount = micros(b.totalAmountMicros, [...l, { fieldName: "total_amount_micros" }]);
      else if (p === "name") payload.name = b.name;
      else if (p === "deliveryMethod" || p === "resourceName") continue;
      else immutable(p, l);
    }
    const r = run(state, "google.budget.update", payload, l);
    return { state: r.state, resourceName: rn(ctx.cid, "campaignBudgets", id!) };
  }
  if (op.remove !== undefined) {
    const l = [...loc, { fieldName: "remove" }];
    const [id] = parseRn(ctx, op.remove, "campaignBudgets", l);
    const r = run(state, "google.budget.remove", { budgetId: id }, l);
    return { state: r.state, resourceName: rn(ctx.cid, "campaignBudgets", id!) };
  }
  return noOperation(loc);
}

function immutable(path: string, loc: FieldPathElement[]): never {
  return fail({ fieldError: "IMMUTABLE_FIELD" }, `The field '${path.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())}' can't be modified, or Paperbid (simulated) doesn't support changing it through the API yet.`, [...loc, { fieldName: path }]);
}

function noOperation(loc: FieldPathElement[]): never {
  return fail({ mutateError: "OPERATION_DOES_NOT_SUPPORT_RESOURCE_TYPE" }, "The operation must set exactly one of create, update or remove.", loc) as never;
}

function maskOf(op: Obj, loc: FieldPathElement[]): string[] {
  const m = op.updateMask;
  const paths = typeof m === "string" ? m.split(",") : m && typeof m === "object" && Array.isArray((m as Obj).paths) ? ((m as Obj).paths as string[]) : [];
  const out = paths.map(camelPath).filter(Boolean);
  if (!out.length) fail({ fieldMaskError: "FIELD_MASK_MISSING" }, "The field mask (update_mask) is missing or empty. List the fields you want to change.", [...loc, { fieldName: "update_mask" }]);
  return out;
}

const CHANNEL_TO_ENGINE: Record<string, string> = { SEARCH: "SEARCH", DISPLAY: "DISPLAY", SHOPPING: "SHOPPING", VIDEO: "VIDEO", PERFORMANCE_MAX: "PERFORMANCE_MAX", DEMAND_GEN: "DEMAND_GEN", MULTI_CHANNEL: "APP" };

function campaignOp(state: SimState, ctx: Ctx, op: Obj, loc: FieldPathElement[]): OpResult {
  if (op.create) {
    const c = op.create as Obj;
    const l = [...loc, { fieldName: "create" }];
    const type = CHANNEL_TO_ENGINE[String(c.advertisingChannelType ?? "")];
    if (!c.advertisingChannelType) fail({ fieldError: "REQUIRED" }, "The required field was not present: advertising_channel_type.", [...l, { fieldName: "advertising_channel_type" }]);
    if (!type) fail({ operationAccessDeniedError: "CREATE_OPERATION_NOT_PERMITTED" }, `Paperbid (simulated) can't create ${String(c.advertisingChannelType)} campaigns. Supported: ${Object.keys(CHANNEL_TO_ENGINE).join(", ")}.`, [...l, { fieldName: "advertising_channel_type" }]);
    if (!c.campaignBudget) fail({ fieldError: "REQUIRED" }, "The required field was not present: campaign_budget.", [...l, { fieldName: "campaign_budget" }]);
    const bidding = biddingFrom(state, ctx, c, l);
    if (!bidding) fail({ fieldError: "REQUIRED" }, "The required field was not present: a bidding strategy (for example manual_cpc, maximize_conversions, target_spend).", [...l, { fieldName: "bidding_strategy_type" }]);
    const budgetRn = String(c.campaignBudget);
    const tempBudget = /\/campaignBudgets\/(-\d+)$/.exec(budgetRn)?.[1];
    const pending = tempBudget ? ctx.pendingBudgets.get(`campaignBudgets/${tempBudget}`) : undefined;
    let budget: Obj;
    if (pending) budget = pending.totalAmount !== null ? { totalAmount: pending.totalAmount } : { amount: pending.amount };
    else {
      const [budgetId] = parseRn(ctx, budgetRn, "campaignBudgets", [...l, { fieldName: "campaign_budget" }]);
      const b = state.google.budgets[budgetId!];
      if (!b || b.customerId !== ctx.cid) fail({ mutateError: "RESOURCE_NOT_FOUND" }, `Campaign budget ${budgetId} was not found.`, [...l, { fieldName: "campaign_budget" }]);
      const inUse = Object.values(state.google.campaigns).some((x) => x.budgetId === budgetId && x.status !== "REMOVED");
      // A standalone (non-shared) budget is attached as is. An unused shared budget becomes the
      // campaign's own budget when the campaign type can't use shared budgets.
      budget = !b!.explicitlyShared ? { budgetId } : !inUse && !["SEARCH", "SHOPPING", "DISPLAY"].includes(type!) ? { amount: b!.amount ?? 0 } : { budgetId };
    }
    const status = c.status === undefined ? "ENABLED" : statusOf(c.status, [...l, { fieldName: "status" }]);
    const payload: Obj = { customerId: ctx.cid, type, name: c.name, status, budget, bidding, objective: "NONE" };
    if (c.advertisingChannelSubType && type === "APP") payload.subtype = ({ APP_CAMPAIGN: "APP_INSTALLS", APP_CAMPAIGN_FOR_ENGAGEMENT: "APP_ENGAGEMENT", APP_CAMPAIGN_FOR_PRE_REGISTRATION: "APP_PRE_REGISTRATION" } as Obj)[String(c.advertisingChannelSubType)];
    if (c.startDate) payload.startDate = dateOfApi(c.startDate);
    if (c.endDate) payload.endDate = dateOfApi(c.endDate);
    const ns = networkSettings(c.networkSettings as Obj | undefined);
    if (ns) payload.networkSettings = ns;
    if (c.trackingUrlTemplate !== undefined) payload.trackingTemplate = c.trackingUrlTemplate;
    if (c.finalUrlSuffix !== undefined) payload.finalUrlSuffix = c.finalUrlSuffix;
    if (c.geoTargetTypeSetting) payload.geoTargetTypeSetting = { positiveGeoTargetType: (c.geoTargetTypeSetting as Obj).positiveGeoTargetType ?? "PRESENCE_OR_INTEREST", negativeGeoTargetType: "PRESENCE" };
    const r = run(state, "google.campaign.create", payload, l);
    const id = String(r.data.id);
    const temp = typeof c.resourceName === "string" ? /\/(-\d+)$/.exec(c.resourceName)?.[1] : undefined;
    if (temp) ctx.tempIds.set(`campaigns/${temp}`, id);
    if (pending && tempBudget) {
      const realBudget = String(r.data.budgetId);
      ctx.tempIds.set(`campaignBudgets/${tempBudget}`, realBudget);
      ctx.budgetResults.set(pending.opIndex, rn(ctx.cid, "campaignBudgets", realBudget));
      ctx.pendingBudgets.delete(`campaignBudgets/${tempBudget}`);
    }
    return { state: r.state, resourceName: rn(ctx.cid, "campaigns", id) };
  }
  if (op.update) {
    const c = op.update as Obj;
    const l = [...loc, { fieldName: "update" }];
    const [id] = parseRn(ctx, c.resourceName, "campaigns", [...l, { fieldName: "resource_name" }]);
    const mask = maskOf(op, loc);
    let s = state;
    const settings: Obj = {};
    let biddingTouched = false;
    for (const p of mask) {
      const top = p.split(".")[0]!;
      if (p === "resourceName") continue;
      if (p === "status") {
        const st = statusOf(c.status, [...l, { fieldName: "status" }]);
        s = run(s, "google.campaign.setStatus", { ids: [id], status: st }, l).state;
      } else if (p === "name") settings.name = c.name;
      else if (p === "startDate") settings.startDate = dateOfApi(c.startDate);
      else if (p === "endDate") settings.endDate = dateOfApi(c.endDate) ?? null;
      else if (p === "trackingUrlTemplate") settings.trackingTemplate = c.trackingUrlTemplate ?? null;
      else if (p === "finalUrlSuffix") settings.finalUrlSuffix = c.finalUrlSuffix ?? null;
      else if (top === "networkSettings") settings.networkSettings = { ...(settings.networkSettings as Obj | undefined), ...networkSettings({ [p.split(".")[1] ?? ""]: getPath(c, p) }) };
      else if (top === "geoTargetTypeSetting") settings.geoTargetTypeSetting = { positiveGeoTargetType: getPath(c, "geoTargetTypeSetting.positiveGeoTargetType") ?? "PRESENCE_OR_INTEREST", negativeGeoTargetType: "PRESENCE" };
      else if (BIDDING_KEYS.includes(top)) biddingTouched = true;
      else if (p === "campaignBudget") {
        const [budgetId] = parseRn(ctx, c.campaignBudget, "campaignBudgets", [...l, { fieldName: "campaign_budget" }]);
        s = run(s, "google.campaign.setBudget", { campaignId: id, budgetId }, l).state;
      } else immutable(p, l);
    }
    if (Object.keys(settings).length) s = run(s, "google.campaign.update", { campaignId: id, ...settings }, l).state;
    if (biddingTouched) {
      const bidding = biddingFrom(s, ctx, c, l);
      if (bidding) s = run(s, "google.campaign.setBidding", { campaignId: id, bidding }, l).state;
    }
    return { state: s, resourceName: rn(ctx.cid, "campaigns", id!) };
  }
  if (op.remove !== undefined) {
    const l = [...loc, { fieldName: "remove" }];
    const [id] = parseRn(ctx, op.remove, "campaigns", l);
    return { state: run(state, "google.campaign.remove", { ids: [id] }, l).state, resourceName: rn(ctx.cid, "campaigns", id!) };
  }
  return noOperation(loc);
}

function adGroupOp(state: SimState, ctx: Ctx, op: Obj, loc: FieldPathElement[]): OpResult {
  const money = (v: unknown, l: FieldPathElement[]) => (v === undefined ? undefined : v === null ? null : micros(v, l));
  if (op.create) {
    const g = op.create as Obj;
    const l = [...loc, { fieldName: "create" }];
    const [campaignId] = parseRn(ctx, g.campaign, "campaigns", [...l, { fieldName: "campaign" }]);
    const payload: Obj = { campaignId, name: g.name };
    if (g.status !== undefined) payload.status = statusOf(g.status, [...l, { fieldName: "status" }]);
    if (g.type !== undefined) payload.type = g.type;
    if (g.cpcBidMicros !== undefined) payload.cpcBid = money(g.cpcBidMicros, [...l, { fieldName: "cpc_bid_micros" }]);
    if (g.cpmBidMicros !== undefined) payload.cpmBid = money(g.cpmBidMicros, [...l, { fieldName: "cpm_bid_micros" }]);
    if (g.targetCpaMicros !== undefined) payload.targetCpa = money(g.targetCpaMicros, [...l, { fieldName: "target_cpa_micros" }]);
    if (g.targetRoas !== undefined) payload.targetRoas = Number(g.targetRoas);
    if (g.adRotationMode !== undefined) payload.adRotation = g.adRotationMode === "ROTATE_FOREVER" ? "ROTATE_FOREVER" : "OPTIMIZE";
    if (g.trackingUrlTemplate !== undefined) payload.trackingTemplate = g.trackingUrlTemplate;
    const r = run(state, "google.adGroup.create", payload, l);
    const id = String(r.data.id);
    const temp = typeof g.resourceName === "string" ? /\/(-\d+)$/.exec(g.resourceName)?.[1] : undefined;
    if (temp) ctx.tempIds.set(`adGroups/${temp}`, id);
    return { state: r.state, resourceName: rn(ctx.cid, "adGroups", id) };
  }
  if (op.update) {
    const g = op.update as Obj;
    const l = [...loc, { fieldName: "update" }];
    const [id] = parseRn(ctx, g.resourceName, "adGroups", [...l, { fieldName: "resource_name" }]);
    const mask = maskOf(op, loc);
    let s = state;
    const changes: Obj = {};
    for (const p of mask) {
      if (p === "resourceName") continue;
      if (p === "status") s = run(s, "google.adGroup.setStatus", { ids: [id], status: statusOf(g.status, [...l, { fieldName: "status" }]) }, l).state;
      else if (p === "name") changes.name = g.name;
      else if (p === "cpcBidMicros") changes.cpcBid = money(g.cpcBidMicros, [...l, { fieldName: "cpc_bid_micros" }]);
      else if (p === "cpmBidMicros") changes.cpmBid = money(g.cpmBidMicros, [...l, { fieldName: "cpm_bid_micros" }]);
      else if (p === "targetCpaMicros") changes.targetCpa = money(g.targetCpaMicros, [...l, { fieldName: "target_cpa_micros" }]);
      else if (p === "targetRoas") changes.targetRoas = g.targetRoas === null ? null : Number(g.targetRoas);
      else if (p === "adRotationMode") changes.adRotation = g.adRotationMode === "ROTATE_FOREVER" ? "ROTATE_FOREVER" : "OPTIMIZE";
      else if (p === "trackingUrlTemplate") changes.trackingTemplate = g.trackingUrlTemplate ?? null;
      else if (p === "finalUrlSuffix") changes.finalUrlSuffix = g.finalUrlSuffix ?? null;
      else immutable(p, l);
    }
    if (Object.keys(changes).length) s = run(s, "google.adGroup.update", { adGroupId: id, ...changes }, l).state;
    return { state: s, resourceName: rn(ctx.cid, "adGroups", id!) };
  }
  if (op.remove !== undefined) {
    const l = [...loc, { fieldName: "remove" }];
    const [id] = parseRn(ctx, op.remove, "adGroups", l);
    return { state: run(state, "google.adGroup.remove", { ids: [id] }, l).state, resourceName: rn(ctx.cid, "adGroups", id!) };
  }
  return noOperation(loc);
}

function criterionOp(state: SimState, ctx: Ctx, op: Obj, loc: FieldPathElement[]): OpResult {
  if (op.create) {
    const k = op.create as Obj;
    const l = [...loc, { fieldName: "create" }];
    const [adGroupId] = parseRn(ctx, k.adGroup, "adGroups", [...l, { fieldName: "ad_group" }]);
    const kw = k.keyword as Obj | undefined;
    if (!kw) fail({ criterionError: "CRITERION_TYPE_NOT_ALLOWED" }, "Paperbid (simulated) supports keyword criteria in adGroupCriteria:mutate. Use the Paperbid REST API (/api/v1) for audiences, demographics and placements.", l);
    if (typeof kw!.text !== "string" || !kw!.text) fail({ fieldError: "REQUIRED" }, "The required field was not present: keyword.text.", [...l, { fieldName: "keyword" }, { fieldName: "text" }]);
    const matchType = kw!.matchType ?? "BROAD";
    if (!["EXACT", "PHRASE", "BROAD"].includes(String(matchType))) fail({ fieldError: "INVALID_VALUE" }, `Invalid keyword match type '${String(matchType)}'.`, [...l, { fieldName: "keyword" }, { fieldName: "match_type" }]);
    if (k.negative === true) {
      const r = run(state, "google.negativeKeyword.add", { level: "AD_GROUP", ownerId: adGroupId, keywords: [{ text: kw!.text, matchType }] }, l);
      const id = String((r.data.ids as string[] | undefined)?.[0] ?? "");
      return { state: r.state, resourceName: rn(ctx.cid, "adGroupCriteria", adGroupId!, id) };
    }
    const item: Obj = { text: kw!.text, matchType };
    if (k.cpcBidMicros !== undefined) item.cpcBid = micros(k.cpcBidMicros, [...l, { fieldName: "cpc_bid_micros" }]);
    if (Array.isArray(k.finalUrls) && k.finalUrls.length) item.finalUrls = k.finalUrls;
    if (k.status !== undefined) item.status = statusOf(k.status, [...l, { fieldName: "status" }]);
    const r = run(state, "google.keyword.add", { adGroupId, keywords: [item], partialFailure: false }, l);
    const id = String((r.data.ids as string[] | undefined)?.[0] ?? "");
    return { state: r.state, resourceName: rn(ctx.cid, "adGroupCriteria", adGroupId!, id) };
  }
  if (op.update) {
    const k = op.update as Obj;
    const l = [...loc, { fieldName: "update" }];
    const [adGroupId, critId] = parseRn(ctx, k.resourceName, "adGroupCriteria", [...l, { fieldName: "resource_name" }]);
    const mask = maskOf(op, loc);
    let s = state;
    const changes: Obj = {};
    for (const p of mask) {
      if (p === "resourceName") continue;
      if (p === "status") s = run(s, "google.keyword.setStatus", { ids: [critId], status: statusOf(k.status, [...l, { fieldName: "status" }]) }, l).state;
      else if (p === "cpcBidMicros") changes.cpcBid = k.cpcBidMicros === null ? null : micros(k.cpcBidMicros, [...l, { fieldName: "cpc_bid_micros" }]);
      else if (p === "finalUrls") changes.finalUrls = k.finalUrls ?? [];
      else if (p === "trackingUrlTemplate") changes.trackingTemplate = k.trackingUrlTemplate ?? null;
      else immutable(p, l);
    }
    if (Object.keys(changes).length) s = run(s, "google.keyword.update", { criterionId: critId, ...changes }, l).state;
    return { state: s, resourceName: rn(ctx.cid, "adGroupCriteria", adGroupId!, critId!) };
  }
  if (op.remove !== undefined) {
    const l = [...loc, { fieldName: "remove" }];
    const [adGroupId, critId] = parseRn(ctx, op.remove, "adGroupCriteria", l);
    const crit = state.google.adGroupCriteria[critId!];
    const type = crit?.negative ? "google.negativeKeyword.remove" : "google.keyword.remove";
    return { state: run(state, type, { ids: [critId] }, l).state, resourceName: rn(ctx.cid, "adGroupCriteria", adGroupId!, critId!) };
  }
  return noOperation(loc);
}

function adOp(state: SimState, ctx: Ctx, op: Obj, loc: FieldPathElement[]): OpResult {
  if (op.create) {
    const a = op.create as Obj;
    const l = [...loc, { fieldName: "create" }];
    const [adGroupId] = parseRn(ctx, a.adGroup, "adGroups", [...l, { fieldName: "ad_group" }]);
    const ad = (a.ad ?? {}) as Obj;
    const rsa = ad.responsiveSearchAd as Obj | undefined;
    if (!rsa) fail({ adError: "AD_TYPE_NOT_SUPPORTED" }, "Paperbid (simulated) supports responsive_search_ad in adGroupAds:mutate. Use the Paperbid REST API (/api/v1, google.ad.create) for other ad types.", [...l, { fieldName: "ad" }]);
    const text = (list: unknown) => (Array.isArray(list) ? list.map((h) => ({ text: String((h as Obj).text ?? ""), ...((h as Obj).pinnedField ? { pinnedField: (h as Obj).pinnedField } : {}) })) : []);
    const payload: Obj = {
      adGroupId,
      ad: {
        type: "RESPONSIVE_SEARCH_AD",
        finalUrls: ad.finalUrls ?? [],
        headlines: text(rsa!.headlines),
        descriptions: text(rsa!.descriptions),
        path1: rsa!.path1 ?? null,
        path2: rsa!.path2 ?? null,
        ...(ad.finalMobileUrls ? { finalMobileUrls: ad.finalMobileUrls } : {}),
        ...(ad.trackingUrlTemplate !== undefined ? { trackingTemplate: ad.trackingUrlTemplate } : {}),
      },
    };
    if (a.status !== undefined) payload.status = statusOf(a.status, [...l, { fieldName: "status" }]);
    const r = run(state, "google.ad.create", payload, l);
    return { state: r.state, resourceName: rn(ctx.cid, "adGroupAds", adGroupId!, String(r.data.id)) };
  }
  if (op.update) {
    const a = op.update as Obj;
    const l = [...loc, { fieldName: "update" }];
    const [adGroupId, adId] = parseRn(ctx, a.resourceName, "adGroupAds", [...l, { fieldName: "resource_name" }]);
    let s = state;
    for (const p of maskOf(op, loc)) {
      if (p === "resourceName") continue;
      if (p === "status") s = run(s, "google.ad.setStatus", { ids: [adId], status: statusOf(a.status, [...l, { fieldName: "status" }]) }, l).state;
      else immutable(p, l);
    }
    return { state: s, resourceName: rn(ctx.cid, "adGroupAds", adGroupId!, adId!) };
  }
  if (op.remove !== undefined) {
    const l = [...loc, { fieldName: "remove" }];
    const [adGroupId, adId] = parseRn(ctx, op.remove, "adGroupAds", l);
    return { state: run(state, "google.ad.remove", { ids: [adId] }, l).state, resourceName: rn(ctx.cid, "adGroupAds", adGroupId!, adId!) };
  }
  return noOperation(loc);
}

function runOp(state: SimState, ctx: Ctx, service: MutateService, op: Obj, loc: FieldPathElement[], index: number, allowFold: boolean): OpResult | null {
  switch (service) {
    case "campaignBudgets":
      return budgetOp(state, ctx, op, loc, index, allowFold);
    case "campaigns":
      return campaignOp(state, ctx, op, loc);
    case "adGroups":
      return adGroupOp(state, ctx, op, loc);
    case "adGroupCriteria":
      return criterionOp(state, ctx, op, loc);
    case "adGroupAds":
      return adOp(state, ctx, op, loc);
  }
}

// ---------------------------------------------------------------------------------------------
// Request handling
// ---------------------------------------------------------------------------------------------

interface Planned {
  service: MutateService;
  op: Obj;
  loc: FieldPathElement[];
}

export interface MutateOptions {
  actor?: "api" | "mcp" | "cli";
}

function execute(state: SimState, customerId: string, planned: Planned[], body: Obj, mode: "service" | "googleAds", opts: MutateOptions = {}): MutateOutcome {
  const prevActor = currentActor;
  currentActor = opts.actor ?? "api";
  try {
    return executeInner(state, customerId, planned, body, mode);
  } finally {
    currentActor = prevActor;
  }
}

function executeInner(state: SimState, customerId: string, planned: Planned[], body: Obj, mode: "service" | "googleAds"): MutateOutcome {
  const requestId = requestIdFor(state.seed, state.log.length, JSON.stringify(body).length);
  const partial = body.partialFailure === true;
  const validateOnly = body.validateOnly === true;
  const contentType = body.responseContentType === "MUTABLE_RESOURCE" ? "MUTABLE_RESOURCE" : "RESOURCE_NAME_ONLY";
  if (!planned.length) {
    const status = rpcStatus(400, [{ errorCode: { requestError: "EMPTY_REQUEST" }, message: "The request contains no operations." }], requestId);
    return { state, httpStatus: 400, body: { error: status }, changed: false };
  }
  if (planned.length > 10_000) {
    const status = rpcStatus(400, [{ errorCode: { databaseError: "REQUEST_TOO_LARGE" }, message: "Too many operations in one request (max 10,000)." }], requestId);
    return { state, httpStatus: 400, body: { error: status }, changed: false };
  }
  const ctx: Ctx = { cid: customerId, actor: currentActor, tempIds: new Map(), pendingBudgets: new Map(), budgetResults: new Map() };
  let cur = state;
  const results: Array<{ service: MutateService; resourceName: string | null } | null> = [];
  const errors: GoogleAdsError[] = [];
  let failStatus = 400;
  for (let i = 0; i < planned.length; i++) {
    const p = planned[i]!;
    try {
      const r = runOp(cur, ctx, p.service, p.op, p.loc, i, mode === "googleAds");
      if (r) {
        cur = r.state;
        results.push({ service: p.service, resourceName: r.resourceName });
      } else results.push({ service: p.service, resourceName: null });
    } catch (e) {
      if (!(e instanceof OpFailure)) throw e;
      errors.push(...e.errors);
      failStatus = e.httpStatus;
      results.push(null);
      if (!partial) break;
    }
  }
  if (!errors.length || partial) for (const [key, pending] of ctx.pendingBudgets) {
    const loc = planned[pending.opIndex]!.loc;
    errors.push({ errorCode: { operationAccessDeniedError: "CREATE_OPERATION_NOT_PERMITTED" }, message: `Paperbid (simulated): the non-shared budget ${key} wasn't used by any campaign in this request. Create it with explicitly_shared=true, or add the campaign that uses it.`, location: { fieldPathElements: [...loc, { fieldName: "create" }] } });
    results[pending.opIndex] = null;
  }
  for (const [i, name] of ctx.budgetResults) results[i] = { service: "campaignBudgets", resourceName: name };

  if (errors.length && !partial) {
    return { state, httpStatus: failStatus, body: { error: rpcStatus(failStatus, errors, requestId) }, changed: false };
  }
  const resourceOf = (service: MutateService, name: string): Obj | undefined => {
    if (contentType !== "MUTABLE_RESOURCE") return undefined;
    const spec = GAQL_RESOURCE[service];
    try {
      const res = runGaql(cur, customerId, `SELECT ${spec.select.join(", ")} FROM ${spec.from} WHERE ${spec.field} = '${name}'`);
      const row = res.results[0] as Obj | undefined;
      return row?.[RESOURCE_KEY[service]] as Obj | undefined;
    } catch {
      return undefined;
    }
  };
  const out: Obj[] = results.map((r) => {
    if (!r || !r.resourceName) return {};
    const inner: Obj = { resourceName: r.resourceName };
    const res = resourceOf(r.service, r.resourceName);
    if (res) inner[RESOURCE_KEY[r.service]] = res;
    return mode === "googleAds" ? { [RESULT_KEYS[r.service]]: inner } : inner;
  });
  const respBody: Obj = mode === "googleAds" ? { mutateOperationResponses: validateOnly ? [] : out } : { results: validateOnly ? [] : out };
  if (errors.length) respBody.partialFailureError = partialFailureStatus(errors, requestId);
  if (validateOnly) return { state, httpStatus: 200, body: respBody, changed: false };
  return { state: cur, httpStatus: 200, body: respBody, changed: cur !== state };
}

/** POST customers/{id}/{service}:mutate */
export function googleServiceMutate(state: SimState, customerId: string, service: MutateService, rawBody: unknown, opts: MutateOptions = {}): MutateOutcome {
  const body = (camelKeys(rawBody) ?? {}) as Obj;
  const ops = Array.isArray(body.operations) ? (body.operations as Obj[]) : [];
  const planned = ops.map((op, i) => ({ service, op: (op ?? {}) as Obj, loc: [{ fieldName: "operations", index: i }] }));
  return execute(state, customerId, planned, body, "service", opts);
}

/** POST customers/{id}/googleAds:mutate */
export function googleAdsMutate(state: SimState, customerId: string, rawBody: unknown, opts: MutateOptions = {}): MutateOutcome {
  const body = (camelKeys(rawBody) ?? {}) as Obj;
  const ops = Array.isArray(body.mutateOperations) ? (body.mutateOperations as Obj[]) : [];
  const planned: Planned[] = [];
  const unsupported: GoogleAdsError[] = [];
  ops.forEach((mo, i) => {
    const key = Object.keys(mo ?? {}).find((k) => k.endsWith("Operation"));
    const service = key ? MUTATE_OPERATION_KEYS[key] : undefined;
    if (!service) {
      unsupported.push({ errorCode: { mutateError: "OPERATION_DOES_NOT_SUPPORT_RESOURCE_TYPE" }, message: `Paperbid (simulated) googleAds:mutate supports ${Object.keys(MUTATE_OPERATION_KEYS).join(", ")}${key ? `, not ${key}` : ""}.`, location: { fieldPathElements: [{ fieldName: "mutate_operations", index: i }] } });
      return;
    }
    planned.push({ service, op: (mo[key!] ?? {}) as Obj, loc: [{ fieldName: "mutate_operations", index: i }, { fieldName: key!.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase()) }] });
  });
  if (unsupported.length) {
    const requestId = requestIdFor(state.seed, state.log.length, "unsupported");
    return { state, httpStatus: 400, body: { error: rpcStatus(400, unsupported, requestId) }, changed: false };
  }
  return execute(state, customerId, planned, body, "googleAds", opts);
}
