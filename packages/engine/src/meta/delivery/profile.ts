// OWNER: meta delivery team. The performance model: what an ad set's audience, placements, goal and
// creatives are worth in today's auction (baseline CPM, CTR, funnel rates, result rate), before
// pacing and the hourly auction.
//
// Baselines come from the brand's market profile (market/benchmarks.ts, US 2025-2026 vertical
// benchmarks with sources), market conditions (Q4/BFCM pressure, competitor events, random walk) and
// the Meta spec (placements cpmFactor/inventoryWeight, location cpmIndex). Multipliers marked
// "simulated" are teaching approximations, not Meta numbers.

import type { SimState } from "../../core/types.ts";
import type { ISODate } from "../../core/time.ts";
import type { FullBrand, MetaPlacementId } from "../../market/types.ts";
import { marketConditions, type PlatformConditions } from "../../market/conditions.ts";
import type { MetaAd, MetaAdAccountSettings, MetaAdSet, MetaCampaign, MetaDataset, MetaMediaRef } from "../types.ts";
import { ADVANTAGE_PLACEMENTS_DEFAULT, LIMITED_SPEND, PLACEMENTS, type MetaPlacementPosition } from "../spec/placements.ts";
import { PERFORMANCE_GOALS, type MetaPerformanceGoal } from "../spec/objectives.ts";
import { STANDARD_EVENTS, type MetaStandardEvent } from "../spec/events.ts";
import { ALL_LOCATIONS } from "../spec/targeting.ts";
import { LEARNING_PHASE } from "../spec/learning.ts";
import { brandForAccount, memo } from "./cache.ts";
import { estimateAudienceSize, type AudienceSizeEstimate } from "./audience.ts";
import { POSITION_TO_MARKET, clamp, hashLognormal } from "./util.ts";

// ---------------------------------------------------------------------------------------------
// Goal adjustments (simulated): relative CPM / link CTR / conversion-rate effects of optimizing
// for a performance goal, on top of the market's objective baseline (brand.meta.byObjective).
// Upper-funnel goals buy cheaper, clickier but less purchase-prone people.
// ---------------------------------------------------------------------------------------------
export const GOAL_FACTORS: Record<MetaPerformanceGoal, { cpm: number; ctr: number; cvr: number }> = {
  REACH: { cpm: 0.85, ctr: 0.85, cvr: 0.8 },
  IMPRESSIONS: { cpm: 0.78, ctr: 0.8, cvr: 0.75 },
  AD_RECALL_LIFT: { cpm: 0.95, ctr: 0.85, cvr: 0.8 },
  THRUPLAY: { cpm: 0.9, ctr: 0.8, cvr: 0.75 },
  TWO_SECOND_CONTINUOUS_VIDEO_VIEWS: { cpm: 0.85, ctr: 0.8, cvr: 0.75 },
  LANDING_PAGE_VIEWS: { cpm: 0.95, ctr: 1.05, cvr: 0.72 },
  LINK_CLICKS: { cpm: 0.88, ctr: 1.25, cvr: 0.6 },
  VISIT_INSTAGRAM_PROFILE: { cpm: 0.9, ctr: 1.0, cvr: 0.6 },
  CONVERSATIONS: { cpm: 1.0, ctr: 1.05, cvr: 0.9 },
  POST_ENGAGEMENT: { cpm: 0.85, ctr: 0.85, cvr: 0.65 },
  PAGE_LIKES: { cpm: 0.9, ctr: 0.7, cvr: 0.6 },
  EVENT_RESPONSES: { cpm: 0.9, ctr: 0.85, cvr: 0.7 },
  REMINDERS_SET: { cpm: 0.9, ctr: 0.85, cvr: 0.7 },
  QUALITY_CALL: { cpm: 1.02, ctr: 1.0, cvr: 1.0 },
  OFFSITE_CONVERSIONS: { cpm: 1.0, ctr: 1.0, cvr: 1.0 },
  VALUE: { cpm: 1.08, ctr: 0.98, cvr: 0.95 },
  LEAD_GENERATION: { cpm: 1.0, ctr: 1.0, cvr: 1.0 },
  QUALITY_LEAD: { cpm: 1.12, ctr: 0.95, cvr: 0.85 },
  APP_INSTALLS: { cpm: 1.0, ctr: 1.0, cvr: 1.0 },
  APP_EVENTS: { cpm: 1.06, ctr: 0.98, cvr: 1.0 },
};

