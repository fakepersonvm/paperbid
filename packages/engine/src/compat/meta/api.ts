// OWNER: api-compat. Marketing API (Graph) request router over SimState (pure; the web route
// apps/web/src/app/api/compat/meta/[version]/[...path] parses HTTP and saves the returned state).
//
// Reads:  GET /me, /me/adaccounts, /me/businesses, /act_{id}, /act_{id}/{campaigns|adsets|ads|adcreatives|
//         insights|adimages|advideos|customaudiences|promote_pages|adspixels|minimum_budgets}, /{object-id},
//         /{object-id}/{adsets|ads|adcreatives|insights}, /{report_run_id}[/insights]
// Writes: POST /act_{id}/{campaigns|adsets|ads|adimages}, POST /{object-id} (update), POST /{id}/copies,
//         DELETE /{object-id}, POST /act_{id}/insights (async report run)
// Every write runs engine commands with actor "api" (logged in Activity, subject to chaos, deterministic).

import { apply, query } from "../../core/engine.ts";
import { hash } from "../../core/rng.ts";
import { SimFailure, type AdAccount, type SimState } from "../../core/types.ts";
import type { MetaAd, MetaAdSet, MetaCampaign, MetaPlacementSettings } from "../../meta/types.ts";
import { computeDeliveryStatus, defaultAudience, defaultPlacements } from "../../meta/model.ts";
import {
  GraphError,
  META_ACCEPTED_VERSIONS,
  META_EXPIRED_VERSIONS,
  META_GRAPH_VERSION,
  boolParam,
  centsParam,
  fbtraceId,
  fromSimError,
  graphErrorBody,
  invalidParam,
  jsonParam,
  listParam,
  nonexistingField,
  paginate,
  parseFields,
  parseGraphTime,
  unknownObject,
  unknownPath,
  type FieldSpec,
  type Params,
} from "./graph.ts";
import { graphInsights } from "./insights.ts";
import {
  audienceUsers,
  conversionsApiEvents,
  createAdCreative,
  createCustomAudience,
  leadFormObject,
  leadObject,
  leadTimeFilter,
  parseBatch,
  resolveReferences,
  splitRelativeUrl,
  updateCustomAudience,
} from "./extended.ts";
import {
  actId,
  adAccountObject,
  adObject,
  adSetObject,
  attributionFromSpec,
  businessObject,
  campaignObject,
  clean,
  conversionLocationFromDestination,
  creativeFrom,
  creativeObject,
  customAudienceObject,
  datasetObject,
  imageObject,
  isVisible,
  pageObject,
  promotedFrom,
  targetingFrom,
  softOptOutFrom,
  userId,
  userName,
  videoObject,
} from "./objects.ts";

type Obj = Record<string, unknown>;

export interface GraphRequest {
  method: string;
  /** "v27.0", or null for unversioned calls (served as the latest version). */
  version: string | null;
  /** Path after the version: ["act_123", "campaigns"]. */
  path: string[];
  /** Query-string and body params merged (body wins), raw strings or JSON values. */
  params: Params;
  /** Full request URL (for paging.next links); null to omit links. */
  url: string | null;
}

export interface ReportRun {
  id: string;
  accountId: string;
  scope: { nodeLevel: "account" | "campaign" | "adset" | "ad"; nodeId: string | null };
  params: Params;
  createdAt: string;
}

export interface GraphOptions {
  /** Async insights jobs (POST /act_{id}/insights). The caller keeps this map between requests. */
  reportRuns?: Map<string, ReportRun>;
  /** Activity-log actor for writes (default "api"; MCP tools pass "mcp"). */
  actor?: "api" | "mcp" | "cli";
}

export interface GraphResponse {
  status: number;
  body: unknown;
  /** New state when the request changed the workspace. */
  state?: SimState;
}

type NodeKind = "user" | "adaccount" | "campaign" | "adset" | "ad" | "adcreative" | "adimage" | "advideo" | "customaudience" | "page" | "business" | "dataset" | "reportrun" | "leadgenform" | "lead";
const NODE_TYPE_NAMES: Record<NodeKind, string> = {
  user: "User",
  adaccount: "AdAccount",
  campaign: "AdCampaignGroup",
  adset: "AdCampaign",
  ad: "Adgroup",
  adcreative: "AdCreative",
  adimage: "AdImage",
  advideo: "AdVideo",
  customaudience: "CustomAudience",
  page: "Page",
  business: "Business",
  dataset: "AdsPixel",
  reportrun: "AdReportRun",
  leadgenform: "LeadgenForm",
  lead: "Lead",
};

interface Node {
  kind: NodeKind;
  id: string;
  accountId: string | null;
}

// ---------------------------------------------------------------------------------------------
// Node lookup and serialization
// ---------------------------------------------------------------------------------------------

function metaAccounts(state: SimState): AdAccount[] {
  return Object.values(state.accounts).filter((a) => a.platform === "meta");
}

function findNode(state: SimState, id: string, opts: GraphOptions): Node | null {
  const m = state.meta;
  if (id === "me") return { kind: "user", id: userId(state), accountId: null };
  if (id === userId(state)) return { kind: "user", id, accountId: null };
  if (id.startsWith("act_")) {
    const a = state.accounts[id];
    return a && a.platform === "meta" ? { kind: "adaccount", id, accountId: id } : null;
  }
  const c = m.campaigns[id];
  if (c && isVisible(c)) return { kind: "campaign", id, accountId: c.accountId };
  const s = m.adSets[id];
  if (s && isVisible(s)) return { kind: "adset", id, accountId: s.accountId };
  const a = m.ads[id];
  if (a && isVisible(a)) return { kind: "ad", id, accountId: a.accountId };
  if (m.creatives[id]) return { kind: "adcreative", id, accountId: m.creatives[id]!.accountId };
  if (m.videos[id]) return { kind: "advideo", id, accountId: m.videos[id]!.accountId };
  if (m.customAudiences[id] && m.customAudiences[id]!.status !== "deleted") return { kind: "customaudience", id, accountId: m.customAudiences[id]!.accountId };
  if (m.pages[id]) return { kind: "page", id, accountId: null };
  if (m.businesses[id]) return { kind: "business", id, accountId: null };
  if (m.datasets[id]) return { kind: "dataset", id, accountId: null };
  if (m.leadForms[id]) return { kind: "leadgenform", id, accountId: m.leadForms[id]!.accountId };
  if (m.leads[id]) return { kind: "lead", id, accountId: null };
  const run = opts.reportRuns?.get(id);
  if (run) return { kind: "reportrun", id, accountId: run.accountId };
  const img = /^(\d+):([0-9a-f]{32})$/.exec(id);
  if (img && m.images[img[2]!]) return { kind: "adimage", id: img[2]!, accountId: m.images[img[2]!]!.accountId };
  return null;
}

