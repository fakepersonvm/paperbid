// OWNER: google-delivery. Campaign context derived from configuration: brand profile, conversion measurement setup
// (goals, primary/secondary actions, tracking health), targeting factors (locations, languages, devices, ad schedule)
// and serving eligibility of ad groups / ads / asset groups.

import type { ISODate } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import { asFullBrand } from "../../market/build.ts";
import { completeBrand } from "../../market/complete.ts";
import type { Brand, FullBrand } from "../../market/types.ts";
import { CONVERSION_SOURCES, ENHANCED_CONVERSIONS, CONSENT_MODE } from "../spec/conversions.ts";
import { GEO_TARGETS } from "../spec/targeting.ts";
import type {
  Device,
  GoogleAd,
  GoogleAdGroup,
  GoogleAssetGroup,
  GoogleCampaign,
  GoogleConversionAction,
  GoogleConversionCategory,
  GoogleCustomer,
  GoogleCriterionTarget,
  GooglePolicySummary,
} from "../types.ts";
import { DEVICE_MIX } from "./constants.ts";
import { DOW_NAMES, clamp, unit } from "./util.ts";

const brandCache = new Map<string, FullBrand>();

/** The brand behind an ad account, completed with vertical defaults when profiles are missing. */
export function brandOf(state: SimState, accountId: string): FullBrand | null {
  const acct = state.accounts[accountId];
  const b = acct ? state.brands[acct.brandId] : undefined;
  if (!b) return null;
  return fullBrand(b);
}

export function fullBrand(b: Brand): FullBrand {
  try {
    return asFullBrand(b);
  } catch {
    const key = `${b.id}|${b.name}|${b.vertical}|${b.aov}`;
    let fb = brandCache.get(key);
    if (!fb) {
      fb = completeBrand(b);
      brandCache.set(key, fb);
    }
    return fb;
  }
}

export const isLocalBrand = (b: FullBrand): boolean => b.businessModel === "local_service" || b.businessModel === "local_venue";

// ---------------------------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------------------------

export interface ConvActionModel {
  id: string;
  name: string;
  category: GoogleConversionCategory;
  primary: boolean;
  /** Conversions per primary-funnel conversion (e.g. add to cart = 4x purchases). */
  rate: number;
  /** Average value per conversion. */
  value: number;
  /** Share of true conversions this action records (tag coverage, cookies, consent, window). */
  observed: number;
  lastClick: boolean;
  windowDays: number;
}

export interface ConvSetup {
  actions: ConvActionModel[];
  /** At least one primary action in the campaign's goals that can record. */
  biddable: boolean;
  /** Any primary action exists in goals (even if not recording yet). */
  hasPrimary: boolean;
  /** Primary-conversion value per primary conversion (for value bidding), and conversions-per-primary sum. */
  primaryRate: number;
  primaryValue: number;
  /** Expected recorded primary conversions per true primary-funnel conversion. */
  primaryObserved: number;
}

function stepRate(brand: FullBrand, cat: GoogleConversionCategory): number | null {
  const steps = brand.funnel.steps;
  const primary = steps.at(-1)?.rate || 1;
  const s = steps.filter((x) => x.googleCategory === cat).at(-1);
  if (s) return s.rate / primary;
  switch (cat) {
    case "PHONE_CALL_LEAD":
      return brand.funnel.callShare > 0 ? brand.funnel.callShare / Math.max(0.05, 1 - brand.funnel.callShare) : 0.04;
    case "QUALIFIED_LEAD":
    case "CONVERTED_LEAD":
      return brand.funnel.downstream?.rateOfPrimary ?? 0.3;
    case "PURCHASE":
    case "SUBMIT_LEAD_FORM":
    case "CONTACT":
    case "REQUEST_QUOTE":
    case "BOOK_APPOINTMENT":
    case "SIGNUP":
    case "SUBSCRIBE_PAID":
    case "DOWNLOAD":
      return 1;
    case "PAGE_VIEW":
      return 40;
    case "ENGAGEMENT":
    case "OUTBOUND_CLICK":
      return 6;
    case "GET_DIRECTIONS":
      return 0.5;
    default:
      return 0.6;
  }
}

