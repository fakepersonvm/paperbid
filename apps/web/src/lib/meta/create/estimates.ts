// OWNER: meta ui-create. "Audience definition" and "Estimated daily results" for the ad set editor.
// Prefers the delivery team's queries (meta.estimate.audience / meta.estimate.dailyResults) and falls
// back to the market model (estimateMetaAudience + brand Meta baselines) while those queries are not
// registered, so the gauge always works. Ads Manager notes: estimates "aren't designed to match
// population or census data" and daily results show ranges or "Not available" when there's too little
// data (https://www.facebook.com/business/help/1665333080167380, verified 2026-11).

import type { SimState } from "@paperbid/engine";
import { safeQuery } from "./query.ts";
import {
  adSetResultLabel,
  asFullBrand,
  estimateMetaAudience,
  findLocation,
  PERFORMANCE_GOALS,
  type MetaAudienceTargeting,
  type MetaCampaignEditable,
  type MetaAdSetEditable,
  type MetaSpecialAdCategory,
  type MetaPlacementSettings,
} from "./engine.ts";

export type Breadth = "too_narrow" | "specific" | "defined" | "broad";

export interface AudienceEstimateView {
  lower: number;
  upper: number;
  breadth: Breadth;
  warnings: string[];
  source: "delivery" | "market";
}

interface DeliveryAudienceEstimate {
  lower?: number;
  upper?: number;
  breadth?: string;
  status?: string;
  warnings?: string[];
}

const BREADTHS: Breadth[] = ["too_narrow", "specific", "defined", "broad"];

function cityFactor(radius: number | null, unit: "mile" | "kilometer" | null): number {
  const miles = radius === null ? 10 : unit === "kilometer" ? radius / 1.609 : radius;
  return Math.min(2.6, 0.55 + miles / 22);
}

export function estimateAudience(
  state: SimState | null,
  accountId: string,
  targeting: MetaAudienceTargeting,
  specialAdCategories: MetaSpecialAdCategory[] = [],
  placements?: MetaPlacementSettings,
): AudienceEstimateView | null {
  if (!state) return null;
  const q = safeQuery<DeliveryAudienceEstimate>(state, "meta.estimate.audience", { accountId, targeting, specialAdCategories, placements });
  if (q && typeof q.lower === "number" && typeof q.upper === "number") {
    const b = (q.breadth ?? q.status ?? "defined") as Breadth;
    return { lower: q.lower, upper: q.upper, breadth: BREADTHS.includes(b) ? b : "defined", warnings: q.warnings ?? [], source: "delivery" };
  }
  const acct = state.accounts[accountId];
  const brand = acct ? state.brands[acct.brandId] : undefined;
  if (!brand) return null;
  try {
    const full = asFullBrand(brand);
    const countries: string[] = [];
    const regions: string[] = [];
    let cityAdults = 0;
    for (const l of targeting.locations.include) {
      if (l.type === "country") countries.push(l.countryCode);
      else if (l.type === "region") regions.push(l.key);
      else if (l.type === "city") cityAdults += (findLocation(l.key)?.population ?? 150_000) * cityFactor(l.radius, l.radiusUnit);
      else if (l.type === "zip") cityAdults += 28_000;
      else cityAdults += 60_000 * cityFactor(l.radius, l.radiusUnit);
    }
    const custom = targeting.customAudienceIds.map((id) => state.meta.customAudiences[id]?.size?.upper ?? 0).filter((n) => n > 0);
    const excluded = targeting.excludedCustomAudienceIds.map((id) => state.meta.customAudiences[id]?.size?.upper ?? 0).filter((n) => n > 0);
    const [first, ...narrowing] = targeting.detailedTargeting;
    const base = {
      ageMin: targeting.advantageAudience ? targeting.minAgeControl : targeting.ageMin,
      ageMax: targeting.advantageAudience ? 65 : targeting.ageMax,
      genders: targeting.advantageAudience || targeting.gender === "all" ? ("all" as const) : targeting.gender === "men" ? (["male"] as ("male" | "female")[]) : (["female"] as ("male" | "female")[]),
      interests: targeting.advantageAudience ? [] : (first ?? []).map((i) => i.name),
      narrowing: targeting.advantageAudience ? [] : narrowing.map((g) => g.map((i) => i.name)),
      customAudiences: targeting.advantageAudience ? [] : custom,
      excludedCustomAudiences: excluded,
      advantagePlusAudience: targeting.advantageAudience,
      specialAdCategories,
      placements: placements?.mode === "manual" ? undefined : ("advantage" as const),
    };
    const hasGeo = countries.length > 0 || regions.length > 0;
    const est = estimateMetaAudience(full, { ...base, locations: { countries: hasGeo ? countries : ["US"], regions } } as Parameters<typeof estimateMetaAudience>[1]);
    let lower = est.lower;
    let upper = est.upper;
    if (cityAdults > 0) {
      const usAdults = full.meta.homeCountryAdults || 238_000_000;
      const share = cityAdults / usAdults;
      const cityEst = estimateMetaAudience(full, { ...base, locations: { countries: ["US"] } } as Parameters<typeof estimateMetaAudience>[1]);
      const addL = cityEst.lower * share;
      const addU = cityEst.upper * share;
      lower = hasGeo ? lower + addL : addL;
      upper = hasGeo ? upper + addU : addU;
    }
    if (targeting.locations.include.length === 0) {
      lower = 0;
      upper = 0;
    }
    const breadth: Breadth = upper < 1000 ? "too_narrow" : upper < 500_000 ? "specific" : upper < 30_000_000 ? "defined" : "broad";
    return { lower: Math.round(lower), upper: Math.round(upper), breadth, warnings: est.warnings, source: "market" };
  } catch {
    return null;
  }
}