function fullObject(state: SimState, n: Node, opts: GraphOptions): Obj {
  const m = state.meta;
  switch (n.kind) {
    case "user":
      return { id: n.id, name: userName(state) };
    case "adaccount":
      return adAccountObject(state, state.accounts[n.id]!);
    case "campaign":
      return campaignObject(state, m.campaigns[n.id]!);
    case "adset":
      return { ...adSetObject(state, m.adSets[n.id]!), campaign: { id: m.adSets[n.id]!.campaignId } };
    case "ad":
      return { ...adObject(state, m.ads[n.id]!), campaign: { id: m.ads[n.id]!.campaignId }, adset: { id: m.ads[n.id]!.adSetId } };
    case "adcreative":
      return creativeObject(state, m.creatives[n.id]!);
    case "adimage":
      return imageObject(state, n.id) ?? { id: n.id };
    case "advideo":
      return videoObject(state, n.id) ?? { id: n.id };
    case "customaudience":
      return customAudienceObject(state, n.id) ?? { id: n.id };
    case "page":
      return pageObject(state, n.id) ?? { id: n.id };
    case "business":
      return businessObject(state, n.id) ?? { id: n.id };
    case "dataset":
      return datasetObject(state, n.id) ?? { id: n.id };
    case "leadgenform":
      return leadFormObject(state, n.id) ?? { id: n.id };
    case "lead":
      return leadObject(state, m.leads[n.id]!);
    case "reportrun": {
      const r = opts.reportRuns!.get(n.id)!;
      return { id: r.id, account_id: actId(r.accountId), async_status: "Job Completed", async_percent_completion: 100, time_ref: Math.floor(Date.parse(r.createdAt) / 1000), time_completed: Math.floor(Date.parse(r.createdAt) / 1000), is_running: false, emails: [], friendly_name: "Paperbid report run", schedule_id: "0", date_start: undefined, date_stop: undefined };
    }
  }
}

const DEFAULT_FIELDS: Partial<Record<NodeKind, string[]>> = {
  user: ["id", "name"],
  adaccount: ["id", "account_id"],
  adimage: ["id", "hash"],
  page: ["id", "name"],
  business: ["id", "name"],
  customaudience: ["id"],
  leadgenform: ["id", "name", "status", "locale"],
  lead: ["id", "created_time", "field_data"],
  reportrun: ["id", "async_status", "async_percent_completion"],
};

/** Reference fields that expand into another node when children are requested. */
const REFERENCES: Record<string, NodeKind> = { campaign: "campaign", adset: "adset", creative: "adcreative", business: "business" };

const EDGES: Partial<Record<NodeKind, string[]>> = {
  user: ["adaccounts", "businesses", "accounts"],
  adaccount: ["campaigns", "adsets", "ads", "adcreatives", "insights", "adimages", "advideos", "customaudiences", "promote_pages", "adspixels", "minimum_budgets"],
  campaign: ["adsets", "ads", "insights"],
  adset: ["ads", "insights", "adcreatives"],
  ad: ["adcreatives", "insights", "leads"],
  business: ["owned_ad_accounts", "client_ad_accounts", "owned_pages", "adspixels"],
  page: ["leadgen_forms"],
  leadgenform: ["leads"],
  reportrun: ["insights"],
};

function project(state: SimState, n: Node, specs: FieldSpec[], opts: GraphOptions, depth: number): Obj {
  const full = fullObject(state, n, opts);
  const list = specs.length ? specs : (DEFAULT_FIELDS[n.kind] ?? ["id"]).map((name) => ({ name, modifiers: {}, children: null }));
  const out: Obj = {};
  for (const f of list) {
    const edges = EDGES[n.kind] ?? [];
    if (edges.includes(f.name)) {
      if (depth > 2) throw invalidParam("(#100) Field expansion is limited to 3 levels in Paperbid (simulated).");
      out[f.name] = edge(state, n, f.name, { ...f.modifiers, ...(f.children ? { fields: f.children } : {}) }, opts, null, depth + 1);
      continue;
    }
    if (!(f.name in full)) throw nonexistingField(f.name, NODE_TYPE_NAMES[n.kind]);
    const v = full[f.name];
    if (v === undefined) continue;
    const ref = REFERENCES[f.name];
    if (ref && f.children && v && typeof v === "object" && "id" in (v as Obj)) {
      const child = findNode(state, String((v as Obj).id), opts);
      out[f.name] = child ? project(state, child, f.children, opts, depth + 1) : v;
      continue;
    }
    out[f.name] = v;
  }
  if (!("id" in out) && "id" in full && n.kind !== "user") out.id = full.id;
  return out;
}

function fieldSpecs(v: unknown): FieldSpec[] {
  if (Array.isArray(v) && v.every((x) => x && typeof x === "object" && "name" in x)) return v as FieldSpec[];
  if (v === undefined || v === null || v === "") return [];
  return parseFields(Array.isArray(v) ? v.join(",") : String(v));
}

// ---------------------------------------------------------------------------------------------
// Edges
// ---------------------------------------------------------------------------------------------

