// OWNER: api-compat. Simulated Meta entities -> Marketing API (Graph) objects, and the inverse
// mappings used for writes (targeting, promoted_object, attribution_spec, creative specs).
//
// Field names / enums follow the Marketing API reference (verified 2026-11):
//   Ad account https://developers.facebook.com/docs/marketing-api/reference/ad-account
//   Campaign   https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group
//   Ad set     https://developers.facebook.com/docs/marketing-api/reference/ad-campaign
//   Ad         https://developers.facebook.com/docs/marketing-api/reference/adgroup
//   Creative   https://developers.facebook.com/docs/marketing-api/reference/ad-creative
//   Targeting  https://developers.facebook.com/docs/marketing-api/audiences/reference/basic-targeting
// Money fields of objects (budgets, bid_amount, spend_cap, amount_spent) are strings in the account
// currency's minor unit (cents). Unpublished Ads Manager drafts are invisible to the API, as on Meta.

import type { AdAccount, SimState } from "../../core/types.ts";
import { hash } from "../../core/rng.ts";
import type {
  MetaAd,
  MetaAdCreative,
  MetaAdSet,
  MetaAttributionSetting,
  MetaAudienceTargeting,
  MetaCampaign,
  MetaCreativeSpec,
  MetaGeoLocation,
  MetaIssue,
  MetaPlacementSettings,
} from "../../meta/types.ts";
import { computeDeliveryStatus } from "../../meta/model.ts";
import { ALL_LOCATIONS } from "../../meta/spec/targeting.ts";
import { META_PLACEMENT_POSITIONS } from "../../meta/spec/placements.ts";
import { CREATIVE_ENHANCEMENTS } from "../../meta/spec/creative.ts";
import { graphTime, invalidParam, toCents, type Params } from "./graph.ts";
import { accountDate, accountZone, zoneOf } from "../../core/clock.ts";
import { zoneOffsetMinutes } from "../../core/time.ts";

type Obj = Record<string, unknown>;

export const actId = (accountId: string) => accountId.replace(/^act_/, "");

/** Account status codes (ad-account reference). */
export function accountStatusCode(a: AdAccount): number {
  return { active: 1, disabled: 2, unsettled: 3, pending_review: 7, closed: 101 }[a.status] ?? 1;
}

export const isVisible = (e: { publishedAt: string | null }) => e.publishedAt !== null;

/** Deterministic Graph user id for "me". */
export const userId = (state: SimState) => String(10_000_000_000_000 + (hash(state.seed, "graph-user") % 89_999_999_999_999));

export function userName(state: SimState): string {
  for (const b of Object.values(state.meta.businesses)) {
    const you = b.people.find((p) => p.isYou);
    if (you) return you.name;
  }
  return "Paperbid Learner";
}

function issuesInfo(issues: MetaIssue[], level: string): Obj[] | undefined {
  if (!issues.length) return undefined;
  return issues.map((i) => ({ error_code: hash(i.code) % 1_000_000 + 1_000_000, error_message: i.message, error_summary: i.title, error_type: i.severity === "error" ? "HARD_ERROR" : "SOFT_ERROR", level: level.toUpperCase() }));
}

// ---------------------------------------------------------------------------------------------
// Ad account
// ---------------------------------------------------------------------------------------------