/** Share of conversions that fall beyond the click-through window (lost). */
function beyondWindow(brand: FullBrand, days: number): number {
  const by = brand.conversionLag.byDay;
  let lost = 0;
  for (let d = days; d < by.length; d++) lost += by[d] ?? 0;
  return clamp(lost, 0, 1);
}

/** Recording health of a conversion action (tag, coverage, consent, enhanced conversions). */
export function actionObservedShare(state: SimState, customer: GoogleCustomer, a: GoogleConversionAction, campaign: GoogleCampaign | null): number {
  if (a.status !== "ENABLED") return 0;
  const src = CONVERSION_SOURCES[a.source];
  let share = 1;
  if (src?.needsTag) {
    if (!customer.googleTag.installed) return 0;
    const cov = customer.googleTag.coverage > 0 ? customer.googleTag.coverage : 0.9;
    share *= 0.55 + 0.45 * clamp(cov, 0, 1);
    // Cookie / browser privacy loss, partly recovered by enhanced conversions.
    const ec = a.enhancedConversions && (customer.settings.enhancedConversions.web || customer.settings.enhancedConversions.leads);
    const ecRec = (ENHANCED_CONVERSIONS.recoveredConversionShare[0] + ENHANCED_CONVERSIONS.recoveredConversionShare[1]) / 2;
    share *= ec ? Math.min(1, 0.88 + ecRec) : 0.88;
  } else if (a.source.startsWith("GOOGLE_ANALYTICS_4")) {
    share *= 0.84;
  } else if (a.source === "UPLOAD_CLICKS" || a.source === "UPLOAD_CALLS") {
    // Offline imports are uploaded by the advertiser (google.conversions.upload); delivery doesn't auto-record them.
    return 0;
  } else if (a.source === "STORE_VISITS" || a.source === "STORE_SALES") {
    return 0;
  }
  // Consent mode: only EEA/UK traffic is affected (targeted locations).
  if (campaign) {
    const eea = eeaShare(state, campaign);
    if (eea > 0) {
      const cm = customer.settings.consentMode;
      const granted = cm.consentRate;
      const recovered = cm.status === "ADVANCED" ? CONSENT_MODE.advancedModeledRecovery : cm.status === "BASIC" ? 0 : 0;
      const observedEea = cm.status === "NOT_SET_UP" ? CONSENT_MODE.observedShareWithoutConsent : granted + (1 - granted) * recovered;
      share *= 1 - eea + eea * observedEea;
    }
  }
  return clamp(share, 0, 1);
}

function eeaShare(state: SimState, c: GoogleCampaign): number {
  let eu = 0;
  let total = 0;
  for (const cc of Object.values(state.google.campaignCriteria)) {
    if (cc.campaignId !== c.id || cc.negative || cc.status === "REMOVED" || cc.target.kind !== "LOCATION") continue;
    const geo = GEO_TARGETS.find((g) => g.id === (cc.target as { geoTargetConstantId: number }).geoTargetConstantId);
    const w = geo?.populationWeight ?? 0.05;
    total += w;
    if (geo && (geo.countryCode === "DE" || geo.countryCode === "GB")) eu += w;
  }
  return total ? eu / total : 0;
}

/** Goals used by a campaign: (category, origin) pairs, or a custom goal's action ids. */
function campaignGoalFilter(state: SimState, customer: GoogleCustomer, c: GoogleCampaign): (a: GoogleConversionAction) => boolean {
  const cg = c.conversionGoals;
  if (cg.customGoalId) {
    const goal = state.google.customConversionGoals[cg.customGoalId];
    const ids = new Set(goal?.status === "ENABLED" ? goal.conversionActionIds : []);
    return (a) => ids.has(a.id);
  }
  const goals = (cg.useAccountDefault ? customer.conversionGoals : cg.goals).filter((g) => g.biddable);
  return (a) => a.primaryForGoal && goals.some((g) => g.category === a.category && g.origin === a.origin);
}

