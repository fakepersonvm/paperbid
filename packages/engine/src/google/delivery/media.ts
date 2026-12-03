// OWNER: google-delivery. Impression-based inventory: Display, Video (reach / views), Demand Gen (YouTube, Discover,
// Gmail, Display, Maps with ad-group channel controls), App campaigns, Performance Max non-search channels and Search
// Display Expansion. CPM/CPV auctions on audience reach with frequency caps.
// Sources: Demand Gen channel controls https://support.google.com/google-ads/answer/15973205; PMax channels
// https://support.google.com/google-ads/answer/10724817; video formats https://support.google.com/google-ads/answer/2375464
// (verified 2026-11). CPM/CTR/CVR baselines come from the market brand profile.

import type { Rng } from "../../core/rng.ts";
import type { ISODate } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import type { FullBrand } from "../../market/types.ts";
import { AUDIENCE_SEGMENTS } from "../spec/targeting.ts";
import type { GoogleAdGroup, GoogleCampaign, GoogleCustomer, GoogleNetwork } from "../types.ts";
import { MEDIA, QUALITY } from "./constants.ts";
import { isLocalBrand, policyReach, servingAds, TEXT_AD_TYPES } from "./context.ts";
import type { AdWeight, CampaignPlan } from "./plan.ts";
import { clamp } from "./util.ts";

export type MediaChannel = "DISPLAY" | "YOUTUBE" | "DISCOVER" | "GMAIL" | "MAPS" | "APP_STORE";

export interface MediaUnit {
  key: string;
  groupId: string;
  channel: MediaChannel;
  network: GoogleNetwork;
  /** Available impressions per day for this targeting (before bids and frequency caps). */
  capDaily: number;
  cpm: number;
  ctr: number;
  cvr: number;
  /** View-through conversions per impression. */
  vtc: number;
  /** Video view rate (views / impressions), 0 for non-video. */
  viewRate: number;
  /** Market cost per view. */
  cpv: number;
  q: number;
  /** Share of the campaign's media spend this unit can take. */
  weight: number;
  adFormat?: "SKIPPABLE_IN_STREAM" | "NON_SKIPPABLE_IN_STREAM" | "BUMPER" | "IN_FEED" | "SHORTS";
  /** People reachable (for unique users / frequency). */
  reach: number;
  remarketing: boolean;
}

export interface MediaPlan {
  kind: "DISPLAY" | "VIDEO" | "DEMAND_GEN" | "PMAX" | "APP" | "EXPANSION";
  units: MediaUnit[];
  /** Max share of the campaign budget PMax/expansion media may use. */
  budgetShare: number;
  freqCapPerDay: number | null;
}

const US_ADULTS = 258_000_000;

function audienceReach(state: SimState, g: GoogleAdGroup | null, c: GoogleCampaign, geo: number): { reach: number; remarketing: boolean; narrow: number } {
  const base = US_ADULTS * clamp(geo, 0.0005, 1.1) * 0.75;
  let size = 0;
  let remarketing = false;
  let any = false;
  for (const k of Object.values(state.google.adGroupCriteria)) {
    if (k.negative || k.status === "REMOVED") continue;
    if (g ? k.adGroupId !== g.id : k.campaignId !== c.id) continue;
    const t = k.target;
    if (t.kind === "AUDIENCE_SEGMENT") {
      any = true;
      if (t.segmentType === "USER_LIST") {
        const ul = state.google.userLists[t.segmentId];
        size += ul ? ul.sizeForDisplay : 0;
        remarketing = true;
      } else if (t.segmentType === "CUSTOM_SEGMENT") size += 2_500_000;
      else size += AUDIENCE_SEGMENTS.find((s) => s.id === t.segmentId)?.sizeUs ?? 5_000_000;
    } else if (t.kind === "AUDIENCE") {
      any = true;
      const a = state.google.audiences[t.audienceId];
      if (a) {
        for (const id of a.userListIds) size += state.google.userLists[id]?.sizeForDisplay ?? 0;
        if (a.userListIds.length) remarketing = true;
        for (const id of a.googleSegmentIds) size += AUDIENCE_SEGMENTS.find((s) => s.id === id)?.sizeUs ?? 5_000_000;
        size += a.customSegmentIds.length * 2_500_000;
      }
    }
  }
  const targeting = g?.audienceTargetingMode === "TARGETING" || c.type === "DISPLAY" || c.type === "DEMAND_GEN" || c.type === "VIDEO";
  if (!any || !targeting) return { reach: base, remarketing: false, narrow: 1 };
  let reach = Math.min(base, size * clamp(geo, 0.0005, 1));
  // Optimized targeting finds people beyond the selected segments.
  if (g?.optimizedTargeting) reach = Math.min(base, reach * 3 + base * 0.02);
  return { reach: Math.max(reach, 50), remarketing, narrow: clamp(Math.pow(base / Math.max(1, reach), 0.08), 1, 1.8) };
}

