// OWNER: scenarios team.
// Shared building blocks for scenario definitions: default rules, reusable custom checks and sources.

import type { SimState } from "../../core/types.ts";
import type { MetaAdSet, MetaCampaign } from "../../meta/types.ts";
import type { GoogleCampaign } from "../../google/types.ts";
import type { CheckContext, CheckOutcome, CheckSpec, ScenarioRules } from "../types.ts";

/** Forbidden in every scenario unless a scenario says otherwise. */
export const DEFAULT_FORBID: NonNullable<ScenarioRules["forbid"]> = [
  { pattern: "brand.*", reason: "The business is fixed for this scenario." },
  { pattern: "account.create", reason: "Work in the ad accounts you were given. Opening another account isn't part of this brief." },
  { pattern: "account.addFunds", reason: "The client's budget is fixed: you can't add paper money during this scenario." },
];

export const rules = (extra: NonNullable<ScenarioRules["forbid"]> = [], allow?: string[]): ScenarioRules => ({ forbid: [...DEFAULT_FORBID, ...extra], ...(allow ? { allow } : {}) });

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Meta campaigns the learner created (published, not deleted). */
export function learnerMetaCampaigns(c: CheckContext): MetaCampaign[] {
  const initial = new Set(c.run.tracking.initialIds);
  return Object.values(c.state.meta.campaigns).filter((x) => !initial.has(x.id) && x.publishedAt && x.status !== "DELETED" && c.state.accounts[x.accountId]);
}

/** Live (published, ACTIVE) Meta ad sets, optionally only the learner's. */
export function liveMetaAdSets(state: SimState, opts: { learnerOnly?: boolean; initialIds?: string[] } = {}): MetaAdSet[] {
  const initial = new Set(opts.initialIds ?? []);
  return Object.values(state.meta.adSets).filter((s) => {
    if (!s.publishedAt || s.status !== "ACTIVE" || !state.accounts[s.accountId]) return false;
    const c = state.meta.campaigns[s.campaignId];
    if (!c || c.status !== "ACTIVE") return false;
    return !opts.learnerOnly || !initial.has(s.id);
  });
}

export function learnerGoogleCampaigns(c: CheckContext, type?: GoogleCampaign["type"]): GoogleCampaign[] {
  const initial = new Set(c.run.tracking.initialIds);
  return Object.values(c.state.google.campaigns).filter((x) => !initial.has(x.id) && !x.isDraft && x.status !== "REMOVED" && x.experiment?.role !== "TRIAL" && c.state.accounts[x.customerId] && (!type || x.type === type));
}

const custom = (evaluate: (c: CheckContext) => CheckOutcome): CheckSpec => ({ type: "custom", evaluate });

/** The learner launched a Meta campaign with this objective, optimizing for a website conversion event. */
export function metaObjectiveCheck(objective: string, event: string | null, goals: string[]): CheckSpec {
  return custom((c) => {
    const camps = learnerMetaCampaigns(c);
    if (!camps.length) return { score: 0, detail: "No new campaign was published" };
    let best = 0;
    let detail = "";
    for (const camp of camps) {
      const sets = Object.values(c.state.meta.adSets).filter((s) => s.campaignId === camp.id && s.publishedAt && s.status !== "DELETED");
      let s = camp.objective === objective ? 0.5 : 0;
      const good = sets.some((x) => goals.includes(x.performanceGoal) && (!event || x.conversionEvent?.eventName === event));
      if (s && good) s = 1;
      if (s >= best) {
        best = s;
        const set = sets[0];
        detail = `"${camp.name}": ${camp.objective.replace("OUTCOME_", "").toLowerCase()} objective${set ? `, goal ${set.performanceGoal}${set.conversionEvent?.eventName ? ` (${set.conversionEvent.eventName})` : ""}` : ""}`;
      }
    }
    return { score: best, detail };
  });
}

/** At most `max` live ad sets across learner campaigns (consolidation). */
export function metaConsolidationCheck(max: number, learnerOnly = true): CheckSpec {
  return custom((c) => {
    const n = liveMetaAdSets(c.state, { learnerOnly, initialIds: c.run.tracking.initialIds }).length;
    const score = n === 0 ? 0 : n <= max ? 1 : clamp01(1 - (n - max) * 0.34);
    return { score, value: n, detail: `${n} live ad set${n === 1 ? "" : "s"}` };
  });
}