const DEFAULT_EDGE_STATUSES = ["ACTIVE", "PAUSED", "PENDING_REVIEW", "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "IN_PROCESS", "WITH_ISSUES"];

function statusFilter(params: Params): string[] {
  const eff = listParam(params.effective_status);
  if (eff) return eff;
  const f = jsonParam(params.filtering);
  if (Array.isArray(f)) {
    const e = (f as Obj[]).find((x) => String(x.field).endsWith("effective_status"));
    if (e) return (Array.isArray(e.value) ? e.value : [e.value]).map(String);
  }
  return DEFAULT_EDGE_STATUSES;
}

function nameFilter(params: Params): ((name: string, id: string) => boolean) | null {
  const f = jsonParam(params.filtering);
  if (!Array.isArray(f)) return null;
  const tests = (f as Obj[])
    .filter((x) => /(^|\.)(name|id)$/.test(String(x.field)))
    .map((x) => {
      const field = String(x.field).endsWith("id") ? "id" : "name";
      const op = String(x.operator).toUpperCase();
      const val = x.value;
      return (name: string, id: string) => {
        const v = field === "id" ? id : name;
        if (op === "EQUAL") return v === String(val);
        if (op === "NOT_EQUAL") return v !== String(val);
        if (op === "CONTAIN") return v.toLowerCase().includes(String(val).toLowerCase());
        if (op === "NOT_CONTAIN") return !v.toLowerCase().includes(String(val).toLowerCase());
        if (op === "IN") return (Array.isArray(val) ? val : [val]).map(String).includes(v);
        if (op === "NOT_IN") return !(Array.isArray(val) ? val : [val]).map(String).includes(v);
        return true;
      };
    });
  return tests.length ? (name, id) => tests.every((t) => t(name, id)) : null;
}

const newestFirst = <T extends { createdAt: string; id: string }>(a: T, b: T) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1);

function edgeNodes(state: SimState, n: Node, edgeName: string, params: Params): Node[] {
  const m = state.meta;
  const statuses = statusFilter(params);
  const byName = nameFilter(params);
  const effOk = (level: "campaign" | "adset" | "ad", e: MetaCampaign | MetaAdSet | MetaAd) => statuses.includes(computeDeliveryStatus(state, level, e.id)?.effectiveStatus ?? e.status) && (!byName || byName(e.name, e.id));
  const acct = n.kind === "adaccount" ? n.id : null;
  const camp = n.kind === "campaign" ? n.id : null;
  const set = n.kind === "adset" ? n.id : null;
  switch (edgeName) {
    case "adaccounts":
    case "owned_ad_accounts": {
      const list = metaAccounts(state).filter((a) => n.kind === "user" || m.accounts[a.id]?.businessId === n.id);
      return list.map((a) => ({ kind: "adaccount", id: a.id, accountId: a.id }));
    }
    case "client_ad_accounts":
      return [];
    case "businesses":
      return Object.values(m.businesses).map((b) => ({ kind: "business", id: b.id, accountId: null }));
    case "accounts":
    case "promote_pages":
    case "owned_pages": {
      const pages = Object.values(m.pages).filter((p) => (n.kind === "business" ? p.businessId === n.id : n.kind === "adaccount" ? p.businessId === m.accounts[n.id]?.businessId : true));
      return pages.map((p) => ({ kind: "page", id: p.id, accountId: null }));
    }
    case "adspixels": {
      const ds = Object.values(m.datasets).filter((d) => (n.kind === "adaccount" ? d.accountIds.includes(n.id) : d.businessId === n.id));
      return ds.map((d) => ({ kind: "dataset", id: d.id, accountId: null }));
    }
    case "campaigns":
      return Object.values(m.campaigns)
        .filter((c) => c.accountId === acct && isVisible(c) && effOk("campaign", c))
        .sort(newestFirst)
        .map((c) => ({ kind: "campaign", id: c.id, accountId: c.accountId }));
    case "adsets":
      return Object.values(m.adSets)
        .filter((s) => (acct ? s.accountId === acct : s.campaignId === camp) && isVisible(s) && effOk("adset", s))
        .sort(newestFirst)
        .map((s) => ({ kind: "adset", id: s.id, accountId: s.accountId }));
    case "ads":
      return Object.values(m.ads)
        .filter((a) => (acct ? a.accountId === acct : camp ? a.campaignId === camp : a.adSetId === set) && isVisible(a) && effOk("ad", a))
        .sort(newestFirst)
        .map((a) => ({ kind: "ad", id: a.id, accountId: a.accountId }));
    case "adcreatives": {
      let list = Object.values(m.creatives);
      if (acct) list = list.filter((c) => c.accountId === acct);
      else if (n.kind === "ad") list = list.filter((c) => c.id === m.ads[n.id]?.creativeId);
      else if (n.kind === "adset") list = list.filter((c) => c.adIds.some((id) => m.ads[id]?.adSetId === n.id));
      return list.sort(newestFirst).map((c) => ({ kind: "adcreative", id: c.id, accountId: c.accountId }));
    }
    case "adimages": {
      const hashes = listParam(params.hashes);
      return Object.values(m.images)
        .filter((i) => i.accountId === acct && (!hashes || hashes.includes(i.hash)))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .map((i) => ({ kind: "adimage", id: i.hash, accountId: i.accountId }));
    }
    case "advideos":
      return Object.values(m.videos)
        .filter((v) => v.accountId === acct)
        .sort(newestFirst)
        .map((v) => ({ kind: "advideo", id: v.id, accountId: v.accountId }));
    case "leadgen_forms":
      return Object.values(m.leadForms)
        .filter((f) => f.pageId === n.id)
        .sort(newestFirst)
        .map((f) => ({ kind: "leadgenform", id: f.id, accountId: f.accountId }));
    case "leads": {
      const inTime = leadTimeFilter(params);
      return Object.values(m.leads)
        .filter((l) => (n.kind === "ad" ? l.adId === n.id : l.formId === n.id) && inTime(l.createdAt))
        .sort(newestFirst)
        .map((l) => ({ kind: "lead", id: l.id, accountId: null }));
    }
    case "customaudiences":
      return Object.values(m.customAudiences)
        .filter((a) => a.accountId === acct && a.status !== "deleted")
        .sort(newestFirst)
        .map((a) => ({ kind: "customaudience", id: a.id, accountId: a.accountId }));
  }
  return [];
}