export function conversionSetup(state: SimState, customer: GoogleCustomer, c: GoogleCampaign, brand: FullBrand): ConvSetup {
  const inGoals = campaignGoalFilter(state, customer, c);
  const actions: ConvActionModel[] = [];
  for (const a of Object.values(state.google.conversionActions)) {
    if (a.customerId !== customer.id || a.status !== "ENABLED") continue;
    // App campaigns optimise for their selected in-app actions; installs are always tracked via the store.
    const primary = inGoals(a);
    const rate = stepRate(brand, a.category) ?? 0;
    const repeat = a.countingType === "MANY_PER_CLICK" && (a.category === "PURCHASE" || a.category === "PAGE_VIEW") ? 1 + brand.economics.repeatRate * 0.12 : 1;
    const value =
      a.value.mode === "NO_VALUE"
        ? 0
        : a.value.mode === "SAME_VALUE" || a.value.alwaysUseDefault
          ? a.value.defaultValue
          : a.category === "PURCHASE" || a.category === "SUBSCRIBE_PAID"
            ? brand.economics.aov
            : (brand.economics.leadValue ?? a.value.defaultValue);
    const observed = actionObservedShare(state, customer, a, c) * (1 - beyondWindow(brand, a.clickThroughLookbackWindowDays));
    actions.push({ id: a.id, name: a.name, category: a.category, primary, rate: rate * repeat, value, observed, lastClick: a.attributionModel === "LAST_CLICK", windowDays: a.clickThroughLookbackWindowDays });
  }
  actions.sort((x, y) => (x.id < y.id ? -1 : 1));
  const prim = actions.filter((a) => a.primary);
  const primaryRate = prim.reduce((s, a) => s + a.rate, 0);
  const primaryObserved = prim.reduce((s, a) => s + a.rate * a.observed, 0);
  const primaryValue = primaryRate ? prim.reduce((s, a) => s + a.rate * a.value, 0) / primaryRate : 0;
  return { actions, hasPrimary: prim.length > 0, biddable: primaryObserved > 0, primaryRate, primaryValue, primaryObserved };
}

// ---------------------------------------------------------------------------------------------
// Targeting
// ---------------------------------------------------------------------------------------------

export interface TargetingCtx {
  /** Share of the brand's keyword-planner demand the location targeting reaches. */
  geo: number;
  /** Extra low-intent traffic from "Presence or interest" (share of geo demand). */
  interest: number;
  /** Conversion-rate factor from out-of-area and interest traffic (local businesses targeting beyond their area). */
  cvrGeo: number;
  lang: number;
  /** Device volume share (0 if excluded) and bid modifier. */
  device: Record<Device, { share: number; mod: number }>;
  /** Ad schedule: [dow][hour] -> fraction of the hour scheduled and bid modifier; null = all hours. */
  schedule: Array<Array<{ f: number; mod: number }>> | null;
  /** Number of scheduled days this month (for the monthly charge limit), null = every day. */
  scheduledDaysPerWeek: number;
  locationIds: number[];
}

/** Out-of-area traffic for local businesses (sim model): extra demand as a share of the local market, its relative
 * conversion rate, and "Presence or interest" traffic for local businesses. */
const OUTSIDE_TRAFFIC = { allCountries: 0.9, country: 0.8, state: 0.35, radiusMiles: 15, radiusMax: 0.6, cvr: 0.05, interestLocal: 0.12, interestCvr: 0.25 } as const;

function geoById(id: number) {
  return GEO_TARGETS.find((g) => g.id === id);
}

export function locationCoverage(locId: number, brandLoc: number, local: boolean): number {
  if (locId === brandLoc) return 1;
  const loc = geoById(locId);
  const b = geoById(brandLoc);
  if (!loc) return local ? 0.02 : 0.03;
  if (!b) {
    // Brand location not in our subset (e.g. a metro): a containing country/state covers it.
    if (loc.type === "Country" && loc.countryCode === "US") return 1;
    if (loc.type === "State") return local ? 0.6 : loc.populationWeight;
    return local ? 0.05 : loc.populationWeight;
  }
  if (loc.type === "Country" && b.countryCode === loc.countryCode) return 1;
  if (b.type === "Country") {
    if (loc.countryCode === b.countryCode) return clamp(loc.populationWeight / b.populationWeight, 0, 1);
    return local ? 0.01 : loc.populationWeight * 0.25;
  }
  // Local brand: a state containing the city covers it; other places barely search for a local business.
  if (loc.type === "State" && b.canonicalName.endsWith(loc.canonicalName)) return 1;
  return local ? 0.02 : loc.populationWeight;
}