/** Live ad sets use Advantage+ audience and Advantage+ placements. */
export function metaAdvantageCheck(learnerOnly = true): CheckSpec {
  return custom((c) => {
    const sets = liveMetaAdSets(c.state, { learnerOnly, initialIds: c.run.tracking.initialIds });
    if (!sets.length) return { score: 0, detail: "No live ad sets" };
    const aud = sets.filter((s) => s.audience.advantageAudience).length;
    const pl = sets.filter((s) => s.placements.mode === "advantage").length;
    const score = (aud + pl) / (2 * sets.length);
    return { score, detail: `Advantage+ audience on ${aud}/${sets.length}, Advantage+ placements on ${pl}/${sets.length} ad sets` };
  });
}

/** Number of distinct live creatives (ads, or media in a flexible ad) in live ad sets. */
export function metaCreativeVarietyCheck(min: number, learnerOnly = false, sinceStart = false): CheckSpec {
  return custom((c) => {
    const sets = new Set(liveMetaAdSets(c.state, { learnerOnly, initialIds: c.run.tracking.initialIds }).map((s) => s.id));
    const initial = new Set(c.run.tracking.initialIds);
    let n = 0;
    for (const a of Object.values(c.state.meta.ads)) {
      if (!sets.has(a.adSetId) || a.status !== "ACTIVE" || !a.publishedAt) continue;
      if (sinceStart && initial.has(a.id)) continue;
      if (a.review.status === "REJECTED") continue;
      n += a.creative.format === "FLEXIBLE" || a.creative.format === "CAROUSEL" ? Math.max(1, a.creative.media.length || (a.creative.carousel?.cards.length ?? 1)) : 1;
    }
    return { score: clamp01(n / min), value: n, detail: `${n} ${sinceStart ? "new " : ""}creative${n === 1 ? "" : "s"} live` };
  });
}

/** Google: learner Search campaign targets these geo ids (any) with Presence, without Display expansion. */
export function googleSearchSettingsCheck(geoIds: number[]): CheckSpec {
  return custom((c) => {
    const camps = learnerGoogleCampaigns(c, "SEARCH");
    if (!camps.length) return { score: 0, detail: "No new Search campaign" };
    let best = 0;
    let detail = "";
    for (const camp of camps) {
      const locs = Object.values(c.state.google.campaignCriteria).filter((k) => k.campaignId === camp.id && !k.negative && k.status !== "REMOVED" && (k.target.kind === "LOCATION" || k.target.kind === "PROXIMITY"));
      const geoOk = locs.some((k) => k.target.kind === "PROXIMITY" || (k.target.kind === "LOCATION" && geoIds.includes(Number((k.target as { geoTargetConstantId: number | string }).geoTargetConstantId))));
      const presence = camp.geoTargetTypeSetting.positiveGeoTargetType === "PRESENCE";
      const noDisplay = !camp.networkSettings.targetContentNetwork;
      const s = (geoOk ? 0.5 : 0) + (presence ? 0.25 : 0) + (noDisplay ? 0.25 : 0);
      if (s >= best) {
        best = s;
        detail = `"${camp.name}": ${geoOk ? "local targeting" : locs.length ? "wrong locations" : "no location targeting (all countries)"}; ${presence ? "Presence" : "Presence or interest"}; Display Network ${noDisplay ? "off" : "on"}`;
      }
    }
    return { score: best, detail };
  });
}