function insightsScope(n: Node): { nodeLevel: "account" | "campaign" | "adset" | "ad"; nodeId: string | null } {
  if (n.kind === "adaccount") return { nodeLevel: "account", nodeId: null };
  if (n.kind === "campaign") return { nodeLevel: "campaign", nodeId: n.id };
  if (n.kind === "adset") return { nodeLevel: "adset", nodeId: n.id };
  return { nodeLevel: "ad", nodeId: n.id };
}

function edge(state: SimState, n: Node, edgeName: string, params: Params, opts: GraphOptions, url: string | null, depth: number): Obj {
  if (edgeName === "insights") {
    if (n.kind === "reportrun") {
      const run = opts.reportRuns!.get(n.id)!;
      return graphInsights(state, { accountId: run.accountId, ...run.scope }, { ...run.params, ...params }, { baseUrl: url });
    }
    const p = { ...params };
    if (Array.isArray(p.fields)) p.fields = (p.fields as FieldSpec[]).map((f) => f.name).join(",");
    return graphInsights(state, { accountId: n.accountId!, ...insightsScope(n) }, p, { baseUrl: url });
  }
  if (edgeName === "minimum_budgets") {
    // GET /act_<id>/minimum_budgets: one row per currency (sim values; see meta/spec/bidding.ts).
    const r = query<{ data: Obj[] }>(state, "meta.adAccount.minimumBudgets", { accountId: n.accountId! });
    return { data: r.data };
  }
  const nodes = edgeNodes(state, n, edgeName, params);
  const specs = fieldSpecs(params.fields);
  const page = paginate(nodes, params, url);
  const data = page.data.map((x) => project(state, x, specs, opts, depth));
  const out: Obj = { data };
  if (page.paging) out.paging = page.paging;
  if (boolParam(params.summary) || params.summary === "total_count") out.summary = { total_count: nodes.length };
  return out;
}

// ---------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------

class Tx {
  state: SimState;
  actor: "api" | "mcp" | "cli";
  constructor(state: SimState, actor: "api" | "mcp" | "cli" = "api") {
    this.state = state;
    this.actor = actor;
  }
  run(type: string, payload: unknown): Obj {
    const r = apply<Obj>(this.state, { type, payload, actor: this.actor });
    if (!r.ok) throw fromSimError(r.error!);
    this.state = r.state;
    return (r.data ?? {}) as Obj;
  }
}

const SPECIAL_CATEGORIES = ["NONE", "EMPLOYMENT", "HOUSING", "FINANCIAL_PRODUCTS_SERVICES", "ISSUES_ELECTIONS_POLITICS", "ONLINE_GAMBLING_AND_GAMING"];
const LEGACY_OBJECTIVES: Record<string, string> = {
  CONVERSIONS: "OUTCOME_SALES",
  PRODUCT_CATALOG_SALES: "OUTCOME_SALES",
  LINK_CLICKS: "OUTCOME_TRAFFIC",
  REACH: "OUTCOME_AWARENESS",
  BRAND_AWARENESS: "OUTCOME_AWARENESS",
  POST_ENGAGEMENT: "OUTCOME_ENGAGEMENT",
  PAGE_LIKES: "OUTCOME_ENGAGEMENT",
  VIDEO_VIEWS: "OUTCOME_ENGAGEMENT",
  MESSAGES: "OUTCOME_ENGAGEMENT",
  LEAD_GENERATION: "OUTCOME_LEADS",
  APP_INSTALLS: "OUTCOME_APP_PROMOTION",
};
const OBJECTIVES = ["OUTCOME_APP_PROMOTION", "OUTCOME_AWARENESS", "OUTCOME_ENGAGEMENT", "OUTCOME_LEADS", "OUTCOME_SALES", "OUTCOME_TRAFFIC"];

function specialCategories(v: unknown): string[] {
  const list = listParam(v) ?? [];
  for (const c of list) {
    if (c === "CREDIT") throw invalidParam("(#100) Invalid parameter", "Special ad category not available", "The CREDIT special ad category was merged into FINANCIAL_PRODUCTS_SERVICES. Use FINANCIAL_PRODUCTS_SERVICES instead.");
    if (!SPECIAL_CATEGORIES.includes(c)) throw invalidParam(`(#100) special_ad_categories[0] must be one of the following values: ${SPECIAL_CATEGORIES.join(", ")}`);
  }
  return list.filter((c) => c !== "NONE");
}

function budgetFrom(p: Params, name = ""): { type: "DAILY" | "LIFETIME"; amount: number } | null | undefined {
  const d = p.daily_budget;
  const l = p.lifetime_budget;
  const has = (x: unknown) => x !== undefined && x !== null && x !== "" && Number(x) !== 0;
  if (has(d) && has(l)) throw invalidParam("(#100) Invalid parameter", "Choose one budget type", `Set either daily_budget or lifetime_budget${name}, not both.`, 1885621);
  if (has(d)) return { type: "DAILY", amount: centsParam(d, "daily_budget") };
  if (has(l)) return { type: "LIFETIME", amount: centsParam(l, "lifetime_budget") };
  if (d !== undefined || l !== undefined) return null;
  return undefined;
}

function statusParam(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  const s = String(v);
  if (!["ACTIVE", "PAUSED", "ARCHIVED", "DELETED"].includes(s)) throw invalidParam("(#100) Param status must be one of {ACTIVE, PAUSED, DELETED, ARCHIVED}");
  return s;
}