export function adAccountObject(state: SimState, a: AdAccount): Obj {
  const s = state.meta.accounts[a.id];
  const biz = s ? state.meta.businesses[s.businessId] : undefined;
  const limit = s?.spendingLimit ?? null;
  const spentSince = s && limit !== null ? a.amountSpent - s.spendingLimitBaseline : a.amountSpent;
  const attr = s?.defaultAttribution;
  const createdDays = Math.max(0, (Date.parse(state.now) - Date.parse(a.createdAt)) / 86_400_000);
  const tz = zoneOf(a); // the zone that drives this account's days and reporting
  return {
    id: a.id,
    account_id: actId(a.id),
    name: a.name,
    account_status: accountStatusCode(a),
    disable_reason: a.status === "disabled" ? 1 : 0,
    currency: a.currency,
    timezone_name: a.timezone,
    timezone_offset_hours_utc: zoneOffsetMinutes(Date.parse(state.now), tz) / 60,
    amount_spent: toCents(spentSince) ?? "0",
    balance: toCents(s?.billing.unbilledSpend ?? 0) ?? "0",
    spend_cap: toCents(limit) ?? "0",
    min_daily_budget: 100,
    is_prepay_account: s?.billing.paymentModel === "manual",
    business: biz ? { id: biz.id, name: biz.name } : undefined,
    owner: biz?.id,
    created_time: graphTime(a.createdAt, tz),
    age: Math.round(createdDays * 1000) / 1000,
    funding_source_details: { id: `${actId(a.id)}0`, display_string: `Paperbid paper money: $${a.balance.toFixed(2)} remaining (simulated)`, type: 20 },
    user_tasks: ["DRAFT", "ANALYZE", "ADVERTISE", "MANAGE"],
    attribution_spec: attr ? attributionSpec(attr) : undefined,
    capabilities: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Campaign
// ---------------------------------------------------------------------------------------------

function budgetRemaining(budget: { type: string; amount: number } | null, delivery: { spendToday: number; spendTodayDate: string | null; lifetimeSpend: number }, today: string): string | undefined {
  if (!budget) return undefined;
  if (budget.type === "DAILY") return toCents(Math.max(0, budget.amount - (delivery.spendTodayDate === today ? delivery.spendToday : 0)));
  return toCents(Math.max(0, budget.amount - delivery.lifetimeSpend));
}

export function campaignObject(state: SimState, c: MetaCampaign): Obj {
  const today = accountDate(state, c.accountId);
  const eff = computeDeliveryStatus(state, "campaign", c.id);
  const cbo = c.advantageCampaignBudget && c.budget ? c.budget : null;
  const sets = Object.values(state.meta.adSets).filter((s) => s.campaignId === c.id && isVisible(s));
  const start = c.schedule?.startTime ?? sets.map((s) => s.schedule.startTime).sort()[0] ?? c.publishedAt;
  const ends = sets.map((s) => s.schedule.endTime);
  const stop = c.schedule?.endTime ?? (ends.length && ends.every((e) => e !== null) ? (ends as string[]).sort().at(-1)! : null);
  return {
    id: c.id,
    account_id: actId(c.accountId),
    name: c.name,
    objective: c.objective,
    status: c.status,
    configured_status: c.status,
    effective_status: eff?.effectiveStatus ?? c.status,
    buying_type: c.buyingType,
    special_ad_categories: c.specialAdCategories.length ? c.specialAdCategories : ["NONE"],
    special_ad_category_country: c.specialAdCategoryCountries,
    daily_budget: cbo?.type === "DAILY" ? toCents(cbo.amount) : undefined,
    lifetime_budget: cbo?.type === "LIFETIME" ? toCents(cbo.amount) : undefined,
    budget_remaining: cbo ? budgetRemaining(cbo, c.delivery, today) : "0",
    bid_strategy: c.advantageCampaignBudget ? c.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP" : undefined,
    spend_cap: toCents(c.spendCap),
    can_use_spend_cap: true,
    is_adset_budget_sharing_enabled: c.advantageCampaignBudget ? undefined : false,
    start_time: graphTime(start, accountZone(state, c.accountId)),
    stop_time: graphTime(stop, accountZone(state, c.accountId)),
    created_time: graphTime(c.createdAt, accountZone(state, c.accountId)),
    updated_time: graphTime(c.updatedAt, accountZone(state, c.accountId)),
    source_campaign_id: c.duplicatedFrom ?? "0",
    advantage_state_info: { advantage_state: c.advantageState.state, advantage_budget_state: c.advantageState.budget, advantage_audience_state: c.advantageState.audience, advantage_placement_state: c.advantageState.placement },
    issues_info: issuesInfo(c.issues, "campaign"),
    budget_schedule_specs: c.budgetSchedules.length ? c.budgetSchedules.map((b) => ({ id: b.id, time_start: Math.floor(Date.parse(b.startTime) / 1000), time_end: Math.floor(Date.parse(b.endTime) / 1000), budget_value: b.increaseType === "AMOUNT" ? toCents(b.value) : String(b.value), budget_value_type: b.increaseType === "AMOUNT" ? "ABSOLUTE" : "MULTIPLIER" })) : undefined,
  };
}

// ---------------------------------------------------------------------------------------------
// Ad set
// ---------------------------------------------------------------------------------------------

/** Standard / custom event <-> promoted_object.custom_event_type */
export const CUSTOM_EVENT_TYPES: Record<string, string> = {
  Purchase: "PURCHASE",
  Lead: "LEAD",
  AddToCart: "ADD_TO_CART",
  InitiateCheckout: "INITIATED_CHECKOUT",
  CompleteRegistration: "COMPLETE_REGISTRATION",
  ViewContent: "CONTENT_VIEW",
  Search: "SEARCH",
  AddPaymentInfo: "ADD_PAYMENT_INFO",
  AddToWishlist: "ADD_TO_WISHLIST",
  Contact: "CONTACT",
  Schedule: "SCHEDULE",
  StartTrial: "START_TRIAL",
  SubmitApplication: "SUBMIT_APPLICATION",
  Subscribe: "SUBSCRIBE",
  Donate: "DONATE",
  FindLocation: "FIND_LOCATION",
  CustomizeProduct: "CUSTOMIZE_PRODUCT",
  PageView: "OTHER",
  custom_conversion: "OTHER",
  fb_mobile_purchase: "PURCHASE",
  fb_mobile_add_to_cart: "ADD_TO_CART",
  fb_mobile_complete_registration: "COMPLETE_REGISTRATION",
  fb_mobile_start_trial: "START_TRIAL",
  fb_mobile_subscribe: "SUBSCRIBE",
  fb_mobile_level_achieved: "LEVEL_ACHIEVED",
  fb_mobile_tutorial_completion: "TUTORIAL_COMPLETION",
  fb_mobile_activate_app: "APP_LAUNCH",
  fb_mobile_install: "APP_INSTALL",
};
const EVENT_FROM_TYPE: Record<string, string> = Object.fromEntries(Object.entries(CUSTOM_EVENT_TYPES).filter(([k]) => /^[A-Z]/.test(k) && k !== "PageView").map(([k, v]) => [v, k]));

/** Engine conversion location <-> Marketing API destination_type (closest equivalents). */
const DESTINATION_TYPES: Record<string, string> = {
  WEBSITE: "WEBSITE",
  APP: "APP",
  WEBSITE_AND_APP: "WEBSITE",
  MESSAGING_APPS: "MESSAGING_MESSENGER_WHATSAPP",
  INSTANT_FORMS: "ON_AD",
  INSTANT_FORMS_AND_MESSENGER: "ON_AD",
  WEBSITE_AND_INSTANT_FORMS: "WEBSITE",
  CALLS: "PHONE_CALL",
  WEBSITE_AND_IN_STORE: "WEBSITE",
  ON_YOUR_AD: "ON_POST",
  FACEBOOK_PAGE: "ON_PAGE",
  INSTAGRAM_OR_FACEBOOK: "INSTAGRAM_PROFILE_AND_FACEBOOK_PAGE",
  NONE: "UNDEFINED",
};
const LOCATION_FROM_DESTINATION: Record<string, string> = {
  WEBSITE: "WEBSITE",
  APP: "APP",
  MESSENGER: "MESSAGING_APPS",
  WHATSAPP: "MESSAGING_APPS",
  INSTAGRAM_DIRECT: "MESSAGING_APPS",
  MESSAGING_MESSENGER_WHATSAPP: "MESSAGING_APPS",
  MESSAGING_INSTAGRAM_DIRECT_MESSENGER: "MESSAGING_APPS",
  MESSAGING_INSTAGRAM_DIRECT_MESSENGER_WHATSAPP: "MESSAGING_APPS",
  MESSAGING_INSTAGRAM_DIRECT_WHATSAPP: "MESSAGING_APPS",
  ON_AD: "INSTANT_FORMS",
  PHONE_CALL: "CALLS",
  ON_POST: "ON_YOUR_AD",
  ON_VIDEO: "ON_YOUR_AD",
  ON_EVENT: "ON_YOUR_AD",
  ON_PAGE: "FACEBOOK_PAGE",
  INSTAGRAM_PROFILE: "INSTAGRAM_OR_FACEBOOK",
  INSTAGRAM_PROFILE_AND_FACEBOOK_PAGE: "INSTAGRAM_OR_FACEBOOK",
  FACEBOOK: "FACEBOOK_PAGE",
  UNDEFINED: "NONE",
};
export const conversionLocationFromDestination = (d: string): string | undefined => LOCATION_FROM_DESTINATION[d];

export function attributionSpec(a: MetaAttributionSetting): Obj[] {
  const out: Obj[] = [{ event_type: "CLICK_THROUGH", window_days: a.clickThroughDays }];
  if (a.viewThroughDays) out.push({ event_type: "VIEW_THROUGH", window_days: a.viewThroughDays });
  if (a.engageThroughDays) out.push({ event_type: "ENGAGED_VIDEO_VIEW", window_days: a.engageThroughDays });
  return out;
}

export function attributionFromSpec(spec: unknown, base: MetaAttributionSetting): MetaAttributionSetting {
  if (!Array.isArray(spec)) throw invalidParam("(#100) attribution_spec must be an array like [{\"event_type\":\"CLICK_THROUGH\",\"window_days\":7}]");
  const out: MetaAttributionSetting = { ...base, clickThroughDays: 1, engageThroughDays: 0, viewThroughDays: 0 };
  for (const s of spec as Obj[]) {
    const days = Number(s.window_days);
    if (s.event_type === "CLICK_THROUGH") {
      if (days !== 1 && days !== 7) throw invalidParam("(#100) Invalid attribution_spec", "Invalid attribution window", "Click-through attribution can be 1 or 7 days. 28-day click is only available when you compare attribution settings in reporting.");
      out.clickThroughDays = days;
    } else if (s.event_type === "VIEW_THROUGH") {
      if (days !== 1 && days !== 0) throw invalidParam("(#100) Invalid attribution_spec", "Invalid attribution window", "View-through attribution can be 1 day or none (7-day and 28-day view were removed).");
      out.viewThroughDays = days as 0 | 1;
    } else if (s.event_type === "ENGAGED_VIDEO_VIEW") {
      out.engageThroughDays = days === 1 ? 1 : 0;
    } else throw invalidParam(`(#100) Invalid attribution_spec event_type ${String(s.event_type)}`);
  }
  return out;
}

const PLATFORM_POSITION_PARAMS: Record<string, string> = {
  facebook: "facebook_positions",
  instagram: "instagram_positions",
  audience_network: "audience_network_positions",
  messenger: "messenger_positions",
  threads: "threads_positions",
  whatsapp: "whatsapp_positions",
};

function geoOut(list: MetaGeoLocation[]): Obj | undefined {
  if (!list.length) return undefined;
  const out: Obj = {};
  const countries = list.filter((l) => l.type === "country").map((l) => l.countryCode);
  const regions = list.filter((l) => l.type === "region").map((l) => ({ key: l.key, name: l.name, country: l.countryCode }));
  const cities = list.filter((l) => l.type === "city").map((l) => ({ key: l.key.replace(/^city:/, ""), name: l.name, country: l.countryCode, ...(l.radius ? { radius: l.radius, distance_unit: l.radiusUnit ?? "mile" } : {}) }));
  const zips = list.filter((l) => l.type === "zip").map((l) => ({ key: `${l.countryCode}:${l.key.replace(/^zip:/, "")}`, name: l.name, country: l.countryCode }));
  const pins = list.filter((l) => l.type === "pin").map((l) => {
    const [lat, lng] = l.key.replace(/^pin:/, "").split(",").map(Number);
    return { latitude: lat, longitude: lng, radius: l.radius ?? 1, distance_unit: l.radiusUnit ?? "mile" };
  });
  if (countries.length) out.countries = countries;
  if (regions.length) out.regions = regions;
  if (cities.length) out.cities = cities;
  if (zips.length) out.zips = zips;
  if (pins.length) out.custom_locations = pins;
  return out;
}

export function targetingObject(a: MetaAudienceTargeting, p: MetaPlacementSettings): Obj {
  const geo = geoOut(a.locations.include) ?? {};
  geo.location_types = a.locations.locationType === "home_and_recent" ? ["home", "recent"] : [a.locations.locationType];
  const t: Obj = { geo_locations: geo, age_min: a.advantageAudience ? a.minAgeControl : a.ageMin, age_max: a.advantageAudience ? 65 : a.ageMax };
  const ex = geoOut(a.locations.exclude);
  if (ex) t.excluded_geo_locations = ex;
  if (a.gender !== "all") t.genders = [a.gender === "men" ? 1 : 2];
  if (a.languages.length) t.locales = a.languages;
  if (a.customAudienceIds.length) t.custom_audiences = a.customAudienceIds.map((id) => ({ id }));
  if (a.excludedCustomAudienceIds.length) t.excluded_custom_audiences = a.excludedCustomAudienceIds.map((id) => ({ id }));
  if (a.detailedTargeting.length)
    t.flexible_spec = a.detailedTargeting.map((group) => {
      const g: Obj = {};
      for (const item of group) ((g[item.type === "demographics" ? "life_events" : item.type] ??= []) as Obj[]).push({ id: item.id, name: item.name });
      return g;
    });
  if (a.advantageAudience) t.age_range = [a.ageMin, a.ageMax];
  t.targeting_automation = { advantage_audience: a.advantageAudience ? 1 : 0 };
  if (p.mode === "manual") {
    t.publisher_platforms = p.platforms;
    for (const plat of p.platforms) {
      const key = PLATFORM_POSITION_PARAMS[plat];
      if (!key) continue;
      const pos = p.positions.filter((x) => x.startsWith(`${plat}:`)).map((x) => x.split(":")[1]);
      if (pos.length) t[key] = pos;
    }
  }
  if (p.devices !== "all") t.device_platforms = [p.devices];
  else if (p.mode === "manual") t.device_platforms = ["mobile", "desktop"];
  if (p.mobileOs !== "all") t.user_os = [p.mobileOs === "ios" ? "iOS" : "Android"];
  return t;
}

function locationsFrom(geo: Obj | undefined, field: string): MetaGeoLocation[] {
  if (!geo) return [];
  const out: MetaGeoLocation[] = [];
  const find = (key: string) => ALL_LOCATIONS.find((l) => l.key === key || l.key === `city:${key}`);
  for (const c of (geo.countries as string[] | undefined) ?? []) {
    const loc = find(String(c).toUpperCase());
    if (!loc || loc.type !== "country") throw invalidParam(`(#100) Invalid parameter`, "Invalid location", `${field}.countries: '${c}' is not a country code Paperbid (simulated) supports.`, 1487756);
    out.push({ key: loc.key, name: loc.name, type: "country", countryCode: loc.countryCode, radius: null, radiusUnit: null });
  }
  for (const r of (geo.regions as Obj[] | undefined) ?? []) {
    const loc = find(String(r.key));
    if (!loc || loc.type !== "region") throw invalidParam(`(#100) Invalid parameter`, "Invalid location", `${field}.regions: '${String(r.key)}' is not a region key. Paperbid uses keys like "US-TX"; look them up with the targeting search (meta.locations.search).`, 1487756);
    out.push({ key: loc.key, name: loc.name, type: "region", countryCode: loc.countryCode, radius: null, radiusUnit: null });
  }
  for (const c of (geo.cities as Obj[] | undefined) ?? []) {
    const loc = find(String(c.key));
    if (!loc || loc.type !== "city") throw invalidParam(`(#100) Invalid parameter`, "Invalid location", `${field}.cities: '${String(c.key)}' is not a city key Paperbid (simulated) knows.`, 1487756);
    out.push({ key: loc.key, name: loc.name, type: "city", countryCode: loc.countryCode, radius: c.radius !== undefined ? Number(c.radius) : null, radiusUnit: c.radius !== undefined ? (c.distance_unit === "kilometer" ? "kilometer" : "mile") : null });
  }
  for (const z of (geo.zips as Obj[] | undefined) ?? []) {
    const [cc, code] = String(z.key).includes(":") ? String(z.key).split(":") : ["US", String(z.key)];
    out.push({ key: `zip:${code}`, name: code!, type: "zip", countryCode: cc!, radius: null, radiusUnit: null });
  }
  for (const p of (geo.custom_locations as Obj[] | undefined) ?? []) {
    out.push({ key: `pin:${Number(p.latitude)},${Number(p.longitude)}`, name: `(${Number(p.latitude).toFixed(4)}, ${Number(p.longitude).toFixed(4)})`, type: "pin", countryCode: "US", radius: Number(p.radius ?? 1), radiusUnit: p.distance_unit === "kilometer" ? "kilometer" : "mile" });
  }
  return out;
}

/** Graph `placement_soft_opt_out` (excluded positions allowed limited spend) from engine positions. */
export function softOptOutObject(positions: readonly string[] | undefined): Obj | undefined {
  if (!positions?.length) return undefined;
  const out: Obj = {};
  for (const [plat, key] of Object.entries(PLATFORM_POSITION_PARAMS)) {
    const pos = positions.filter((x) => x.startsWith(`${plat}:`)).map((x) => x.split(":")[1]);
    if (pos.length) out[key] = pos;
  }
  return out;
}

/** Graph `placement_soft_opt_out` -> engine positions ({facebook_positions: ["marketplace"], ...}). */
export function softOptOutFrom(v: unknown): MetaPlacementSettings["positions"] {
  if (v === null || v === undefined || v === "") return [];
  if (typeof v !== "object" || Array.isArray(v)) throw invalidParam("(#100) Invalid parameter", "Invalid placement_soft_opt_out", "placement_soft_opt_out must be an object such as {\"facebook_positions\": [\"marketplace\"]}.");
  const out: string[] = [];
  for (const [plat, key] of Object.entries(PLATFORM_POSITION_PARAMS)) {
    const listed = (v as Obj)[key];
    if (listed === undefined) continue;
    if (!Array.isArray(listed)) throw invalidParam("(#100) Invalid parameter", "Invalid placement_soft_opt_out", `${key} must be a list of positions.`);
    for (const pos of listed) {
      const k = `${plat}:${String(pos)}`;
      if (!(META_PLACEMENT_POSITIONS as readonly string[]).includes(k)) throw invalidParam("(#100) Invalid parameter", "Invalid placement", `${key}: '${String(pos)}' is not a valid position.`);
      out.push(k);
    }
  }
  return out as MetaPlacementSettings["positions"];
}

/** Graph `targeting` spec -> partial engine audience + placements. */
export function targetingFrom(t: Obj, base: { audience: MetaAudienceTargeting; placements: MetaPlacementSettings }): { audience: MetaAudienceTargeting; placements: MetaPlacementSettings } {
  if (!t || typeof t !== "object" || Array.isArray(t)) throw invalidParam("(#100) Param targeting must be a JSON object");
  const a: MetaAudienceTargeting = structuredClone(base.audience);
  const geo = t.geo_locations as Obj | undefined;
  if (!geo && !base.audience.locations.include.length) throw invalidParam("(#100) Invalid parameter", "Location required", "Your audience must include at least one location (targeting.geo_locations).", 1487079);
  if (geo) {
    a.locations.include = locationsFrom(geo, "geo_locations");
    if (!a.locations.include.length) throw invalidParam("(#100) Invalid parameter", "Location required", "Your audience must include at least one location (targeting.geo_locations).", 1487079);
    const types = geo.location_types as string[] | undefined;
    if (types?.length) a.locations.locationType = types.includes("home") && types.includes("recent") ? "home_and_recent" : types.includes("travel_in") ? "travel_in" : types.includes("home") ? "home" : "recent";
  }
  if (t.excluded_geo_locations) a.locations.exclude = locationsFrom(t.excluded_geo_locations as Obj, "excluded_geo_locations");
  const auto = t.targeting_automation as Obj | undefined;
  if (auto && auto.advantage_audience !== undefined) a.advantageAudience = Number(auto.advantage_audience) === 1;
  if (t.age_min !== undefined) {
    const v = Number(t.age_min);
    if (a.advantageAudience) a.minAgeControl = v;
    a.ageMin = v;
  }
  if (t.age_max !== undefined) a.ageMax = Number(t.age_max);
  if (Array.isArray(t.age_range) && t.age_range.length === 2) {
    a.ageMin = Number(t.age_range[0]);
    a.ageMax = Number(t.age_range[1]);
  }
  if (t.genders !== undefined) {
    const g = (t.genders as number[]).map(Number);
    a.gender = g.length === 1 ? (g[0] === 1 ? "men" : "women") : "all";
  }
  if (t.locales !== undefined) a.languages = (t.locales as number[]).map(Number);
  if (t.custom_audiences !== undefined) a.customAudienceIds = (t.custom_audiences as Obj[]).map((x) => String(typeof x === "object" ? x.id : x));
  if (t.excluded_custom_audiences !== undefined) a.excludedCustomAudienceIds = (t.excluded_custom_audiences as Obj[]).map((x) => String(typeof x === "object" ? x.id : x));
  if (t.flexible_spec !== undefined) {
    a.detailedTargeting = (t.flexible_spec as Obj[]).map((group) => {
      const items: MetaAudienceTargeting["detailedTargeting"][number] = [];
      for (const [k, v] of Object.entries(group)) {
        const type = k === "interests" ? "interests" : k === "behaviors" ? "behaviors" : "demographics";
        for (const x of (v as Obj[]) ?? []) items.push({ id: String(x.id), name: String(x.name ?? x.id), type });
      }
      return items;
    });
  }
  if (t.exclusions !== undefined) throw invalidParam("(#100) Invalid parameter", "Detailed targeting exclusions aren't available", "Detailed targeting exclusions can no longer be used in new or edited ad sets. Use custom audience exclusions instead.", 1870247);
  const p: MetaPlacementSettings = structuredClone(base.placements);
  const plats = t.publisher_platforms as string[] | undefined;
  if (plats !== undefined) {
    p.mode = "manual";
    p.platforms = plats.filter((x) => x in PLATFORM_POSITION_PARAMS) as MetaPlacementSettings["platforms"];
    const positions: string[] = [];
    for (const plat of p.platforms) {
      const listed = t[PLATFORM_POSITION_PARAMS[plat]!] as string[] | undefined;
      const all = META_PLACEMENT_POSITIONS.filter((x) => x.startsWith(`${plat}:`));
      if (!listed) positions.push(...all);
      else
        for (const pos of listed) {
          const key = `${plat}:${pos}`;
          if (!(META_PLACEMENT_POSITIONS as readonly string[]).includes(key)) throw invalidParam(`(#100) Invalid parameter`, "Invalid placement", `${PLATFORM_POSITION_PARAMS[plat]}: '${pos}' is not a valid position.`);
          positions.push(key);
        }
    }
    p.positions = positions as MetaPlacementSettings["positions"];
  }
  if (t.device_platforms !== undefined) {
    const d = t.device_platforms as string[];
    p.devices = d.includes("mobile") && d.includes("desktop") ? "all" : d.includes("desktop") ? "desktop" : "mobile";
  }
  if (t.user_os !== undefined) {
    const os = (t.user_os as string[]).join(",").toLowerCase();
    p.mobileOs = os.includes("ios") && !os.includes("android") ? "ios" : os.includes("android") && !os.includes("ios") ? "android" : "all";
  }
  return { audience: a, placements: p };
}

export function promotedObject(s: MetaAdSet): Obj | undefined {
  const ev = s.conversionEvent;
  const out: Obj = {};
  if (ev?.datasetId) out.pixel_id = ev.datasetId;
  if (ev) {
    if (ev.eventName === "custom_conversion" && ev.customConversionId) out.custom_conversion_id = ev.customConversionId;
    else out.custom_event_type = CUSTOM_EVENT_TYPES[ev.eventName] ?? "OTHER";
    if (ev.appId) {
      out.application_id = ev.appId;
      if (ev.eventName.startsWith("fb_mobile")) out.custom_event_type = CUSTOM_EVENT_TYPES[ev.eventName] ?? "OTHER";
    }
  }
  if (s.pageId && !ev) out.page_id = s.pageId;
  if (s.appId && !out.application_id) out.application_id = s.appId;
  if (s.productSetId) out.product_set_id = s.productSetId;
  return Object.keys(out).length ? out : undefined;
}

/** promoted_object -> conversionEvent / pageId / appId / productSetId fields. */
export function promotedFrom(po: Obj, state: SimState): Obj {
  const out: Obj = {};
  if (po.page_id) out.pageId = String(po.page_id);
  if (po.application_id) out.appId = String(po.application_id);
  if (po.product_set_id) out.productSetId = String(po.product_set_id);
  if (po.pixel_id || po.custom_event_type || po.custom_conversion_id) {
    let eventName: string;
    if (po.custom_conversion_id) eventName = "custom_conversion";
    else if (po.application_id && po.custom_event_type) eventName = Object.entries(CUSTOM_EVENT_TYPES).find(([k, v]) => k.startsWith("fb_mobile") && v === po.custom_event_type)?.[0] ?? "fb_mobile_purchase";
    else {
      const t = String(po.custom_event_type ?? "PURCHASE");
      const ev = EVENT_FROM_TYPE[t];
      if (!ev) throw invalidParam(`(#100) Invalid parameter`, "Invalid conversion event", `promoted_object.custom_event_type '${t}' isn't a standard event Paperbid (simulated) supports.`);
      eventName = ev;
    }
    if (po.pixel_id && !state.meta.datasets[String(po.pixel_id)]) throw invalidParam(`(#100) Invalid parameter`, "Invalid pixel", `promoted_object.pixel_id ${String(po.pixel_id)} isn't a dataset (pixel) this ad account can use.`);
    out.conversionEvent = { datasetId: po.pixel_id ? String(po.pixel_id) : null, appId: po.application_id ? String(po.application_id) : null, eventName, customConversionId: po.custom_conversion_id ? String(po.custom_conversion_id) : null };
  }
  return out;
}

export function adSetObject(state: SimState, s: MetaAdSet): Obj {
  const today = accountDate(state, s.accountId);
  const eff = computeDeliveryStatus(state, "adset", s.id);
  const L = s.learning;
  const learn = L.phase === "not_applicable" || L.phase === "not_started" ? undefined : { status: L.phase === "learning" ? "LEARNING" : L.phase === "success" ? "SUCCESS" : "FAIL", conversions: L.eventsSinceStart, last_sig_edit_ts: L.lastSignificantEditAt ? Math.floor(Date.parse(L.lastSignificantEditAt) / 1000) : undefined, attribution_windows: attributionSpec(s.attribution).map((x) => `${x.window_days}d_${x.event_type === "CLICK_THROUGH" ? "click" : x.event_type === "VIEW_THROUGH" ? "view" : "ev"}`) };
  return {
    id: s.id,
    account_id: actId(s.accountId),
    campaign_id: s.campaignId,
    name: s.name,
    status: s.status,
    configured_status: s.status,
    effective_status: eff?.effectiveStatus ?? s.status,
    daily_budget: s.budget?.type === "DAILY" ? toCents(s.budget.amount) : "0",
    lifetime_budget: s.budget?.type === "LIFETIME" ? toCents(s.budget.amount) : "0",
    budget_remaining: s.budget ? budgetRemaining(s.budget, s.delivery, today) : "0",
    bid_amount: s.bidAmount !== null ? Math.round(s.bidAmount * 100) : undefined,
    bid_strategy: s.bidStrategy ?? undefined,
    bid_constraints: s.roasGoal !== null ? { roas_average_floor: Math.round(s.roasGoal * 10_000) } : undefined,
    billing_event: s.billingEvent,
    optimization_goal: s.performanceGoal,
    destination_type: DESTINATION_TYPES[s.conversionLocation] ?? "UNDEFINED",
    promoted_object: promotedObject(s),
    targeting: targetingObject(s.audience, s.placements),
    placement_soft_opt_out: softOptOutObject(s.placements.limitedSpend),
    attribution_spec: attributionSpec(s.attribution),
    start_time: graphTime(s.schedule.startTime, accountZone(state, s.accountId)),
    end_time: graphTime(s.schedule.endTime, accountZone(state, s.accountId)),
    created_time: graphTime(s.createdAt, accountZone(state, s.accountId)),
    updated_time: graphTime(s.updatedAt, accountZone(state, s.accountId)),
    learning_stage_info: learn,
    frequency_control_specs: s.frequencyCap ? [{ event: "IMPRESSIONS", interval_days: s.frequencyCap.days, max_frequency: s.frequencyCap.impressions }] : undefined,
    daily_min_spend_target: s.spendLimits?.min !== null && s.spendLimits?.min !== undefined ? toCents(s.spendLimits.min) : undefined,
    daily_spend_cap: s.spendLimits?.max !== null && s.spendLimits?.max !== undefined ? toCents(s.spendLimits.max) : undefined,
    pacing_type: [s.dayparting.length ? "day_parting" : "standard"],
    adset_schedule: s.dayparting.length ? s.dayparting.map((d) => ({ start_minute: d.startMinute, end_minute: d.endMinute, days: d.days, timezone_type: "USER" })) : undefined,
    is_dynamic_creative: s.dynamicCreative,
    dsa_beneficiary: s.dsaBeneficiary ?? undefined,
    dsa_payor: s.dsaPayor ?? undefined,
    issues_info: issuesInfo(s.issues, "ad_set"),
    source_adset_id: s.duplicatedFrom ?? "0",
  };
}

// ---------------------------------------------------------------------------------------------
// Ad + creative
// ---------------------------------------------------------------------------------------------

export function adObject(state: SimState, a: MetaAd): Obj {
  const eff = computeDeliveryStatus(state, "ad", a.id);
  const rejected = a.review.status === "REJECTED" || a.review.reasons.length > 0;
  return {
    id: a.id,
    account_id: actId(a.accountId),
    campaign_id: a.campaignId,
    adset_id: a.adSetId,
    name: a.name,
    status: a.status,
    configured_status: a.status,
    effective_status: eff?.effectiveStatus ?? a.status,
    creative: a.creativeId ? { id: a.creativeId } : undefined,
    created_time: graphTime(a.createdAt, accountZone(state, a.accountId)),
    updated_time: graphTime(a.updatedAt, accountZone(state, a.accountId)),
    ad_review_feedback: rejected && a.review.reasons.length ? { global: Object.fromEntries(a.review.reasons.map((r) => [r.title, r.message])) } : undefined,
    tracking_specs: a.tracking.datasetId ? [{ "action.type": ["offsite_conversion"], fb_pixel: [a.tracking.datasetId] }] : undefined,
    issues_info: issuesInfo(a.issues, "ad"),
    source_ad_id: a.duplicatedFrom ?? "0",
    bid_type: "ABSOLUTE_OCPM",
    demolink_hash: undefined,
  };
}

function cta(spec: MetaCreativeSpec): Obj | undefined {
  if (spec.callToAction === "NO_BUTTON") return undefined;
  const value: Obj = {};
  if (spec.destination.url) value.link = spec.destination.url;
  if (spec.destination.leadFormId) value.lead_gen_form_id = spec.destination.leadFormId;
  if (spec.destination.appId) value.application = spec.destination.appId;
  return { type: spec.callToAction, ...(Object.keys(value).length ? { value } : {}) };
}

export function creativeStorySpec(state: SimState, spec: MetaCreativeSpec, identity: MetaAdCreative["identity"]): Obj | undefined {
  if (spec.existingPost) return undefined;
  const story: Obj = {};
  if (identity.pageId) story.page_id = identity.pageId;
  if (identity.instagramAccountId) story.instagram_user_id = identity.instagramAccountId;
  const first = spec.media[0];
  if (spec.format === "CAROUSEL" && spec.carousel) {
    story.link_data = {
      link: spec.destination.url ?? spec.carousel.cards[0]?.url,
      message: spec.primaryTexts[0],
      child_attachments: spec.carousel.cards.map((c) => ({ link: c.url, name: c.headline, description: c.description, ...(c.media.kind === "image" ? { image_hash: c.media.id } : { video_id: c.media.id }), ...(c.callToAction ? { call_to_action: { type: c.callToAction, value: { link: c.url } } } : {}) })),
      multi_share_optimized: spec.carousel.autoOrderByPerformance,
      multi_share_end_card: spec.carousel.endCard,
      call_to_action: cta(spec),
    };
  } else if (first?.kind === "video") {
    story.video_data = { video_id: first.id, image_hash: first.thumbnailImageHash ?? undefined, message: spec.primaryTexts[0], title: spec.headlines[0], link_description: spec.descriptions[0], call_to_action: cta(spec) };
  } else {
    story.link_data = { link: spec.destination.url ?? undefined, message: spec.primaryTexts[0], name: spec.headlines[0], description: spec.descriptions[0], image_hash: first?.id, caption: spec.destination.displayLink ?? undefined, call_to_action: cta(spec) };
  }
  void state;
  return story;
}

export function creativeObject(state: SimState, c: MetaAdCreative): Obj {
  const spec = c.spec;
  const first = spec.media[0];
  const img = first?.kind === "image" ? state.meta.images[first.id] : undefined;
  const multi = spec.primaryTexts.length > 1 || spec.headlines.length > 1 || spec.descriptions.length > 1 || spec.media.length > 1;
  const enh = Object.entries(spec.enhancements);
  return {
    id: c.id,
    account_id: actId(c.accountId),
    name: c.name,
    status: "ACTIVE",
    object_type: spec.existingPost ? "SHARE" : first?.kind === "video" ? "VIDEO" : spec.format === "CAROUSEL" ? "SHARE" : "SHARE",
    title: spec.headlines[0],
    body: spec.primaryTexts[0],
    image_hash: img?.hash,
    image_url: img?.src,
    thumbnail_url: img?.src ?? (first?.kind === "video" ? state.meta.videos[first.id]?.thumbnailSrc ?? undefined : undefined),
    video_id: first?.kind === "video" ? first.id : undefined,
    link_url: spec.destination.url ?? undefined,
    call_to_action_type: spec.callToAction,
    object_story_spec: creativeStorySpec(state, spec, c.identity),
    object_story_id: spec.existingPost?.postId,
    effective_object_story_id: spec.existingPost?.postId,
    instagram_user_id: c.identity.instagramAccountId ?? undefined,
    actor_id: c.identity.pageId ?? undefined,
    url_tags: undefined,
    asset_feed_spec: multi
      ? {
          bodies: spec.primaryTexts.map((text) => ({ text })),
          titles: spec.headlines.map((text) => ({ text })),
          descriptions: spec.descriptions.map((text) => ({ text })),
          images: spec.media.filter((m) => m.kind === "image").map((m) => ({ hash: m.id })),
          videos: spec.media.filter((m) => m.kind === "video").map((m) => ({ video_id: m.id })),
          link_urls: spec.destination.url ? [{ website_url: spec.destination.url, ...(spec.destination.displayLink ? { display_url: spec.destination.displayLink } : {}) }] : [],
          call_to_action_types: [spec.callToAction],
          ad_formats: [spec.format === "FLEXIBLE" ? "AUTOMATIC_FORMAT" : first?.kind === "video" ? "SINGLE_VIDEO" : "SINGLE_IMAGE"],
          optimization_type: "DEGREES_OF_FREEDOM",
        }
      : undefined,
    degrees_of_freedom_spec: enh.length ? { creative_features_spec: Object.fromEntries(enh.map(([k, v]) => [k, { enroll_status: v ? "OPT_IN" : "OPT_OUT" }])) } : undefined,
    multi_advertiser_ads_enroll_status: undefined,
    contextual_multi_ads: { enroll_status: spec.multiAdvertiserAds ? "OPT_IN" : "OPT_OUT" },
  };
}

/** Graph creative spec (object_story_spec / asset_feed_spec / creative_id / object_story_id) -> engine creative + identity. */
export function creativeFrom(state: SimState, accountId: string, input: Obj): { creative: Obj; identity?: Obj; urlParameters?: string } {
  if (input.creative_id !== undefined) {
    const c = state.meta.creatives[String(input.creative_id)];
    if (!c || c.accountId !== accountId) throw invalidParam(`(#100) Invalid parameter`, "Creative not found", `Creative ${String(input.creative_id)} doesn't exist in this ad account.`, 1487390);
    const spec = JSON.parse(JSON.stringify(c.spec)) as Obj;
    // The ad command's schema treats placementCustomizations as an exhaustive record; send it only when set.
    if (spec.placementCustomizations && !Object.keys(spec.placementCustomizations as Obj).length) delete spec.placementCustomizations;
    if (spec.enhancements) spec.enhancements = completeEnhancements(spec.enhancements as Obj);
    return { creative: spec, identity: { ...c.identity } };
  }
  const identity: Obj = {};
  const urlParameters = typeof input.url_tags === "string" ? input.url_tags : undefined;
  if (input.object_story_id !== undefined) {
    return { creative: { format: "EXISTING_POST", existingPost: { postId: String(input.object_story_id) } }, urlParameters };
  }
  const story = input.object_story_spec as Obj | undefined;
  const feed = input.asset_feed_spec as Obj | undefined;
  if (!story && !feed) throw invalidParam("(#100) Invalid parameter", "Creative spec required", "Pass creative={\"creative_id\":\"...\"} for an existing creative, or an inline object_story_spec / asset_feed_spec. Or create one first with POST /act_{id}/adcreatives.");
  if (story?.page_id) identity.pageId = String(story.page_id);
  const ig = story?.instagram_user_id ?? story?.instagram_actor_id;
  if (ig) identity.instagramAccountId = String(ig);
  const creative: Obj = { primaryTexts: [], headlines: [], descriptions: [] };
  const destination: Obj = { type: "WEBSITE" };
  const applyCta = (c: Obj | undefined) => {
    if (!c) return;
    creative.callToAction = String(c.type);
    const v = (c.value ?? {}) as Obj;
    if (v.link) destination.url = String(v.link);
    if (v.lead_gen_form_id) {
      destination.type = "INSTANT_FORM";
      destination.leadFormId = String(v.lead_gen_form_id);
    }
    if (c.type === "CALL_NOW") destination.type = "PHONE_CALL";
    if (c.type === "MESSAGE_PAGE") destination.type = "MESSENGER";
    if (c.type === "WHATSAPP_MESSAGE") destination.type = "WHATSAPP";
    if (c.type === "INSTAGRAM_MESSAGE") destination.type = "INSTAGRAM_DIRECT";
  };
  const ld = story?.link_data as Obj | undefined;
  const vd = story?.video_data as Obj | undefined;
  if (ld) {
    if (ld.link) destination.url = String(ld.link);
    if (ld.caption) destination.displayLink = String(ld.caption);
    if (ld.message) (creative.primaryTexts as string[]).push(String(ld.message));
    if (ld.name) (creative.headlines as string[]).push(String(ld.name));
    if (ld.description) (creative.descriptions as string[]).push(String(ld.description));
    applyCta(ld.call_to_action as Obj | undefined);
    const children = ld.child_attachments as Obj[] | undefined;
    if (children?.length) {
      creative.format = "CAROUSEL";
      creative.media = [];
      creative.carousel = {
        cards: children.map((ch, i) => ({
          id: `card_${i + 1}`,
          media: ch.video_id ? { kind: "video", id: String(ch.video_id) } : { kind: "image", id: String(ch.image_hash ?? "") },
          headline: String(ch.name ?? ""),
          description: String(ch.description ?? ""),
          url: String(ch.link ?? ld.link ?? ""),
          callToAction: (ch.call_to_action as Obj | undefined)?.type ?? null,
        })),
        autoOrderByPerformance: ld.multi_share_optimized !== false,
        endCard: ld.multi_share_end_card !== false,
      };
    } else {
      creative.format = "SINGLE_IMAGE";
      creative.media = ld.image_hash ? [{ kind: "image", id: String(ld.image_hash) }] : [];
    }
  } else if (vd) {
    creative.format = "SINGLE_VIDEO";
    creative.media = [{ kind: "video", id: String(vd.video_id ?? ""), ...(vd.image_hash ? { thumbnailImageHash: String(vd.image_hash) } : {}) }];
    if (vd.message) (creative.primaryTexts as string[]).push(String(vd.message));
    if (vd.title) (creative.headlines as string[]).push(String(vd.title));
    if (vd.link_description) (creative.descriptions as string[]).push(String(vd.link_description));
    applyCta(vd.call_to_action as Obj | undefined);
  }
  if (feed) {
    const texts = (k: string) => ((feed[k] as Obj[] | undefined) ?? []).map((x) => String(x.text ?? "")).filter(Boolean);
    if (texts("bodies").length) creative.primaryTexts = texts("bodies").slice(0, 5);
    if (texts("titles").length) creative.headlines = texts("titles").slice(0, 5);
    if (texts("descriptions").length) creative.descriptions = texts("descriptions").slice(0, 5);
    const media = [
      ...((feed.images as Obj[] | undefined) ?? []).map((x) => ({ kind: "image", id: String(x.hash) })),
      ...((feed.videos as Obj[] | undefined) ?? []).map((x) => ({ kind: "video", id: String(x.video_id) })),
    ];
    if (media.length) {
      creative.media = media;
      creative.format = media.length > 1 ? "FLEXIBLE" : media[0]!.kind === "video" ? "SINGLE_VIDEO" : "SINGLE_IMAGE";
    }
    const link = ((feed.link_urls as Obj[] | undefined) ?? [])[0];
    if (link?.website_url) destination.url = String(link.website_url);
    if (link?.display_url) destination.displayLink = String(link.display_url);
    const ctas = feed.call_to_action_types as string[] | undefined;
    if (ctas?.length) creative.callToAction = ctas[0];
  }
  const dof = ((input.degrees_of_freedom_spec as Obj | undefined)?.creative_features_spec ?? undefined) as Obj | undefined;
  if (dof) {
    const enh: Obj = {};
    for (const [k, v] of Object.entries(dof)) {
      if (k === "standard_enhancements") throw invalidParam("(#100) Invalid parameter", "Standard enhancements is no longer available", "The standard_enhancements bundle was deprecated. Opt in to individual creative features instead (Marketing API v22.0 and later).", 3858504);
      enh[k] = (v as Obj)?.enroll_status === "OPT_IN";
    }
    creative.enhancements = completeEnhancements(enh);
  }
  creative.destination = destination;
  return { creative, identity: Object.keys(identity).length ? identity : undefined, urlParameters };
}

/** The ad command's schema needs every enhancement key; unspecified ones keep Meta's default. */
function completeEnhancements(partial: Obj): Obj {
  const out: Obj = {};
  for (const e of CREATIVE_ENHANCEMENTS) out[e.id] = typeof partial[e.id] === "boolean" ? partial[e.id] : e.defaultOn;
  for (const k of Object.keys(partial)) if (!(k in out)) throw invalidParam(`(#100) Invalid parameter`, "Unknown creative feature", `degrees_of_freedom_spec.creative_features_spec: '${k}' isn't a creative feature Paperbid (simulated) supports. Supported: ${CREATIVE_ENHANCEMENTS.map((x) => x.id).join(", ")}.`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Misc objects
// ---------------------------------------------------------------------------------------------

export function imageObject(state: SimState, hashId: string): Obj | undefined {
  const i = state.meta.images[hashId];
  if (!i) return undefined;
  return { id: `${actId(i.accountId)}:${i.hash}`, account_id: actId(i.accountId), hash: i.hash, name: i.name, url: i.src, permalink_url: i.src, width: i.width, height: i.height, original_width: i.width, original_height: i.height, status: "ACTIVE", created_time: graphTime(i.createdAt, accountZone(state, i.accountId)), updated_time: graphTime(i.createdAt, accountZone(state, i.accountId)) };
}

export function videoObject(state: SimState, id: string): Obj | undefined {
  const v = state.meta.videos[id];
  if (!v) return undefined;
  return { id: v.id, title: v.title, source: v.src, picture: v.thumbnailSrc ?? undefined, length: v.durationSec, status: { video_status: v.status === "ready" ? "ready" : v.status === "error" ? "error" : "processing" }, created_time: graphTime(v.createdAt), updated_time: graphTime(v.createdAt) };
}

export function customAudienceObject(state: SimState, id: string): Obj | undefined {
  const a = state.meta.customAudiences[id];
  if (!a || a.status === "deleted") return undefined;
  const code = { populating: 300, ready: 200, too_small: 300, expiring: 400, error: 400, deleted: 471 }[a.status] ?? 200;
  return {
    id: a.id,
    account_id: actId(a.accountId),
    name: a.name,
    description: a.description,
    subtype: a.type === "lookalike" ? "LOOKALIKE" : a.source === "CUSTOMER_LIST" ? "CUSTOM" : a.source === "WEBSITE" ? "WEBSITE" : "ENGAGEMENT",
    approximate_count_lower_bound: a.size?.lower ?? -1,
    approximate_count_upper_bound: a.size?.upper ?? -1,
    operation_status: { code, description: a.status === "ready" ? "Normal" : a.status === "populating" ? "Your audience is being populated." : a.status === "too_small" ? "This audience is too small." : "This audience isn't ready." },
    delivery_status: { code: a.status === "ready" ? 200 : 300, description: a.status === "ready" ? "This audience is ready for use." : "This audience isn't ready for use yet." },
    retention_days: a.rule?.retentionDays ?? undefined,
    // New lookalikes have no country (they use each ad set's locations), so `country` is only sent for legacy ones.
    lookalike_spec: a.lookalike ? { origin: [{ id: a.lookalike.sourceAudienceId }], ...(a.lookalike.countries.length ? { country: a.lookalike.countries.join(",") } : {}), ratio: a.lookalike.endPercent / 100, starting_ratio: a.lookalike.startPercent / 100 } : undefined,
    time_created: Math.floor(Date.parse(a.createdAt) / 1000),
    time_updated: Math.floor(Date.parse(a.updatedAt) / 1000),
  };
}

export function pageObject(state: SimState, id: string): Obj | undefined {
  const p = state.meta.pages[id];
  if (!p) return undefined;
  return { id: p.id, name: p.name, username: p.username ?? undefined, category: p.category, followers_count: p.followers, fan_count: p.likes, link: p.website ?? undefined, is_published: true };
}

export function businessObject(state: SimState, id: string): Obj | undefined {
  const b = state.meta.businesses[id];
  if (!b) return undefined;
  return { id: b.id, name: b.name, verification_status: b.verificationStatus, created_time: graphTime(b.createdAt), primary_page: b.primaryPageId ? { id: b.primaryPageId } : undefined };
}

export function datasetObject(state: SimState, id: string): Obj | undefined {
  const d = state.meta.datasets[id];
  if (!d) return undefined;
  return { id: d.id, name: d.name, creation_time: graphTime(d.createdAt), last_fired_time: graphTime(d.lastReceivedAt), is_unavailable: false, owner_business: { id: d.businessId } };
}

/** Params helper: drop undefined values (Graph omits unset fields). */
export function clean(o: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out;
}

export type { Params };