/** Instant form completion rate per form open (simulated, by form type). */
export const FORM_COMPLETION: Record<string, number> = { MORE_VOLUME: 0.17, HIGHER_INTENT: 0.11, RICH_CREATIVE: 0.15 };

/** Funnel event with a per-link-click rate already adjusted for goal, market and audience. */
export interface FunnelEventRate {
  event: string;
  /** Insights metric prefix (STANDARD_EVENTS metric), e.g. "purchases". */
  metric: string;
  ratePerClick: number;
  /** Share of fired events the dataset actually records (0 = not tracked; >1 = double counted). */
  coverage: number;
  /** Value metric key (e.g. "purchase_value") and average value, when the event carries value. */
  valueMetric: string | null;
  avgValue: number;
}

export interface PlacementShare {
  position: MetaPlacementPosition;
  share: number;
  cpm: number;
  ctr: number;
}

export interface AdSetProfile {
  brand: FullBrand;
  date: ISODate;
  market: PlatformConditions;
  audience: AudienceSizeEstimate;
  /** People reachable by delivery. */
  pool: number;
  placements: PlacementShare[];
  /** Blended CPM (USD) before quality, saturation, bid and noise. */
  cpm: number;
  /** Blended link CTR before quality / fatigue. */
  ctr: number;
  /** Landing page views per link click. */
  lpvRate: number;
  events: FunnelEventRate[];
  /** Metric key whose count is the ad set's result (e.g. "purchases", "link_clicks", "leads_on_facebook"). */
  resultMetric: string;
  /** Optimized event name for conversion goals. */
  optimizedEvent: string | null;
  /** Whether the optimization event is being recorded at all (dataset/app/CRM). */
  trackingOk: boolean;
  /** Expected results per 1,000 impressions (steady state, average creative). */
  resultsPerMille: number;
  /** Expected cost per result in steady state. */
  expectedCpr: number;
  /** Expected conversion value per result (value goals / ROAS). */
  valuePerResult: number;
  hasVideo: boolean;
  has916: boolean;
  advantageAudience: boolean;
  advantagePlacements: boolean;
  /** Incrementality factor for the Incremental attribution model / lift studies (0.4-0.8). */
  incrementality: number;
}

// ---------------------------------------------------------------------------------------------
// Media helpers
// ---------------------------------------------------------------------------------------------

export function mediaRefs(ad: Pick<MetaAd, "creative">): MetaMediaRef[] {
  const c = ad.creative;
  const out = [...c.media];
  for (const card of c.carousel?.cards ?? []) out.push(card.media);
  if (c.collection) out.push(c.collection.coverMedia);
  for (const m of Object.values(c.placementCustomizations)) if (m) out.push(m);
  return out;
}

export function adHasVideo(state: SimState, ad: Pick<MetaAd, "creative">): boolean {
  return mediaRefs(ad).some((m) => m.kind === "video") || (ad.creative.format === "SINGLE_VIDEO");
}

export function adHas916(state: SimState, ad: Pick<MetaAd, "creative">): boolean {
  if (ad.creative.placementCustomizations.stories_status_reels) return true;
  if (ad.creative.enhancements.image_expansion || ad.creative.enhancements.visual_touch_ups) return true;
  for (const m of mediaRefs(ad)) {
    if (m.crops?.["9:16"]) return true;
    const dims = m.kind === "image" ? state.meta.images[m.id] : state.meta.videos[m.id];
    if (dims && dims.height / Math.max(1, dims.width) >= 1.6) return true;
  }
  return false;
}

function mediaAppeal(state: SimState, brand: FullBrand, m: MetaMediaRef): number {
  const asset = m.kind === "image" ? state.meta.images[m.id] : state.meta.videos[m.id];
  if (!asset) return 0.5;
  const bundled = brand.creatives.images.find((i) => i.path === asset.src);
  const appeal = typeof asset.appeal === "number" ? asset.appeal : 0.5;
  return bundled ? 0.5 * appeal + 0.5 * bundled.strength : appeal;
}