function campaignFields(p: Params, creating: boolean): Obj {
  const out: Obj = {};
  if (p.name !== undefined) out.name = String(p.name);
  if (p.objective !== undefined) {
    const o = String(p.objective);
    if (LEGACY_OBJECTIVES[o]) throw invalidParam(`(#100) Objective ${o} is invalid. Use one of the following: ${OBJECTIVES.join(", ")}.`, "Objective is no longer available", `Legacy objectives were replaced by outcome-based objectives. Use ${LEGACY_OBJECTIVES[o]} instead of ${o}.`, 2490408);
    if (!OBJECTIVES.includes(o)) throw invalidParam(`(#100) Param objective must be one of {${OBJECTIVES.join(", ")}}`);
    out.objective = o;
  } else if (creating) throw invalidParam("(#100) The parameter objective is required");
  if (p.special_ad_categories !== undefined) out.specialAdCategories = specialCategories(p.special_ad_categories);
  else if (creating) throw invalidParam("(#100) The parameter special_ad_categories is required", "Special ad categories required", "Declare special_ad_categories for every campaign: pass [] (or [\"NONE\"]) when your ads aren't about credit/financial services, employment, housing, social issues, elections or politics.");
  if (p.special_ad_category_country !== undefined) out.specialAdCategoryCountries = listParam(p.special_ad_category_country) ?? [];
  if (p.buying_type !== undefined) out.buyingType = String(p.buying_type);
  const budget = budgetFrom(p);
  if (budget) {
    out.advantageCampaignBudget = true;
    out.budget = budget;
  } else if (budget === null) out.budget = null;
  if (p.bid_strategy !== undefined) out.bidStrategy = String(p.bid_strategy);
  if (p.spend_cap !== undefined) out.spendCap = Number(p.spend_cap) ? centsParam(p.spend_cap, "spend_cap") : null;
  if (p.start_time !== undefined || p.stop_time !== undefined) {
    const start = p.start_time !== undefined ? parseGraphTime(p.start_time, "start_time") : undefined;
    const stop = p.stop_time !== undefined && p.stop_time !== "" && p.stop_time !== null ? parseGraphTime(p.stop_time, "stop_time") : null;
    if (start) out.schedule = { startTime: start, endTime: stop };
  }
  return out;
}

function adSetFields(state: SimState, p: Params, base: MetaAdSet | null, accountId: string): Obj {
  const out: Obj = {};
  if (p.name !== undefined) out.name = String(p.name);
  if (p.optimization_goal !== undefined) out.performanceGoal = String(p.optimization_goal);
  if (p.billing_event !== undefined) out.billingEvent = String(p.billing_event);
  if (p.destination_type !== undefined) {
    const loc = conversionLocationFromDestination(String(p.destination_type));
    if (!loc) throw invalidParam(`(#100) Param destination_type is not a valid value: ${String(p.destination_type)}`);
    out.conversionLocation = loc;
  }
  const budget = budgetFrom(p);
  if (budget !== undefined) out.budget = budget;
  if (p.bid_amount !== undefined) out.bidAmount = p.bid_amount === null || p.bid_amount === "" ? null : centsParam(p.bid_amount, "bid_amount");
  if (p.bid_strategy !== undefined) out.bidStrategy = String(p.bid_strategy);
  const bc = jsonParam(p.bid_constraints) as Obj | undefined;
  if (bc && bc.roas_average_floor !== undefined) out.roasGoal = Number(bc.roas_average_floor) / 10_000;
  if (p.start_time !== undefined || p.end_time !== undefined) {
    const start = p.start_time !== undefined ? parseGraphTime(p.start_time, "start_time") : base?.schedule.startTime ?? state.now;
    const end = p.end_time !== undefined ? (p.end_time === null || p.end_time === "" || p.end_time === "0" ? null : parseGraphTime(p.end_time, "end_time")) : base?.schedule.endTime ?? null;
    out.schedule = { startTime: start, endTime: end };
  }
  if (p.attribution_spec !== undefined) out.attribution = attributionFromSpec(jsonParam(p.attribution_spec), base?.attribution ?? { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 });
  if (p.promoted_object !== undefined) Object.assign(out, promotedFrom(jsonParam(p.promoted_object) as Obj, state));
  if (p.targeting !== undefined) {
    const brandCountry = "US";
    const baseAud = base?.audience ?? defaultAudience(brandCountry);
    const basePl = base?.placements ?? defaultPlacements();
    const t = targetingFrom(jsonParam(p.targeting) as Obj, { audience: baseAud, placements: basePl });
    out.audience = t.audience;
    out.placements = t.placements;
  }
  if (p.placement_soft_opt_out !== undefined) {
    const positions = softOptOutFrom(jsonParam(p.placement_soft_opt_out));
    out.placements = { ...((out.placements as MetaPlacementSettings | undefined) ?? base?.placements ?? defaultPlacements()), limitedSpend: positions };
  }
  const fc = jsonParam(p.frequency_control_specs);
  if (Array.isArray(fc) && fc.length) out.frequencyCap = { impressions: Number((fc[0] as Obj).max_frequency), days: Number((fc[0] as Obj).interval_days) };
  if (p.daily_min_spend_target !== undefined || p.daily_spend_cap !== undefined) out.spendLimits = { min: p.daily_min_spend_target !== undefined ? centsParam(p.daily_min_spend_target, "daily_min_spend_target") : null, max: p.daily_spend_cap !== undefined ? centsParam(p.daily_spend_cap, "daily_spend_cap") : null };
  const sched = jsonParam(p.adset_schedule);
  if (Array.isArray(sched)) out.dayparting = (sched as Obj[]).map((d) => ({ days: (d.days as number[]).map(Number), startMinute: Number(d.start_minute), endMinute: Number(d.end_minute) }));
  if (p.is_dynamic_creative !== undefined) out.dynamicCreative = boolParam(p.is_dynamic_creative);
  if (p.dsa_beneficiary !== undefined) out.dsaBeneficiary = String(p.dsa_beneficiary);
  if (p.dsa_payor !== undefined) out.dsaPayor = String(p.dsa_payor);
  void accountId;
  return out;
}