function videoCount(state: SimState, ownerLevel: "ASSET_GROUP" | "AD_GROUP", ownerId: string): number {
  let n = 0;
  for (const l of Object.values(state.google.assetLinks)) if (l.level === ownerLevel && l.ownerId === ownerId && l.status === "ENABLED" && l.fieldType === "YOUTUBE_VIDEO") n++;
  return n;
}

export function buildMediaPlan(state: SimState, customer: GoogleCustomer, c: GoogleCampaign, cp: CampaignPlan, brand: FullBrand, date: ISODate, rng: Rng): MediaPlan | null {
  void customer;
  void date;
  const gp = brand.google;
  const geo = cp.targeting.geo * cp.targeting.lang * cp.expShare;
  if (geo <= 0) return null;
  const units: MediaUnit[] = [];
  const freq = c.frequencyCaps.find((f) => f.eventType === "IMPRESSION");
  const freqCapPerDay = freq ? freq.events / (freq.timeUnit === "DAY" ? 1 : freq.timeUnit === "WEEK" ? 7 : 30) : null;
  const capFactor = (perPersonDay: number) => (freqCapPerDay !== null ? Math.min(perPersonDay, freqCapPerDay) : perPersonDay);
  const n = (sigma: number) => Math.exp(rng.normal(0, sigma));
  const groupsOf = () => Object.values(state.google.adGroups).filter((g) => g.campaignId === c.id && g.status === "ENABLED").sort((a, b) => (a.id < b.id ? -1 : 1));
  const strengthOf = (g: GoogleAdGroup) => {
    const ads = servingAds(state, g).filter((a) => !TEXT_AD_TYPES.has(a.type));
    if (!ads.length) return null;
    cp.ads[g.id] = ads.map((a) => ({ id: a.id, w: 1 / ads.length, url: a.finalUrls[0] ?? brand.website }) satisfies AdWeight);
    return { q: Math.max(...ads.map((a) => QUALITY.adStrength[a.adStrength] ?? 0.92)), reach: Math.max(...ads.map((a) => policyReach(a.policy))) };
  };

  if (c.type === "DISPLAY") {
    for (const g of groupsOf()) {
      const s = strengthOf(g);
      if (!s) continue;
      const a = audienceReach(state, g, c, geo);
      units.push({
        key: `D:${g.id}`, groupId: g.id, channel: "DISPLAY", network: "DISPLAY",
        capDaily: a.reach * capFactor(MEDIA.imprPerPersonDay.DISPLAY! * 3) * s.reach, cpm: gp.display.cpm * a.narrow * (a.remarketing ? 1.5 : 1) * n(0.06),
        ctr: gp.display.ctr * s.q * (a.remarketing ? 1.9 : 1), cvr: gp.display.cvr * (a.remarketing ? 3.2 : 1), vtc: MEDIA.displayVtcRate * (a.remarketing ? 4 : 1),
        viewRate: 0, cpv: 0, q: s.q, weight: 1, reach: a.reach, remarketing: a.remarketing,
      });
    }
    return units.length ? { kind: "DISPLAY", units, budgetShare: 1, freqCapPerDay } : null;
  }
  if (c.type === "VIDEO") {
    const formats = c.video?.adFormats ?? ["SKIPPABLE_IN_STREAM"];
    for (const g of groupsOf()) {
      const s = strengthOf(g);
      if (!s) continue;
      const a = audienceReach(state, g, c, geo);
      for (const f of formats) {
        const nonSkip = f === "NON_SKIPPABLE_IN_STREAM" || f === "BUMPER";
        units.push({
          key: `V:${g.id}:${f}`, groupId: g.id, channel: "YOUTUBE", network: "YOUTUBE", adFormat: f,
          capDaily: (a.reach * capFactor(MEDIA.imprPerPersonDay.YOUTUBE! * 2) * s.reach) / formats.length,
          cpm: gp.youtube.cpm * (f === "BUMPER" ? 0.8 : nonSkip ? 1.25 : f === "SHORTS" ? 0.7 : 1) * a.narrow * n(0.06),
          ctr: gp.youtube.ctr * (f === "IN_FEED" ? 2 : f === "SHORTS" ? 0.6 : 1) * s.q, cvr: gp.display.cvr * 0.8, vtc: MEDIA.videoVtcRate,
          viewRate: f === "IN_FEED" ? 0.12 : nonSkip ? 0 : f === "SHORTS" ? gp.youtube.viewRate * 0.7 : gp.youtube.viewRate, cpv: gp.youtube.cpv * n(0.06),
          q: s.q, weight: 1 / formats.length, reach: a.reach, remarketing: a.remarketing,
        });
      }
    }
    return units.length ? { kind: "VIDEO", units, budgetShare: 1, freqCapPerDay } : null;
  }
  if (c.type === "DEMAND_GEN") {
    for (const g of groupsOf()) {
      const s = strengthOf(g);
      if (!s) continue;
      const a = audienceReach(state, g, c, geo);
      const ch = g.demandGen?.channelControls;
      const sel = ch && ch.strategy === "SELECTED_CHANNELS" ? ch.selected : { youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: true, gmail: true, display: ch?.strategy !== "ALL_OWNED_AND_OPERATED_CHANNELS", maps: true };
      const hasVideo = Object.values(state.google.ads).some((ad) => ad.adGroupId === g.id && (ad.type === "DEMAND_GEN_VIDEO_RESPONSIVE_AD"));
      const parts: Array<[MediaChannel, GoogleNetwork, number, MediaUnit["adFormat"] | undefined, boolean]> = [
        ["YOUTUBE", "YOUTUBE", 0.18, "SKIPPABLE_IN_STREAM", sel.youtubeInStream && hasVideo],
        ["YOUTUBE", "YOUTUBE", 0.14, "IN_FEED", sel.youtubeInFeed],
        ["YOUTUBE", "YOUTUBE", 0.14, "SHORTS", sel.youtubeShorts],
        ["DISCOVER", "DISCOVER", 0.26, undefined, sel.discover],
        ["GMAIL", "GMAIL", 0.12, undefined, sel.gmail],
        // A campaign-level target_content_network = false (allowed before the week of Dec 1, 2026) overrides the ad group.
        ["DISPLAY", "DISPLAY", 0.12, undefined, sel.display && c.networkSettings.targetContentNetwork],
        ["MAPS", "MAPS", 0.04, undefined, sel.maps && isLocalBrand(brand)],
      ];
      const tot = parts.filter((p) => p[4]).reduce((x, p) => x + p[2], 0) || 1;
      for (const [chn, net, w, fmt, on] of parts) {
        if (!on) continue;
        const per = MEDIA.imprPerPersonDay[chn] ?? 0.03;
        units.push({
          key: `DG:${g.id}:${chn}:${fmt ?? ""}`, groupId: g.id, channel: chn, network: net, adFormat: fmt,
          capDaily: a.reach * capFactor(per * 2) * s.reach * (w / tot) * 4, cpm: gp.demandGen.cpm * (chn === "DISPLAY" ? 0.55 : chn === "GMAIL" ? 0.8 : 1) * a.narrow * n(0.06),
          ctr: gp.demandGen.ctr * (chn === "DISPLAY" ? 0.55 : 1) * s.q * (a.remarketing ? 1.6 : 1), cvr: gp.demandGen.cvr * (chn === "DISPLAY" ? 0.6 : 1) * (a.remarketing ? 2.5 : 1),
          vtc: MEDIA.videoVtcRate, viewRate: fmt ? gp.youtube.viewRate * 0.8 : 0, cpv: gp.youtube.cpv, q: s.q, weight: w / tot, reach: a.reach, remarketing: a.remarketing,
        });
      }
    }
    return units.length ? { kind: "DEMAND_GEN", units, budgetShare: 1, freqCapPerDay } : null;
  }
  if (c.type === "APP") {
    const app = brand.meta.app;
    const cpi = app?.cpiBaseline ?? 3.5;
    for (const g of groupsOf()) {
      const s = strengthOf(g);
      if (!s) continue;
      const a = audienceReach(state, g, c, geo);
      const nets: Array<[MediaChannel, GoogleNetwork, number]> = [["APP_STORE", "SEARCH", 0.35], ["YOUTUBE", "YOUTUBE", 0.25], ["DISPLAY", "DISPLAY", 0.3], ["DISCOVER", "DISCOVER", 0.1]];
      for (const [chn, net, w] of nets) {
        const ctr = chn === "APP_STORE" ? 0.06 : gp.display.ctr * 1.6;
        const cpm = gp.display.cpm * (chn === "APP_STORE" ? 4 : chn === "YOUTUBE" ? 2 : 1.2);
        // install rate per click so that CPI ≈ baseline at market CPM
        const cvr = clamp(cpm / 1000 / ctr / cpi, 0.02, 0.8);
        units.push({
          key: `APP:${g.id}:${chn}`, groupId: g.id, channel: chn, network: net, capDaily: a.reach * 0.02 * w * s.reach, cpm: cpm * n(0.08), ctr: ctr * s.q, cvr,
          vtc: 0, viewRate: chn === "YOUTUBE" ? 0.2 : 0, cpv: gp.youtube.cpv, q: s.q, weight: w, reach: a.reach, remarketing: false,
        });
      }
    }
    return units.length ? { kind: "APP", units, budgetShare: 1, freqCapPerDay } : null;
  }
  if (c.type === "PERFORMANCE_MAX") {
    const local = isLocalBrand(brand);
    const pm = c.performanceMax;
    for (const agId of Object.keys(cp.ads)) {
      const ag = state.google.assetGroups[agId];
      if (!ag) continue;
      const q = QUALITY.adStrength[ag.adStrength] ?? 0.92;
      const videos = videoCount(state, "ASSET_GROUP", agId);
      const a = audienceReach(state, null, c, geo);
      const audSignal = Object.values(state.google.assetGroupSignals).some((s) => s.assetGroupId === agId && s.signal.kind === "AUDIENCE");
      const ch: Array<[MediaChannel, GoogleNetwork, number]> = [
        ["YOUTUBE", "YOUTUBE", videos > 0 ? MEDIA.pmaxShares.YOUTUBE! : pm?.assetAutomation.autoGeneratedVideos ? MEDIA.pmaxShares.YOUTUBE! * 0.4 : 0],
        ["DISPLAY", "DISPLAY", MEDIA.pmaxShares.DISPLAY!],
        ["DISCOVER", "DISCOVER", MEDIA.pmaxShares.DISCOVER!],
        ["GMAIL", "GMAIL", MEDIA.pmaxShares.GMAIL!],
        ["MAPS", "MAPS", local ? MEDIA.pmaxShares.MAPS! * 3 : 0],
      ];
      const tot = ch.reduce((s, x) => s + x[2], 0) || 1;
      for (const [chn, net, w] of ch) {
        if (w <= 0) continue;
        const base = chn === "YOUTUBE" ? { cpm: gp.youtube.cpm, ctr: gp.youtube.ctr, cvr: gp.display.cvr } : chn === "DISPLAY" ? gp.display : gp.demandGen;
        units.push({
          key: `PM:${agId}:${chn}`, groupId: agId, channel: chn, network: net,
          capDaily: a.reach * (MEDIA.imprPerPersonDay[chn] ?? 0.02) * (w / tot), cpm: base.cpm * 0.9 * n(0.06),
          ctr: base.ctr * q * (videos === 0 && chn === "YOUTUBE" ? 0.6 : 1), cvr: base.cvr * (audSignal ? 1.25 : 1) * 1.15,
          vtc: chn === "YOUTUBE" ? MEDIA.videoVtcRate : MEDIA.displayVtcRate, viewRate: chn === "YOUTUBE" ? gp.youtube.viewRate : 0, cpv: gp.youtube.cpv,
          q, weight: w / tot, reach: a.reach, remarketing: false, adFormat: chn === "YOUTUBE" ? "SKIPPABLE_IN_STREAM" : undefined,
        });
      }
    }
    // Lead gen PMax without a feed leans harder on non-search inventory (the classic "PMax spends on Display" lesson).
    const leadGen = brand.businessModel !== "ecommerce" && brand.businessModel !== "subscription_ecommerce";
    return units.length ? { kind: "PMAX", units, budgetShare: leadGen ? 0.42 : 0.22, freqCapPerDay } : null;
  }
  if (c.type === "SEARCH" && cp.displayExpansion && cp.smart) {
    for (const g of groupsOf()) {
      if (!cp.ads[g.id]) continue;
      units.push({
        key: `DX:${g.id}`, groupId: g.id, channel: "DISPLAY", network: "DISPLAY", capDaily: US_ADULTS * clamp(geo, 0, 1) * 0.0004, cpm: gp.display.cpm * 1.2,
        ctr: gp.display.ctr * 1.4, cvr: gp.display.cvr * 1.5, vtc: MEDIA.displayVtcRate, viewRate: 0, cpv: 0, q: 1, weight: 1, reach: US_ADULTS * 0.02, remarketing: false,
      });
    }
    return units.length ? { kind: "EXPANSION", units, budgetShare: 0.06, freqCapPerDay } : null;
  }
  return null;
}

/** Placements shown in the placement report (fictional sites / apps / channels, seeded per vertical). */
export const PLACEMENT_POOL: Record<string, string[]> = {
  DISPLAY: ["dailyweatherwatch.example", "recipebox-daily.example", "localnewsnow.example", "mobile app: Word Puzzle Blitz (Google Play)", "mobile app: Tile Match Garden (App Store)", "budgetsavvyhome.example", "trailreports.example", "techgadgetreview.example", "mobile app: Sudoku Daily Pro (Google Play)", "familyhealthtips.example", "sportsscoreboard.example", "diyhomefix.example"],
  YOUTUBE: ["youtube.com/@weekendtrailtalk", "youtube.com/@homecookdiaries", "youtube.com/@gadgetbench", "youtube.com/@morningworkout", "youtube.com/@cityvlogs", "youtube.com/@kidstoonhub", "youtube.com/@moneybasics", "youtube.com/@gamingcorner"],
  DISCOVER: ["Discover feed"],
  GMAIL: ["Gmail: Promotions tab", "Gmail: Social tab"],
  MAPS: ["Google Maps"],
  APP_STORE: ["Google Play"],
};