export function targetingCtx(state: SimState, c: GoogleCampaign, brand: FullBrand): TargetingCtx {
  const local = isLocalBrand(brand);
  const brandLoc = brand.google.locationCode;
  const crit = Object.values(state.google.campaignCriteria).filter((x) => x.campaignId === c.id && x.status !== "REMOVED");
  let geo = 0;
  // Local businesses: the keyword universe is the local market's demand. Targeting a whole state, the country or
  // every country also reaches people elsewhere searching the same generic terms ("tacos", "plumber"), who can't
  // become customers: extra traffic at a tiny conversion rate (sim model of why Google recommends targeting your
  // service area with "Presence", https://support.google.com/google-ads/answer/1722043).
  let outside = 0;
  let anyLoc = false;
  const locationIds: number[] = [];
  for (const x of crit) {
    if (x.negative) continue;
    if (x.target.kind === "LOCATION") {
      anyLoc = true;
      locationIds.push(x.target.geoTargetConstantId);
      const cov = locationCoverage(x.target.geoTargetConstantId, brandLoc, local);
      geo += cov;
      if (local && cov >= 1 && x.target.geoTargetConstantId !== brandLoc) outside += geoById(x.target.geoTargetConstantId)?.type === "State" ? OUTSIDE_TRAFFIC.state : OUTSIDE_TRAFFIC.country;
    } else if (x.target.kind === "PROXIMITY") {
      anyLoc = true;
      const miles = x.target.radiusUnits === "KILOMETERS" ? x.target.radius * 0.621 : x.target.radius;
      geo += local ? clamp(miles / 20, 0.05, 1) : clamp((miles * miles) / 3_000_000, 0.0005, 0.2);
      if (local && miles > OUTSIDE_TRAFFIC.radiusMiles) outside += Math.min(OUTSIDE_TRAFFIC.radiusMax, (miles - OUTSIDE_TRAFFIC.radiusMiles) / 50);
    }
  }
  if (!anyLoc) {
    geo = local ? 1 : 1.12; // "All countries and territories" adds a little (mostly low-value) traffic.
    if (local) outside = OUTSIDE_TRAFFIC.allCountries;
  }
  geo = Math.min(geo, 1.4);
  for (const x of crit) {
    if (!x.negative || x.target.kind !== "LOCATION") continue;
    geo -= locationCoverage(x.target.geoTargetConstantId, brandLoc, local) * 0.95;
  }
  geo = Math.max(0, geo);
  const reach = Math.min(1, geo);
  const cvrOutside = reach + outside > 0 ? (reach + outside * OUTSIDE_TRAFFIC.cvr) / (reach + outside) : 1;
  geo = geo > 0 ? geo + outside : 0;
  const interest = c.geoTargetTypeSetting.positiveGeoTargetType === "PRESENCE_OR_INTEREST" ? (local ? OUTSIDE_TRAFFIC.interestLocal : 0.06) : 0;
  const cvrGeo = cvrOutside * ((1 + interest * OUTSIDE_TRAFFIC.interestCvr) / (1 + interest));
  const langs = crit.filter((x) => !x.negative && x.target.kind === "LANGUAGE").map((x) => (x.target as { languageConstantId: number }).languageConstantId);
  const lang = langs.length === 0 || langs.includes(1000) ? 1 : langs.includes(1003) ? 0.12 : 0.04;
  const mix = brand.businessModel === "saas" ? DEVICE_MIX.b2b : local ? DEVICE_MIX.local : DEVICE_MIX.search;
  const device: TargetingCtx["device"] = {
    MOBILE: { share: mix.MOBILE, mod: 1 },
    DESKTOP: { share: mix.DESKTOP, mod: 1 },
    TABLET: { share: mix.TABLET, mod: 1 },
    CONNECTED_TV: { share: 0, mod: 1 },
  };
  for (const x of crit) {
    if (x.target.kind !== "DEVICE") continue;
    const m = x.bidModifier ?? 1;
    device[x.target.device].mod = m;
    if (m === 0) device[x.target.device].share = 0;
  }
  if (c.performanceMax && c.performanceMax.devices.length) {
    for (const d of ["MOBILE", "DESKTOP", "TABLET"] as Device[]) if (!c.performanceMax.devices.includes(d)) device[d].share = 0;
  }
  const sched = crit.filter((x) => !x.negative && x.target.kind === "AD_SCHEDULE");
  let schedule: TargetingCtx["schedule"] = null;
  let scheduledDaysPerWeek = 7;
  if (sched.length) {
    schedule = DOW_NAMES.map(() => Array.from({ length: 24 }, () => ({ f: 0, mod: 1 })));
    const days = new Set<string>();
    for (const x of sched) {
      const t = x.target as Extract<GoogleCriterionTarget, { kind: "AD_SCHEDULE" }>;
      const di = DOW_NAMES.indexOf(t.dayOfWeek);
      if (di < 0) continue;
      days.add(t.dayOfWeek);
      const start = t.startHour + t.startMinute / 60;
      const end = t.endHour + t.endMinute / 60;
      for (let h = 0; h < 24; h++) {
        const ov = Math.max(0, Math.min(end, h + 1) - Math.max(start, h));
        if (ov > 0) {
          const slot = schedule[di]![h]!;
          slot.f = Math.min(1, slot.f + ov);
          slot.mod = x.bidModifier ?? 1;
        }
      }
    }
    scheduledDaysPerWeek = days.size;
  }
  return { geo, interest, cvrGeo, lang, device, schedule, scheduledDaysPerWeek, locationIds };
}