function adFields(state: SimState, p: Params, accountId: string): Obj {
  const out: Obj = {};
  if (p.name !== undefined) out.name = String(p.name);
  if (p.creative !== undefined) {
    const c = jsonParam(p.creative);
    if (!c || typeof c !== "object") throw invalidParam("(#100) creative must be a JSON object, e.g. {\"creative_id\":\"120...\"}");
    const r = creativeFrom(state, accountId, c as Obj);
    out.creative = r.creative;
    if (r.identity) out.identity = r.identity;
    if (r.urlParameters !== undefined) out.tracking = { urlParameters: r.urlParameters };
  }
  if (p.url_tags !== undefined) out.tracking = { ...(out.tracking as Obj | undefined), urlParameters: String(p.url_tags) };
  const ts = jsonParam(p.tracking_specs);
  if (Array.isArray(ts)) {
    const px = (ts as Obj[]).flatMap((t) => (t.fb_pixel as string[] | undefined) ?? []);
    if (px[0]) out.tracking = { ...(out.tracking as Obj | undefined), websiteEvents: true, datasetId: String(px[0]) };
  }
  return out;
}

function setStatusCommands(tx: Tx, level: "campaign" | "adset" | "ad", id: string, status: string) {
  if (status === "ACTIVE" || status === "PAUSED") tx.run("meta.entities.setStatus", { level, ids: [id], status });
  else if (status === "ARCHIVED") tx.run("meta.entities.archive", { level, ids: [id] });
  else tx.run("meta.entities.delete", { level, ids: [id] });
}

const IGNORED_WRITE_PARAMS = new Set(["access_token", "appsecret_proof", "fields", "execution_options", "is_adset_budget_sharing_enabled", "pretty", "suppress_http_code", "method", "format", "locale", "status_option", "adlabels", "conversion_domain", "smart_promotion_type", "pacing_type", "rename_options", "deep_copy", "start_time_option"]);

function create(state: SimState, node: Node, edgeName: string, p: Params, opts: GraphOptions): GraphResponse {
  const acct = node.id;
  const tx = new Tx(state, opts.actor);
  const execution = listParam(p.execution_options) ?? [];
  const validateOnly = execution.includes("validate_only");
  const finish = (body: Obj): GraphResponse => (validateOnly ? { status: 200, body: { success: true } } : { status: 200, body, state: tx.state });
  switch (edgeName) {
    case "campaigns": {
      const fields = campaignFields(p, true);
      const status = statusParam(p.status) ?? "ACTIVE";
      if (status !== "ACTIVE" && status !== "PAUSED") throw invalidParam("(#100) New campaigns can be created with status ACTIVE or PAUSED");
      const data = tx.run("meta.campaign.create", { accountId: acct, ...fields, status });
      return finish({ id: String(data.id) });
    }
    case "adsets": {
      const campaignId = p.campaign_id !== undefined ? String(p.campaign_id) : "";
      if (!campaignId) throw invalidParam("(#100) The parameter campaign_id is required");
      const c = state.meta.campaigns[campaignId];
      if (!c || c.accountId !== acct || !isVisible(c)) throw invalidParam(`(#100) Param campaign_id must be a valid campaign id in ${acct}`);
      if (p.targeting === undefined) throw invalidParam("(#100) The parameter targeting is required", "Targeting required", "Set targeting with at least geo_locations, e.g. {\"geo_locations\":{\"countries\":[\"US\"]}}.");
      const fields = adSetFields(state, p, null, acct);
      const status = statusParam(p.status) ?? "ACTIVE";
      const data = tx.run("meta.adset.create", { campaignId, ...fields, status: status === "PAUSED" ? "PAUSED" : "ACTIVE" });
      return finish({ id: String(data.id) });
    }
    case "ads": {
      const adSetId = p.adset_id !== undefined ? String(p.adset_id) : "";
      if (!adSetId) throw invalidParam("(#100) The parameter adset_id is required");
      const s = state.meta.adSets[adSetId];
      if (!s || s.accountId !== acct || !isVisible(s)) throw invalidParam(`(#100) Param adset_id must be a valid ad set id in ${acct}`);
      if (p.creative === undefined) throw invalidParam("(#100) The parameter creative is required");
      const fields = adFields(state, p, acct);
      const status = statusParam(p.status) ?? "ACTIVE";
      const data = tx.run("meta.ad.create", { adSetId, ...fields, status: status === "PAUSED" ? "PAUSED" : "ACTIVE" });
      return finish({ id: String(data.id) });
    }
    case "adimages": {
      const name = String(p.name ?? p.filename ?? "image.png");
      let src: string;
      let size = { width: 1080, height: 1080 };
      let bytes = 120_000;
      if (typeof p.bytes === "string") {
        const b64 = p.bytes.replace(/^data:[^,]+,/, "");
        bytes = Math.floor((b64.length * 3) / 4);
        size = imageSize(b64) ?? size;
        src = `data:${b64.startsWith("iVBOR") ? "image/png" : "image/jpeg"};base64,${b64}`;
      } else if (typeof p.url === "string" || typeof p.copy_from === "string") {
        src = String(p.url ?? p.copy_from);
        if (p.width !== undefined && p.height !== undefined) size = { width: Number(p.width), height: Number(p.height) };
      } else throw invalidParam("(#100) Upload an image with bytes (base64) or url", "Image required", "Send the image as base64 in `bytes`, or a public `url` (Paperbid stores the URL; it never downloads it).");
      const data = tx.run("meta.media.uploadImage", { accountId: acct, name, src, width: size.width, height: size.height, bytes: Math.max(1, bytes) });
      const h = String(data.hash);
      return finish({ images: { [name]: { hash: h, url: src.startsWith("data:") ? `/sim-media/meta/${h}` : src, width: size.width, height: size.height } } });
    }
    case "insights": {
      if (!opts.reportRuns) throw invalidParam("(#100) Async insights aren't available on this transport. Use GET /insights.");
      const runId = String(6_000_000_000_000_000 + (hash(state.seed, state.now, opts.reportRuns.size, JSON.stringify(p)) % 999_999_999_999_999));
      const params = { ...p };
      delete params.access_token;
      opts.reportRuns.set(runId, { id: runId, accountId: acct, scope: { nodeLevel: "account", nodeId: null }, params, createdAt: state.now });
      while (opts.reportRuns.size > 200) opts.reportRuns.delete(opts.reportRuns.keys().next().value!);
      return { status: 200, body: { report_run_id: runId } };
    }
    case "adcreatives": {
      const input: Obj = {};
      for (const k of ["object_story_spec", "asset_feed_spec", "object_story_id", "url_tags", "creative_id"]) if (p[k] !== undefined) input[k] = jsonParam(p[k]);
      if (input.creative_id !== undefined) throw invalidParam("(#100) creative_id can't be used to create a creative");
      const spec = creativeFrom(state, acct, input);
      return finish(createAdCreative(tx, acct, p, spec));
    }
    case "customaudiences":
      return finish(createCustomAudience(tx, acct, p));
  }
  throw unknownPath(`${acct}/${edgeName}`);
}