/** What a viewer sees: format, media and the first primary text and headline. Two ads with the same content share it. */
export function creativeContentKey(ad: Pick<MetaAd, "creative">): string {
  const c = ad.creative;
  const media = mediaRefs(ad).map((m) => `${m.kind}:${m.id}`).join(",");
  const text = c.primaryTexts.find((t) => t.trim()) ?? "";
  const headline = c.headlines.find((t) => t.trim()) ?? "";
  return `${c.format}|${media}|${text}|${headline}`;
}

/** Simulated creative quality 0..1 (0.5 = average ad in the vertical). Deterministic. */
export function adQuality(state: SimState, ad: MetaAd, brand: FullBrand): number {
  const c = ad.creative;
  const refs = mediaRefs(ad);
  const appeal = refs.length ? refs.reduce((a, m) => a + mediaAppeal(state, brand, m), 0) / refs.length : c.format === "EXISTING_POST" || c.format === "CATALOG" ? 0.55 : 0.3;
  let q = 0.22 + 0.5 * appeal;
  const primary = c.primaryTexts.find((t) => t.trim()) ?? "";
  if (primary) q += primary.length <= 125 ? 0.04 : primary.length <= 300 ? 0.02 : -0.01;
  else q -= 0.04;
  if (c.headlines.some((t) => t.trim())) q += 0.02;
  if (c.format === "SINGLE_VIDEO" || refs.some((m) => m.kind === "video")) q += 0.04;
  if (c.format === "CAROUSEL") q += 0.025;
  if (c.format === "FLEXIBLE") q += 0.05;
  if (c.format === "CATALOG" || c.format === "COLLECTION") q += 0.04;
  const enh = Object.values(c.enhancements).filter(Boolean).length;
  q += Math.min(0.04, enh * 0.008);
  if (c.primaryTexts.filter((t) => t.trim()).length > 1 || c.headlines.filter((t) => t.trim()).length > 1) q += 0.015;
  if (adHas916(state, ad)) q += 0.02;
  if (ad.review.status === "APPROVED_LIMITED") q -= 0.03;
  // Some creatives simply resonate more than others (hidden, stable per creative). Keyed on what people see (the
  // media and the lead copy), so a duplicated or re-created ad with the same image and text keeps its resonance.
  q += (hashLognormal(0.35, state.seed, "q", creativeContentKey(ad)) - 1) * 0.18;
  return Math.round(clamp(q, 0.12, 0.95) * 1000) / 1000;
}

// ---------------------------------------------------------------------------------------------
// Placement mix
// ---------------------------------------------------------------------------------------------

function brandPlacement(brand: FullBrand, id: MetaPlacementId) {
  return brand.meta.byPlacement[id] ?? { cpm: brand.meta.baseCpm, ctr: brand.meta.baseCtr, deliveryShare: 0.01 };
}

/** Placements the ad account excludes for a campaign objective: the account-wide placement controls plus the
 * exclusions set for that objective. Account controls apply to every campaign in the account (Advantage+ or manual). */
export function accountPlacementExclusions(settings: Pick<MetaAdAccountSettings, "placementExclusions" | "placementExclusionsByObjective"> | undefined, objective: string): Set<MetaPlacementPosition> {
  return new Set([...(settings?.placementExclusions ?? []), ...(settings?.placementExclusionsByObjective?.[objective] ?? [])]);
}

/** Delivery share by placement. Advantage+ placements shift budget to where results are cheapest. Excluded positions
 * with "Allow limited spending" get up to LIMITED_SPEND.maxShare of delivery in total, and only those that would
 * deliver results more cheaply than the ad set's own placements ("when it's likely to improve performance"). */