/** Google: learner Search ads reach at least this Ad Strength. */
export function googleAdStrengthCheck(min: "POOR" | "AVERAGE" | "GOOD" | "EXCELLENT", learnerOnly = true): CheckSpec {
  const rank = { PENDING: 0, NO_ADS: 0, POOR: 1, AVERAGE: 2, GOOD: 3, EXCELLENT: 4 } as Record<string, number>;
  return custom((c) => {
    const camps = new Set((learnerOnly ? learnerGoogleCampaigns(c) : Object.values(c.state.google.campaigns).filter((x) => x.status === "ENABLED" && c.state.accounts[x.customerId])).map((x) => x.id));
    const ads = Object.values(c.state.google.ads).filter((a) => camps.has(a.campaignId) && a.status === "ENABLED" && a.type === "RESPONSIVE_SEARCH_AD" && c.state.google.adGroups[a.adGroupId]?.status === "ENABLED");
    if (!ads.length) return { score: 0, detail: "No enabled responsive search ads" };
    const strengths = ads.map((a) => (a as { adStrength?: string }).adStrength ?? "PENDING");
    const best = Math.max(...strengths.map((s) => rank[s] ?? 0));
    return { score: clamp01(best / rank[min]!), detail: `Best Ad Strength: ${strengths.sort((a, b) => (rank[b] ?? 0) - (rank[a] ?? 0))[0]!.toLowerCase()}` };
  });
}

export const SOURCES = {
  metaLearning: { label: "Meta: About the learning phase", url: "https://www.facebook.com/business/help/112167992830700" },
  metaLearningLimited: { label: "Meta: Learning limited", url: "https://www.facebook.com/business/help/2140838139559765" },
  metaSignificantEdits: { label: "Meta: Significant edits that reset learning", url: "https://www.facebook.com/business/help/1584211605088015" },
  metaAdReview: { label: "Meta: About ad review", url: "https://www.facebook.com/business/help/204798856225114" },
  metaRequestReview: { label: "Meta: Request another review of a rejected ad", url: "https://www.facebook.com/business/help/313752069181919" },
  metaSpecialAdCategories: { label: "Meta: Special ad categories", url: "https://www.facebook.com/business/help/298000447747885" },
  metaAdvantagePlus: { label: "Meta: Advantage+ campaigns (Marketing API)", url: "https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns.md" },
  metaAbTest: { label: "Meta: About A/B testing", url: "https://www.facebook.com/business/help/1738164643098669" },
  metaCreativeFatigue: { label: "Meta: Ad relevance diagnostics and creative fatigue", url: "https://www.facebook.com/business/help/403110480493160" },
  metaBudget: { label: "Meta: About daily and lifetime budgets", url: "https://www.facebook.com/business/help/190490051321426" },
  metaEventsManager: { label: "Meta: About Events Manager and datasets", url: "https://www.facebook.com/business/help/898185560232180" },
  googleCreateSearch: { label: "Google Ads: Create a Search campaign", url: "https://support.google.com/google-ads/answer/9510373" },
  googleSearchTerms: { label: "Google Ads: About the search terms report", url: "https://support.google.com/google-ads/answer/2472708" },
  googleNegatives: { label: "Google Ads: About negative keywords", url: "https://support.google.com/google-ads/answer/2453972" },
  googleQualityScore: { label: "Google Ads: About Quality Score", url: "https://support.google.com/google-ads/answer/6167118" },
  googleLimitedByBudget: { label: "Google Ads: Limited by budget status", url: "https://support.google.com/google-ads/answer/2375420" },
  googleImpressionShare: { label: "Google Ads: About impression share", url: "https://support.google.com/google-ads/answer/2497703" },
  googleBidStrategyStatus: { label: "Google Ads: Bid strategy statuses", url: "https://support.google.com/google-ads/answer/6263057" },
  googleTargetCpa: { label: "Google Ads: About Target CPA bidding", url: "https://support.google.com/google-ads/answer/6268632" },
  googlePmax: { label: "Google Ads: About Performance Max campaigns", url: "https://support.google.com/google-ads/answer/10724817" },
  googleMerchantStatus: { label: "Merchant Center: Product statuses and issues", url: "https://support.google.com/merchants/answer/160491" },
  googleBudgets: { label: "Google Ads: Average daily budgets and pacing", url: "https://support.google.com/google-ads/answer/16913225" },
  googleConversionTracking: { label: "Google Ads: Set up conversion tracking", url: "https://support.google.com/google-ads/answer/1722022" },
  googleSeasonality: { label: "Google Ads: Seasonality adjustments", url: "https://support.google.com/google-ads/answer/10369906" },
} as const;