function update(state: SimState, node: Node, p: Params, opts: GraphOptions): GraphResponse {
  const tx = new Tx(state, opts.actor);
  const status = statusParam(p.status);
  const level = node.kind as "campaign" | "adset" | "ad";
  const unknown = Object.keys(p).filter((k) => !IGNORED_WRITE_PARAMS.has(k) && !KNOWN_UPDATE_PARAMS[level].includes(k));
  if (unknown.length) throw invalidParam(`(#100) Param ${unknown[0]} is not supported for updates in Paperbid (simulated)`);
  if (node.kind === "campaign") {
    const changes = campaignFields(p, false);
    if (Object.keys(changes).length) tx.run("meta.campaign.update", { campaignId: node.id, changes });
  } else if (node.kind === "adset") {
    const s = state.meta.adSets[node.id]!;
    const changes = adSetFields(state, p, s, s.accountId);
    if (Object.keys(changes).length) tx.run("meta.adset.update", { adSetId: node.id, changes });
  } else {
    const a = state.meta.ads[node.id]!;
    const changes = adFields(state, p, a.accountId);
    if (Object.keys(changes).length) tx.run("meta.ad.update", { adId: node.id, changes });
  }
  if (status) setStatusCommands(tx, level, node.id, status);
  return { status: 200, body: { success: true }, state: tx.state };
}

const KNOWN_UPDATE_PARAMS: Record<"campaign" | "adset" | "ad", string[]> = {
  campaign: ["name", "status", "objective", "special_ad_categories", "special_ad_category_country", "buying_type", "daily_budget", "lifetime_budget", "bid_strategy", "spend_cap", "start_time", "stop_time"],
  adset: ["name", "status", "optimization_goal", "billing_event", "destination_type", "daily_budget", "lifetime_budget", "bid_amount", "bid_strategy", "bid_constraints", "start_time", "end_time", "attribution_spec", "promoted_object", "targeting", "frequency_control_specs", "daily_min_spend_target", "daily_spend_cap", "adset_schedule", "is_dynamic_creative", "dsa_beneficiary", "dsa_payor"],
  ad: ["name", "status", "creative", "url_tags", "tracking_specs"],
};

function copies(state: SimState, node: Node, p: Params, opts: GraphOptions): GraphResponse {
  const tx = new Tx(state, opts.actor);
  const level = node.kind as "campaign" | "adset" | "ad";
  const payload: Obj = { level, id: node.id, includeChildren: boolParam(p.deep_copy) ?? false, statusOption: p.status_option === "INHERITED_FROM_SOURCE" ? "INHERITED" : "PAUSED" };
  if (level === "adset" && p.campaign_id) payload.targetCampaignId = String(p.campaign_id);
  if (level === "ad" && p.adset_id) payload.targetAdSetId = String(p.adset_id);
  const data = tx.run("meta.entities.duplicate", payload);
  const ids = ((data.ids as string[] | undefined) ?? []).map(String);
  const key = level === "campaign" ? "copied_campaign_id" : level === "adset" ? "copied_adset_id" : "copied_ad_id";
  return { status: 200, body: { [key]: ids[0], ad_object_ids: ids.map((id) => ({ ad_object_type: level === "adset" ? "ad_set" : level, source_id: node.id, copied_id: id })) }, state: tx.state };
}