export function placementMix(state: SimState, brand: FullBrand, campaign: MetaCampaign, adSet: MetaAdSet, opts: { hasVideo: boolean; has916: boolean }): PlacementShare[] {
  const settings = state.meta.accounts[adSet.accountId];
  const exclusions = accountPlacementExclusions(settings, campaign.objective);
  const adv = adSet.placements.mode === "advantage";
  const chosen = adv ? ADVANTAGE_PLACEMENTS_DEFAULT : adSet.placements.positions;
  const included = chosen.filter((p) => !exclusions.has(p));
  const soft = LIMITED_SPEND.objectives.includes(campaign.objective) ? (adSet.placements.limitedSpend ?? []).filter((p) => !included.includes(p) && (exclusions.has(p) || !chosen.includes(p))) : [];
  const main = placementRows(brand, campaign, adSet, included, opts, adv);
  if (!main.length || !soft.length) return main;
  // Results per dollar, relative: CTR / CPM. Limited spending only goes where it beats the ad set's blended rate.
  const eff = (r: PlacementShare) => r.ctr / Math.max(0.01, r.cpm);
  const blended = main.reduce((a, r) => a + eff(r) * r.share, 0);
  const extra = placementRows(brand, campaign, adSet, soft, opts, true).filter((r) => eff(r) > blended);
  if (!extra.length) return main;
  // Up to 5% in total, in proportion to how much of the excluded inventory qualifies.
  const extraShare = LIMITED_SPEND.maxShare * Math.min(1, extra.reduce((a, r) => a + r.share, 0));
  const extraTotal = extra.reduce((a, r) => a + r.share, 0) || 1;
  return [...main.map((r) => ({ ...r, share: r.share * (1 - extraShare) })), ...extra.map((r) => ({ ...r, share: (r.share / extraTotal) * extraShare }))];
}

function placementRows(brand: FullBrand, campaign: MetaCampaign, adSet: MetaAdSet, candidates: readonly MetaPlacementPosition[], opts: { hasVideo: boolean; has916: boolean }, adv: boolean): PlacementShare[] {
  let positions: MetaPlacementPosition[] = [...candidates];
  positions = positions.filter((p) => {
    const info = PLACEMENTS[p];
    if (!info) return false;
    if (info.excludedObjectives?.includes(campaign.objective)) return false;
    if (info.videoOnly && !opts.hasVideo) return false;
    if (!info.supportsImage && !opts.hasVideo) return false;
    const dev = adSet.placements.devices;
    const desktopOk = ["facebook:feed", "facebook:right_hand_column", "facebook:marketplace", "facebook:search", "facebook:instream_video", "facebook:video_feeds", "facebook:business_explore"].includes(p);
    if (dev === "desktop" && !desktopOk) return false;
    if (dev === "mobile" && p === "facebook:right_hand_column") return false;
    return true;
  });
  if (!positions.length) return [];
  // Sum of inventory weights per market placement id (to split the brand's share between positions).
  const weightByMarket = new Map<string, number>();
  for (const p of positions) weightByMarket.set(POSITION_TO_MARKET[p], (weightByMarket.get(POSITION_TO_MARKET[p]) ?? 0) + Math.max(0.2, PLACEMENTS[p].inventoryWeight));
  const rows = positions.map((p) => {
    const info = PLACEMENTS[p];
    const mk = POSITION_TO_MARKET[p];
    const base = brandPlacement(brand, mk);
    const posW = Math.max(0.2, info.inventoryWeight) / (weightByMarket.get(mk) || 1);
    let cpm = base.cpm;
    let ctr = base.ctr;
    const vertical = info.group === "stories_status_reels";
    if (vertical && !opts.has916) ctr *= 0.78; // un-cropped 4:5/1:1 media in fullscreen placements
    if (info.group === "instream" && !opts.hasVideo) ctr *= 0.7;
    if (p === "facebook:notification" || p === "facebook:business_explore") {
      cpm *= 0.7;
      ctr *= 0.6;
    }
    // Inventory share: brand's Advantage+ delivery share for the market placement split by position weight.
    let w = Math.max(0.002, base.deliveryShare) * posW;
    if (vertical && !opts.has916) w *= 0.55;
    if (adv) w *= Math.pow(ctr / Math.max(0.0001, brand.meta.baseCtr) / (cpm / Math.max(0.01, brand.meta.baseCpm)), 0.35);
    return { position: p, share: w, cpm, ctr };
  });
  const total = rows.reduce((a, r) => a + r.share, 0) || 1;
  return rows.map((r) => ({ ...r, share: r.share / total }));
}

// ---------------------------------------------------------------------------------------------
// Tracking coverage
// ---------------------------------------------------------------------------------------------

function connectionActive(ds: MetaDataset, methods: string[]): boolean {
  return ds.connections.some((c) => c.status === "active" && methods.includes(c.method));
}