export interface DailyResultsView {
  available: boolean;
  reach: { lower: number; upper: number } | null;
  results: { lower: number; upper: number; label: string } | null;
  note: string | null;
  source: "delivery" | "market";
}

interface DeliveryDailyResults {
  available?: boolean;
  reach?: { lower: number; upper: number } | null;
  results?: { lower: number; upper: number; label?: string } | null;
  resultLabel?: string;
  reason?: string | null;
  notes?: string[];
  note?: string | null;
  message?: string | null;
}

/** Results label as Ads Manager names it ("Website purchases", "Link clicks"): the engine's adSetResultLabel. */
export function resultLabelFor(adSet: Pick<MetaAdSetEditable, "performanceGoal" | "conversionEvent">): string {
  return adSetResultLabel(adSet);
}

/** Estimated daily results for an ad set's current (draft) values. */
export function estimateDailyResults(
  state: SimState | null,
  accountId: string,
  campaign: MetaCampaignEditable,
  adSet: MetaAdSetEditable,
  adSetId: string | null,
  audience: AudienceEstimateView | null,
): DailyResultsView | null {
  if (!state) return null;
  // Delivery's query takes a saved ad set (plus unsaved overrides) or unsaved campaign/ad set values.
  const q = safeQuery<DeliveryDailyResults>(state, "meta.estimate.dailyResults", adSetId && state.meta.adSets[adSetId] ? { adSetId, campaign, adSet } : { accountId, campaign, adSet });
  if (q && (q.reach !== undefined || q.results !== undefined || q.available !== undefined)) {
    return {
      available: q.available ?? true,
      reach: q.reach ?? null,
      results: q.results ? { lower: q.results.lower, upper: q.results.upper, label: q.results.label ?? (q.resultLabel && !q.resultLabel.startsWith("(") ? q.resultLabel : resultLabelFor(adSet)) } : null,
      note: q.reason ?? q.note ?? q.message ?? q.notes?.[1] ?? null,
      source: "delivery",
    };
  }
  const acct = state.accounts[accountId];
  const brand = acct ? state.brands[acct.brandId] : undefined;
  if (!brand) return null;
  const budget = campaign.advantageCampaignBudget ? campaign.budget : adSet.budget;
  if (!budget || budget.amount <= 0) return { available: false, reach: null, results: null, note: "Enter a budget to see estimated daily results.", source: "market" };
  if (audience && audience.upper < 1000) return { available: false, reach: null, results: null, note: "Your audience is too narrow to estimate results.", source: "market" };
  let daily = budget.amount;
  if (budget.type === "LIFETIME") {
    const start = (campaign.advantageCampaignBudget ? campaign.schedule?.startTime : adSet.schedule.startTime) ?? state.now;
    const end = (campaign.advantageCampaignBudget ? campaign.schedule?.endTime : adSet.schedule.endTime) ?? null;
    const days = end ? Math.max(1, Math.ceil((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000)) : 30;
    daily = budget.amount / days;
  }
  try {
    const full = asFullBrand(brand);
    const obj = full.meta.byObjective[campaign.objective];
    // Late November auctions are expensive (BFCM); the market model's seasonal pressure is not known
    // here, so use a conservative Q4 multiplier on the brand's baseline.
    const month = Number(state.now.slice(5, 7));
    const seasonal = month === 11 || month === 12 ? 1.45 : month === 1 ? 0.85 : 1;
    const cpm = full.meta.baseCpm * (obj?.cpmMult ?? 1) * seasonal * (adSet.placements.mode === "manual" ? 1.12 : 1) * (adSet.audience.advantageAudience ? 1 : 1.08);
    const impressions = (daily / cpm) * 1000;
    const reach = impressions / 1.18;
    const ctr = full.meta.baseCtr * (obj?.ctrMult ?? 1);
    const clicks = impressions * ctr;
    const cvr = full.funnel.metaCvr * (obj?.cvrMult ?? 1);
    const goal = adSet.performanceGoal;
    const metric = PERFORMANCE_GOALS[goal].resultMetric;
    let results: number;
    switch (metric) {
      case "reach":
        results = reach;
        break;
      case "impressions":
        results = impressions;
        break;
      case "estimated_ad_recallers":
        results = reach * 0.06;
        break;
      case "link_clicks":
        results = clicks;
        break;
      case "landing_page_views":
        results = clicks * 0.72;
        break;
      case "thruplays":
        results = impressions * 0.09;
        break;
      case "video_2s_continuous_views":
        results = impressions * 0.22;
        break;
      case "post_engagement":
        results = impressions * 0.028;
        break;
      case "page_likes":
        results = impressions * 0.0025;
        break;
      case "instagram_profile_visits":
        results = clicks * 0.6;
        break;
      case "messaging_conversations_started":
        results = clicks * 0.12;
        break;
      case "calls_placed":
        results = clicks * 0.05;
        break;
      case "app_installs":
        results = clicks * (full.meta.app?.clickToInstallRate ?? 0.2);
        break;
      default:
        results = clicks * cvr;
    }
    const band = (v: number, lo: number, hi: number) => ({ lower: Math.max(0, Math.round(v * lo)), upper: Math.max(0, Math.round(v * hi)) });
    const r = band(results, 0.62, 1.38);
    const lowVolume = r.upper < 1;
    return {
      available: true,
      reach: band(reach, 0.7, 1.3),
      results: lowVolume ? null : { ...r, label: resultLabelFor(adSet) },
      note: lowVolume ? "Results not available: your budget may be too low for this performance goal." : null,
      source: "market",
    };
  } catch {
    return null;
  }
}