/** PNG / JPEG dimensions from base64 bytes (no decoding libraries). */
export function imageSize(b64: string): { width: number; height: number } | null {
  let bin: string;
  try {
    bin = atob(b64.slice(0, 100_000));
  } catch {
    return null;
  }
  const byte = (i: number) => bin.charCodeAt(i) & 0xff;
  if (bin.startsWith("\x89PNG")) return { width: (byte(16) << 24) | (byte(17) << 16) | (byte(18) << 8) | byte(19), height: (byte(20) << 24) | (byte(21) << 16) | (byte(22) << 8) | byte(23) };
  if (byte(0) === 0xff && byte(1) === 0xd8) {
    let i = 2;
    while (i < bin.length) {
      if (byte(i) !== 0xff) return null;
      const marker = byte(i + 1);
      const len = (byte(i + 2) << 8) | byte(i + 3);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: (byte(i + 5) << 8) | byte(i + 6), width: (byte(i + 7) << 8) | byte(i + 8) };
      i += 2 + len;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

/** Handle one Graph API call against a workspace. Errors come back as Graph error bodies. */
export function metaGraphRequest(state: SimState, req: GraphRequest, opts: GraphOptions = {}): GraphResponse {
  const trace = fbtraceId(state.seed, state.now, state.log.length, req.path.join("/"));
  try {
    if (req.version !== null && !(META_ACCEPTED_VERSIONS as readonly string[]).includes(req.version)) {
      if ((META_EXPIRED_VERSIONS as readonly string[]).includes(req.version) || /^v\d+\.\d$/.test(req.version))
        throw new GraphError({ message: `(#2635) You are calling a deprecated version of the Ads API. Please update to the latest version: ${META_GRAPH_VERSION}.`, code: 2635 });
      throw unknownPath(`${req.version}/${req.path.join("/")}`);
    }
    const method = req.method.toUpperCase();
    const p = req.params;
    if (!req.path.length || !req.path[0]) {
      if (method === "POST" && p.batch !== undefined) return batch(state, req, opts);
      throw new GraphError({ message: "(#100) Missing node id or path", code: 100 });
    }
    const node = findNode(state, req.path[0]!, opts);
    if (!node) throw unknownObject(req.path[0]!);
    const edgeName = req.path[1];
    if (req.path.length > 2) throw unknownPath(req.path.join("/"));
    if (method === "GET") {
      if (!edgeName) return { status: 200, body: clean(project(state, node, fieldSpecs(p.fields), opts, 0)) };
      if (!(EDGES[node.kind] ?? []).includes(edgeName)) throw nonexistingField(edgeName, NODE_TYPE_NAMES[node.kind]);
      return { status: 200, body: edge(state, node, edgeName, p, opts, req.url, 0) };
    }
    if (method === "POST") {
      if (node.kind === "customaudience") {
        const tx = new Tx(state, opts.actor);
        if (!edgeName) return { status: 200, body: updateCustomAudience(tx, node.id, p), state: tx.state };
        if (edgeName === "users" || edgeName === "usersreplace") return { status: 200, body: audienceUsers(tx, node.id, p, edgeName === "usersreplace" ? "replace" : "add"), state: tx.state };
        throw unknownPath(req.path.join("/"));
      }
      if (node.kind === "dataset" && edgeName === "events") {
        const tx = new Tx(state, opts.actor);
        return { status: 200, body: conversionsApiEvents(tx, node.id, p, trace), state: tx.state };
      }
      if (!edgeName) {
        if (node.kind === "campaign" || node.kind === "adset" || node.kind === "ad") return update(state, node, p, opts);
        throw new GraphError({ message: `(#100) Unsupported post request. Object with ID '${req.path[0]}' does not support this operation.`, code: 100, subcode: 33, type: "GraphMethodException" });
      }
      if (edgeName === "copies" && (node.kind === "campaign" || node.kind === "adset" || node.kind === "ad")) return copies(state, node, p, opts);
      if (node.kind === "adaccount") return create(state, node, edgeName, p, opts);
      throw unknownPath(req.path.join("/"));
    }
    if (method === "DELETE" && node.kind === "customaudience") {
      const tx = new Tx(state, opts.actor);
      if (edgeName === "users") return { status: 200, body: audienceUsers(tx, node.id, p, "remove"), state: tx.state };
      if (edgeName) throw unknownPath(req.path.join("/"));
      tx.run("meta.audience.delete", { audienceIds: [node.id] });
      return { status: 200, body: { success: true }, state: tx.state };
    }
    if (method === "DELETE") {
      if (edgeName || !(node.kind === "campaign" || node.kind === "adset" || node.kind === "ad")) throw new GraphError({ message: `(#100) Unsupported delete request.`, code: 100, subcode: 33, type: "GraphMethodException" });
      const tx = new Tx(state, opts.actor);
      tx.run("meta.entities.delete", { level: node.kind, ids: [node.id] });
      return { status: 200, body: { success: true }, state: tx.state };
    }
    throw new GraphError({ message: `(#100) Unsupported method ${method}`, code: 100 });
  } catch (e) {
    const err = e instanceof GraphError ? e : e instanceof SimFailure ? fromSimError(e.error) : new GraphError({ message: `(#1) An unknown error occurred (${(e as Error).message})`, code: 1, status: 500, transient: true });
    return { status: err.status, body: graphErrorBody(err, trace) };
  }
}

/**
 * Graph batch request: up to 50 sub-requests run in order against one workspace, each as its own
 * Graph call. Later requests can read earlier named results with {result=name:$.id} (depends_on).
 * A failed sub-request does not roll back the others, as on Meta; requests depending on it fail.
 */
function batch(state: SimState, req: GraphRequest, opts: GraphOptions): GraphResponse {
  const items = parseBatch(req.params.batch);
  const includeHeaders = req.params.include_headers === undefined ? true : boolParam(req.params.include_headers) !== false;
  const results = new Map<string, unknown>();
  const failed = new Set<string>();
  let cur = state;
  let changed = false;
  const out: Array<Obj | null> = [];
  for (const it of items) {
    if (it.dependsOn && failed.has(it.dependsOn)) {
      if (it.name) failed.add(it.name);
      const err = new GraphError({ message: `(#100) This request depends on '${it.dependsOn}', which failed`, code: 100 });
      out.push({ code: 400, ...(includeHeaders ? { headers: [{ name: "Content-Type", value: "text/javascript; charset=UTF-8" }] } : {}), body: JSON.stringify(graphErrorBody(err, fbtraceId(state.seed, it.relativeUrl))) });
      continue;
    }
    let sub: GraphResponse;
    try {
      const rel = resolveReferences(it.relativeUrl, results);
      const { version, path, query } = splitRelativeUrl(rel);
      const params: Params = { ...query };
      if (it.body) for (const [k, v] of new URLSearchParams(resolveReferences(it.body, results))) if (!["__proto__", "prototype", "constructor"].includes(k)) params[k] = v;
      if (!path.length) throw invalidParam("(#100) Batch requests can't be nested");
      sub = metaGraphRequest(cur, { method: it.method, version: version ?? req.version, path, params, url: null }, opts);
    } catch (e) {
      const err = e instanceof GraphError ? e : new GraphError({ message: `(#100) ${(e as Error).message}`, code: 100 });
      sub = { status: err.status, body: graphErrorBody(err, fbtraceId(state.seed, it.relativeUrl)) };
    }
    if (sub.state) {
      cur = sub.state;
      changed = true;
    }
    const ok = sub.status < 400;
    if (it.name) {
      if (ok) results.set(it.name, sub.body);
      else failed.add(it.name);
    }
    const dependedOn = !!it.name && items.some((x) => x.dependsOn === it.name);
    if (ok && dependedOn && it.omitResponseOnSuccess) {
      out.push(null);
      continue;
    }
    out.push({ code: sub.status, ...(includeHeaders ? { headers: [{ name: "Content-Type", value: "text/javascript; charset=UTF-8" }] } : {}), body: JSON.stringify(sub.body) });
  }
  return { status: 200, body: out, ...(changed ? { state: cur } : {}) };
}

/** Accounts an access token "can see" (all simulated Meta accounts). */
export const metaAccountIds = (state: SimState) => metaAccounts(state).map((a) => a.id);