/** Share of real events a dataset records for an event name (0 when not set up). */
export function eventCoverage(ds: MetaDataset | null | undefined, eventName: string): number {
  if (!ds) return 0;
  const browserOk = connectionActive(ds, ["pixel", "partner_integration"]);
  const serverOk = connectionActive(ds, ["conversions_api", "conversions_api_gateway", "partner_integration"]);
  const te = ds.trackedEvents.find((t) => t.eventName === eventName);
  if (!te) {
    // Partner integrations (online store platforms) send the standard ecommerce events automatically.
    if (!ds.trackedEvents.length && connectionActive(ds, ["partner_integration"])) return eventName === "PageView" || eventName in STANDARD_EVENTS ? 0.95 : 0;
    // The pixel base code only sends PageView until events are set up.
    if (eventName === "PageView" && browserOk) return 0.82;
    return 0;
  }
  const b = te.browser && browserOk;
  const s = te.server && serverOk;
  if (b && s) return te.deduplication ? 0.97 : 1.7; // no event_id: browser + server both counted
  if (s) return 0.93;
  if (b) return 0.8; // ad blockers, browser privacy features
  return 0;
}

/** The dataset an ad set's website events go to. */
export function datasetForAdSet(state: SimState, adSet: MetaAdSet, ad?: MetaAd): MetaDataset | null {
  const id = adSet.conversionEvent?.datasetId ?? ad?.tracking.datasetId ?? state.meta.accounts[adSet.accountId]?.defaultDatasetId ?? null;
  return id ? state.meta.datasets[id] ?? null : null;
}

const WEBSITE_LOCATIONS = ["WEBSITE", "WEBSITE_AND_APP", "WEBSITE_AND_IN_STORE", "WEBSITE_AND_INSTANT_FORMS"];
const LEAD_FORM_LOCATIONS = ["INSTANT_FORMS", "INSTANT_FORMS_AND_MESSENGER", "WEBSITE_AND_INSTANT_FORMS"];

export const isWebsiteLocation = (l: string) => WEBSITE_LOCATIONS.includes(l);
export const isLeadFormLocation = (l: string) => LEAD_FORM_LOCATIONS.includes(l);

/** Insights metric for an event name ("Purchase" -> "purchases"). */
export function eventMetric(eventName: string): string {
  const std = STANDARD_EVENTS[eventName as MetaStandardEvent];
  if (std) return std.metric;
  if (eventName.startsWith("fb_mobile_purchase")) return "app_purchases";
  if (eventName.startsWith("fb_mobile_install")) return "app_installs";
  if (eventName.startsWith("fb_mobile")) return "app_events";
  if (eventName === "MobileAppInstall") return "app_installs";
  return "custom_conversions";
}

/** Value metrics stored per window (upper-funnel values aren't stored to keep state small). */
const VALUE_METRIC: Record<string, string> = {
  purchases: "purchase_value",
  subscriptions: "subscriptions_value",
  app_purchases: "app_purchase_value",
  in_store_purchases: "in_store_purchase_value",
  custom_conversions: "custom_conversion_value",
};

/** Windowed value metric stored alongside a result metric ("purchases" -> "purchase_value"), if any. */
export function valueMetricFor(metric: string): string | null {
  return VALUE_METRIC[metric] ?? null;
}

/** Result metric for an ad set (resolves "conversions" to the optimized event's metric). */
export function resultMetricFor(adSet: Pick<MetaAdSet, "performanceGoal" | "conversionEvent" | "conversionLocation">): string {
  const info = PERFORMANCE_GOALS[adSet.performanceGoal];
  if (info.resultMetric === "conversions") {
    const ev = adSet.conversionEvent;
    if (!ev) return "conversions";
    if (ev.eventName === "custom_conversion") return "custom_conversions";
    return eventMetric(ev.eventName);
  }
  if (info.resultMetric === "leads" && isLeadFormLocation(adSet.conversionLocation)) return "leads_on_facebook";
  return info.resultMetric;
}

/** Incrementality factor (share of attributed conversions that wouldn't have happened without the
 * ads), used by the Incremental attribution model and lift studies. Stable per ad set, 0.35-0.85:
 * retail brands in Q4 get more organic demand, so less of what's attributed is incremental. */