/** Hourly schedule factor (fraction of the hour the ad schedule allows) and bid modifier. */
export function scheduleAt(t: TargetingCtx, dow: number, hour: number): { f: number; mod: number } {
  if (!t.schedule) return { f: 1, mod: 1 };
  return t.schedule[dow]![hour]!;
}

// ---------------------------------------------------------------------------------------------
// Serving eligibility
// ---------------------------------------------------------------------------------------------

/** Can an entity with this policy summary serve now? Under-review entities don't serve unless "Eligible (may serve)". */
export function policyServes(p: GooglePolicySummary | null | undefined): boolean {
  if (!p) return true;
  if (p.approvalStatus === "DISAPPROVED") return false;
  if (p.approvalStatus === "APPROVED" || p.approvalStatus === "APPROVED_LIMITED" || p.approvalStatus === "AREA_OF_INTEREST_ONLY") return true;
  return p.reviewStatus === "ELIGIBLE_MAY_SERVE";
}

/** Limited approvals serve to fewer people (restricted categories / trademark): reach multiplier. */
export function policyReach(p: GooglePolicySummary | null | undefined): number {
  if (!p) return 1;
  if (p.approvalStatus === "APPROVED_LIMITED") return 0.65;
  if (p.approvalStatus === "AREA_OF_INTEREST_ONLY") return 0.4;
  return 1;
}

export const TEXT_AD_TYPES = new Set(["RESPONSIVE_SEARCH_AD", "EXPANDED_TEXT_AD", "DYNAMIC_SEARCH_AD"]);

export function servingAds(state: SimState, g: GoogleAdGroup, types?: Set<string>): GoogleAd[] {
  const out: GoogleAd[] = [];
  for (const a of Object.values(state.google.ads)) {
    if (a.adGroupId !== g.id || a.status !== "ENABLED") continue;
    if (types && !types.has(a.type)) continue;
    if (!policyServes(a.policy)) continue;
    out.push(a);
  }
  return out.sort((x, y) => (x.id < y.id ? -1 : 1));
}

/** Asset group serves when enabled and its linked assets aren't mostly disapproved/under review. */
export function assetGroupServes(state: SimState, ag: GoogleAssetGroup): boolean {
  if (ag.status !== "ENABLED") return false;
  let total = 0;
  let ok = 0;
  for (const l of Object.values(state.google.assetLinks)) {
    if (l.level !== "ASSET_GROUP" || l.ownerId !== ag.id || l.status !== "ENABLED") continue;
    const a = state.google.assets[l.assetId];
    if (!a) continue;
    total++;
    if (policyServes(a.policy)) ok++;
  }
  // Feed-only asset groups (no assets) can serve Shopping inventory.
  return total === 0 || ok / total >= 0.5;
}

export function inFlight(c: GoogleCampaign, date: ISODate): boolean {
  return date >= c.startDate && (c.endDate === null || date <= c.endDate);
}

/** Deterministic per-entity noise in [-1, 1). */
export const noise = (...k: Array<string | number>): number => unit(...k) * 2 - 1;