export function incrementalityOf(state: SimState, adSet: Pick<MetaAdSet, "id" | "accountId">, brandIn?: FullBrand | null): number {
  const brand = brandIn ?? brandForAccount(state, adSet.accountId);
  const q4 = brand?.seasonality.q4Sensitivity ?? 0.5;
  const v = 0.48 + 0.2 * (1 - q4) + (hashLognormal(0.15, state.seed, "inc", adSet.id) - 1) * 0.3;
  return Math.round(clamp(v, 0.35, 0.85) * 100) / 100;
}

// ---------------------------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------------------------

function locationCpmIndex(adSet: MetaAdSet): number {
  const inc = adSet.audience.locations.include;
  if (!inc.length) return 1;
  let s = 0;
  for (const l of inc) {
    const spec = ALL_LOCATIONS.find((x) => x.key === l.key) ?? ALL_LOCATIONS.find((x) => x.key === l.countryCode);
    s += spec?.cpmIndex ?? 1;
  }
  return s / inc.length;
}

/** Build (memoized per day) the performance profile of a published ad set. */
export function adSetProfile(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet, date: ISODate, ads?: MetaAd[]): AdSetProfile | null {
  const brand = brandForAccount(state, adSet.accountId);
  if (!brand) return null;
  return memo(state, `profile|${adSet.id}|${date}|${adSet.updatedAt}|${campaign.updatedAt}`, () => buildProfile(state, brand, campaign, adSet, date, ads));
}

/** Uncached profile (previews of unsaved draft values). */
export function buildProfile(state: SimState, brand: FullBrand, campaign: MetaCampaign, adSet: MetaAdSet, date: ISODate, adsIn?: MetaAd[]): AdSetProfile {
  const ads = adsIn ?? Object.values(state.meta.ads).filter((a) => a.adSetId === adSet.id && a.status !== "DELETED");
  const hasVideo = ads.some((a) => adHasVideo(state, a));
  const has916 = ads.some((a) => adHas916(state, a));
  const market = marketConditions(state, "meta", date, brand.id);
  const audience = estimateAudienceSize(state, adSet.accountId, adSet.audience, { specialAdCategories: campaign.specialAdCategories, placements: adSet.placements, brand });
  const placements = placementMix(state, brand, campaign, adSet, { hasVideo, has916 });
  const goal = adSet.performanceGoal;
  const gf = GOAL_FACTORS[goal];
  const of = brand.meta.byObjective[campaign.objective] ?? { cpmMult: 1, ctrMult: 1, cvrMult: 1, result: "" };
  const advAudience = adSet.audience.advantageAudience;
  const advPlacements = adSet.placements.mode === "advantage";
  const advFull = campaign.advantageState.state !== "DISABLED";

  let cpm = placements.reduce((a, p) => a + p.share * p.cpm, 0) || brand.meta.baseCpm;
  let ctr = placements.reduce((a, p) => a + p.share * p.ctr, 0) || brand.meta.baseCtr;
  cpm *= of.cpmMult * gf.cpm * market.costIndex * locationCpmIndex(adSet);
  ctr *= of.ctrMult * gf.ctr * market.ctrIndex;
  // Narrow audiences cost more (less liquidity), and manual placements reduce inventory.
  const pool = Math.max(0, audience.deliveryPool);
  cpm *= 1 + 0.3 * clamp(Math.log10(20_000_000 / Math.max(1000, pool)) / 2, 0, 1.6);
  if (!advPlacements) {
    const coverage = adSet.placements.positions.reduce((a, p) => a + (PLACEMENTS[p]?.inventoryWeight ?? 0), 0) / 120;
    cpm *= 1 + 0.18 * clamp(1 - coverage, 0, 1);
  }
  // Advantage+ levers: modest efficiency, not magic.
  if (advAudience) cpm *= 0.97;
  if (advFull) cpm *= 0.97;
  const affinity = audience.affinity;
  ctr *= Math.pow(affinity, 0.6);
  // Special ad categories: restricted targeting tends to cost a little more.
  if (campaign.specialAdCategories.length) cpm *= 1.06;

  // Landing page views per link click (landing page speed matters).
  const lpStep = brand.funnel.steps.find((s) => s.event === "LandingPageView");
  let lpvRate = (lpStep?.rate ?? 0.8) * clamp(1.08 - (brand.landingPage.loadTimeSec - 2) * 0.05, 0.7, 1.05);
  if (goal === "LANDING_PAGE_VIEWS") lpvRate = Math.min(0.95, lpvRate * 1.08);

  // Funnel events. Brand rates are per link click when optimizing for the primary conversion.
  const optimizedEvent = adSet.conversionEvent?.eventName === "custom_conversion"
    ? (state.meta.customConversions[adSet.conversionEvent.customConversionId ?? ""]?.category ?? "Purchase")
    : adSet.conversionEvent?.eventName ?? null;
  const optimizedStage = optimizedEvent ? STANDARD_EVENTS[optimizedEvent as MetaStandardEvent]?.funnelStage ?? 5 : 9;
  const cvrBase = of.cvrMult * gf.cvr * market.cvrIndex * Math.pow(affinity, 0.8) * (advAudience ? 1.05 : 1) * (advFull ? 1.03 : 1);
  const ds = datasetForAdSet(state, adSet, ads[0]);
  const website = isWebsiteLocation(adSet.conversionLocation) || (goal !== "OFFSITE_CONVERSIONS" && goal !== "VALUE" && adSet.conversionLocation !== "APP" && !isLeadFormLocation(adSet.conversionLocation) && adSet.conversionLocation !== "MESSAGING_APPS" && adSet.conversionLocation !== "CALLS");
  const app = adSet.appId ? state.meta.apps[adSet.appId] : null;
  const appTracked = !!app && (app.sdkInstalled || !!app.datasetId);
  const aov = brand.economics.aov;
  const events: FunnelEventRate[] = [];
  for (const step of brand.funnel.steps) {
    if (step.event === "LandingPageView") continue;
    const isInstall = step.event === "MobileAppInstall";
    const metric = isInstall ? "app_installs" : eventMetric(step.event);
    const stage = isInstall ? 3 : STANDARD_EVENTS[step.event as MetaStandardEvent]?.funnelStage ?? 3;
    let rate = step.rate * cvrBase;
    // Optimizing for an event finds people likely to do it; deeper events get fewer of those people.
    if (optimizedEvent && optimizedStage < 9) {
      if (stage > optimizedStage) rate *= Math.pow(0.82, stage - optimizedStage);
      else if (stage === optimizedStage) rate *= 1.12;
    }
    let coverage = 0;
    if (isInstall || adSet.conversionLocation === "APP") coverage = appTracked ? 1 : 0;
    else if (website || adSet.conversionLocation === "MESSAGING_APPS") coverage = eventCoverage(ds, step.event);
    if (!website && !isInstall && adSet.conversionLocation !== "APP" && adSet.conversionLocation !== "MESSAGING_APPS") coverage *= 0.35; // off-site actions after on-Meta experiences
    const valueMetric = VALUE_METRIC[metric] ?? null;
    const te = ds?.trackedEvents.find((t) => t.eventName === step.event);
    const sendsValue = te ? te.sendsValue : step.event === "Purchase" || step.event === "Subscribe";
    const avgValue = metric === "purchases" ? aov * (goal === "VALUE" ? 1.18 : 1) : metric === "adds_to_cart" ? aov * 1.12 : metric === "checkouts_initiated" ? aov * 1.05 : metric === "subscriptions" ? aov : aov * 0.5;
    events.push({ event: step.event, metric, ratePerClick: rate, coverage, valueMetric: valueMetric && sendsValue ? valueMetric : null, avgValue });
  }
  // Custom conversion optimization: a share of base events match the rules.
  if (adSet.conversionEvent?.eventName === "custom_conversion") {
    const cc = state.meta.customConversions[adSet.conversionEvent.customConversionId ?? ""];
    const base = events.find((e) => e.event === (cc?.baseEvent === "all_url_traffic" ? "ViewContent" : cc?.baseEvent)) ?? events.at(-1);
    if (cc && base) events.push({ event: "custom_conversion", metric: "custom_conversions", ratePerClick: base.ratePerClick * (cc.baseEvent === "all_url_traffic" ? 1.4 : 1) * clamp(cc.matchShare || 0.4, 0.02, 1), coverage: base.coverage, valueMetric: cc.defaultValue ? "custom_conversion_value" : null, avgValue: cc.defaultValue ?? 0 });
  }

  // App events optimization (Meta SDK events): derived from the brand's in-app funnel.
  const appEvent = adSet.conversionEvent?.eventName;
  if (appEvent && appEvent.startsWith("fb_mobile")) {
    const proxy: Record<string, [string, number]> = {
      fb_mobile_complete_registration: ["CompleteRegistration", 1],
      fb_mobile_purchase: ["Subscribe", 1],
      fb_mobile_subscribe: ["Subscribe", 1],
      fb_mobile_start_trial: ["StartTrial", 1],
      fb_mobile_add_to_cart: ["AddToCart", 1],
      fb_mobile_activate_app: ["MobileAppInstall", 2.4],
      fb_mobile_install: ["MobileAppInstall", 1],
    };
    const [stepName, mult] = proxy[appEvent] ?? ["CompleteRegistration", 0.5];
    const step = brand.funnel.steps.find((x) => x.event === stepName) ?? brand.funnel.steps.at(-1);
    if (step) {
      const metric = eventMetric(appEvent);
      const isPurchase = metric === "app_purchases";
      events.push({ event: appEvent, metric, ratePerClick: step.rate * mult * cvrBase * 1.12, coverage: appTracked ? 1 : 0, valueMetric: isPurchase ? "app_purchase_value" : null, avgValue: aov });
    }
  }

  const resultMetric = resultMetricFor(adSet);
  let trackingOk = true;
  if (PERFORMANCE_GOALS[goal].requiresConversionEvent) {
    const ev = events.find((e) => e.metric === resultMetric);
    trackingOk = !!ev && ev.coverage > 0;
  }
  if (goal === "QUALITY_LEAD") {
    const ad = ads.find((a) => a.creative.destination.leadFormId);
    trackingOk = !!ad && !!state.meta.leadForms[ad.creative.destination.leadFormId!]?.crmConnected;
  }

  // Expected results per 1,000 impressions (average creative, steady state).
  const clicksPerMille = ctr * 1000;
  const freq = 1.35;
  const formRate = FORM_COMPLETION.MORE_VOLUME!;
  const perMille: Record<string, number> = {
    impressions: 1000,
    reach: 1000 / freq,
    estimated_ad_recallers: 1000 * 0.045,
    link_clicks: clicksPerMille,
    landing_page_views: clicksPerMille * lpvRate,
    thruplays: hasVideo ? 1000 * 0.12 : 0,
    video_2s_continuous_views: hasVideo ? 1000 * 0.3 : 0,
    post_engagement: 1000 * (0.012 + ctr * 1.4),
    page_likes: 1000 * 0.0035,
    instagram_profile_visits: clicksPerMille * 0.9,
    messaging_conversations_started: clicksPerMille * 0.42,
    calls_placed: clicksPerMille * 0.3,
    event_responses: 1000 * 0.004,
    reminders_set: 1000 * 0.003,
    leads_on_facebook: clicksPerMille * formRate * cvrBase / Math.max(0.3, of.cvrMult * gf.cvr),
    conversion_leads: clicksPerMille * formRate * 0.3,
  };
  for (const e of events) perMille[e.metric] = (perMille[e.metric] ?? 0) + clicksPerMille * e.ratePerClick * 1.25 * Math.min(1, e.coverage);
  const resultsPerMille = Math.max(1e-6, perMille[resultMetric] ?? 0);
  const expectedCpr = cpm / resultsPerMille;
  const resEv = events.find((e) => e.metric === resultMetric);
  const valuePerResult = resEv?.valueMetric ? resEv.avgValue : resultMetric === "leads_on_facebook" || resultMetric === "leads" ? brand.economics.leadValue ?? 0 : 0;
  const incrementality = incrementalityOf(state, adSet, brand);

  return {
    brand,
    date,
    market,
    audience,
    pool,
    placements,
    cpm,
    ctr,
    lpvRate,
    events,
    resultMetric,
    optimizedEvent,
    trackingOk,
    resultsPerMille,
    expectedCpr: expectedCpr * (adSet.learning.phase === "learning" ? LEARNING_PHASE.learningCostPenalty : 1),
    valuePerResult,
    hasVideo,
    has916,
    advantageAudience: advAudience,
    advantagePlacements: advPlacements,
    incrementality: Math.round(incrementality * 100) / 100,
  };
}
