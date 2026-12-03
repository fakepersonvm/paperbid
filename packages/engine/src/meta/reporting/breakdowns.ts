// OWNER: meta delivery team. Delivery breakdowns (Ads Manager "Breakdown" > By delivery / By time).
//
// To keep state small (docs/ARCHITECTURE.md: < 3 MB for a busy 90-day account) breakdowns are not
// stored as segment rows. Each ad-day total row is split deterministically at read time with the same
// model delivery used: the ad set's targeting and the brand's best-customer demographics (age/gender),
// its locations (country/region), its placement mix (platform/position/device) and the hourly pacing
// curve (time of day). Shares get stable per-ad-day noise, and every split sums exactly to the total.
// Supported breakdowns and labels: spec/reporting.ts BREAKDOWNS (Meta Business Help Center, "About
// breakdowns", https://www.facebook.com/business/help/1012583195515279, verified 2026-11).

import type { Metrics, SimState, StatRow } from "../../core/types.ts";
import { accountMidnight } from "../../core/clock.ts";
import type { MetaAdSet, MetaCampaign } from "../types.ts";
import { AGE_BUCKETS } from "../spec/reporting.ts";
import { PLACEMENTS } from "../spec/placements.ts";
import { ALL_LOCATIONS } from "../spec/targeting.ts";
import { META_US_AGE_SHARE, META_US_FEMALE_SHARE } from "../../market/benchmarks.ts";
import { META_US_REGIONS } from "../../market/meta-taxonomy.ts";
import { adSetProfile } from "../delivery/profile.ts";
import { deliveryHourWeights } from "../delivery/attribution.ts";
import { locationAdults } from "../delivery/audience.ts";
import { allocateInt, allocateMoney, hashLognormal, isMoneyKey } from "../delivery/util.ts";
import { createRng, hash, type Rng } from "../../core/rng.ts";
import { brandForAccount, memo } from "../delivery/cache.ts";
import { splitKey } from "./visible.ts";

/** Breakdown id -> output keys (Insights API breakdown names). */
export const BREAKDOWN_KEYS: Record<string, string[]> = {
  age: ["age"],
  gender: ["gender"],
  age_gender: ["age", "gender"],
  country: ["country"],
  region: ["region"],
  publisher_platform: ["publisher_platform"],
  placement: ["publisher_platform", "platform_position"],
  platform_and_device: ["publisher_platform", "platform_position", "impression_device"],
  device_platform: ["device_platform"],
  impression_device: ["impression_device"],
  hourly_advertiser: ["hourly_stats_aggregated_by_advertiser_time_zone"],
  product_id: ["product_id"],
  hourly_viewer: ["hourly_stats_aggregated_by_audience_time_zone"],
};

/** Which breakdowns can be combined (one family at a time, like Ads Manager). */
export const BREAKDOWN_FAMILY: Record<string, string> = {
  age: "demo",
  gender: "demo",
  age_gender: "demo",
  country: "geo",
  region: "geo",
  publisher_platform: "placement",
  placement: "placement",
  platform_and_device: "placement",
  device_platform: "placement",
  impression_device: "placement",
  hourly_advertiser: "time",
  hourly_viewer: "time",
  product_id: "product",
};

export interface Segment {
  /** Output values, e.g. {age:"25-34", gender:"female"}. */
  values: Record<string, string>;
  /** Share of impressions. */
  imp: number;
  /** Relative cost per impression (spend share = imp * cpm). */
  cpm: number;
  /** Relative click-through rate. */
  ctr: number;
  /** Relative conversion rate per click. */
  cvr: number;
}

function ageGenderSegments(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet): Segment[] {
  const brand = brandForAccount(state, adSet.accountId);
  const a = adSet.audience;
  const adv = a.advantageAudience;
  const ageMin = adv ? Math.max(18, a.minAgeControl) : a.ageMin;
  const ageMax = adv ? 65 : a.ageMax;
  const genders = adv || a.gender === "all" ? ["female", "male"] : a.gender === "women" ? ["female"] : ["male"];
  const lo = [18, 25, 35, 45, 55, 65];
  const hi = [24, 34, 44, 54, 64, 90];
  const out: Segment[] = [];
  AGE_BUCKETS.forEach((band, i) => {
    const from = Math.max(lo[i]!, ageMin);
    const to = Math.min(hi[i]!, ageMax >= 65 ? 90 : ageMax);
    if (to < from) return;
    const pop = META_US_AGE_SHARE[band] * ((to - from + 1) / (hi[i]! - lo[i]! + 1));
    for (const g of genders) {
      const gShare = g === "female" ? META_US_FEMALE_SHARE : 1 - META_US_FEMALE_SHARE;
      const cell = brand?.meta.ageGender.find((c) => c.age === band);
      const fit = cell ? (g === "female" ? cell.female : cell.male) / Math.max(0.001, META_US_AGE_SHARE[band] * gShare) : 1;
      // Delivery leans toward people likely to convert (stronger with Advantage+ audience).
      const lean = Math.pow(Math.max(0.05, fit), adv ? 0.75 : 0.45);
      out.push({
        values: { age: band, gender: g },
        imp: pop * gShare * lean * 0.985,
        cpm: band === "25-34" || band === "35-44" ? 1.1 : band === "65+" ? 0.82 : band === "18-24" ? 0.9 : 1,
        ctr: band === "65+" ? 1.15 : band === "18-24" ? 0.85 : 1,
        cvr: Math.pow(Math.max(0.05, fit), 0.45),
      });
    }
  });
  // A small share of people don't share a gender with Meta.
  if (genders.length === 2) out.push({ values: { age: AGE_BUCKETS[2]!, gender: "unknown" }, imp: 0.015, cpm: 1, ctr: 0.9, cvr: 0.9 });
  void campaign;
  return out;
}

function geoSegments(adSet: MetaAdSet, kind: "country" | "region"): Segment[] {
  const inc = adSet.audience.locations.include;
  const acc = new Map<string, number>();
  for (const l of inc) {
    if (kind === "country") acc.set(l.countryCode, (acc.get(l.countryCode) ?? 0) + locationAdults(l));
    else if (l.type === "country") {
      if (l.countryCode === "US") for (const r of META_US_REGIONS) acc.set(r.name, (acc.get(r.name) ?? 0) + r.adults);
      else acc.set(l.name, (acc.get(l.name) ?? 0) + locationAdults(l));
    } else if (l.type === "region") acc.set(l.name, (acc.get(l.name) ?? 0) + locationAdults(l));
    else {
      const spec = ALL_LOCATIONS.find((x) => x.key === l.key);
      const region = spec?.name.split(", ")[1] ?? l.name;
      acc.set(region, (acc.get(region) ?? 0) + locationAdults(l));
    }
  }
  return [...acc.entries()].map(([k, adults]) => {
    const spec = kind === "country" ? ALL_LOCATIONS.find((x) => x.key === k) : ALL_LOCATIONS.find((x) => x.type === "region" && x.name === k);
    const cpm = spec?.cpmIndex ?? 1;
    return { values: { [kind]: k }, imp: adults / Math.sqrt(cpm), cpm, ctr: 1, cvr: 1 };
  });
}

const DESKTOP_POSITIONS = new Set(["facebook:feed", "facebook:right_hand_column", "facebook:marketplace", "facebook:search", "facebook:instream_video", "facebook:video_feeds"]);

function placementSegments(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet, date: string, keys: string[]): Segment[] {
  const prof = adSetProfile(state, campaign, adSet, date);
  if (!prof) return [];
  const avgCpm = prof.cpm || 1;
  const avgCtr = prof.ctr || 0.01;
  const devices = adSet.placements.devices;
  const os = adSet.placements.mobileOs;
  const out: Segment[] = [];
  for (const p of prof.placements) {
    const info = PLACEMENTS[p.position];
    const desktopShare = devices === "mobile" ? 0 : devices === "desktop" ? 1 : DESKTOP_POSITIONS.has(p.position) ? (p.position === "facebook:right_hand_column" ? 1 : 0.16) : 0;
    const deviceCells: [string, string, number][] = [];
    const mob = 1 - desktopShare;
    if (mob > 0) {
      const ios = os === "android" ? 0 : os === "ios" ? 1 : 0.55;
      deviceCells.push(["mobile_app", "iphone", mob * ios * 0.95], ["mobile_app", "android_smartphone", mob * (1 - ios) * 0.95], ["mobile_web", ios > 0.5 ? "iphone" : "android_smartphone", mob * 0.03], ["mobile_app", "ipad", mob * ios * 0.02], ["mobile_app", "android_tablet", mob * (1 - ios) * 0.01]);
    }
    if (desktopShare > 0) deviceCells.push(["desktop", "desktop", desktopShare]);
    for (const [dp, dev, share] of deviceCells) {
      if (share <= 0) continue;
      const v: Record<string, string> = {};
      if (keys.includes("publisher_platform")) v.publisher_platform = info.platform;
      if (keys.includes("platform_position")) v.platform_position = info.position;
      if (keys.includes("impression_device")) v.impression_device = dev;
      if (keys.includes("device_platform")) v.device_platform = dp;
      out.push({ values: v, imp: p.share * share, cpm: (p.cpm / avgCpm) * (dp === "desktop" ? 1.25 : 1), ctr: (p.ctr / avgCtr) * (dp === "desktop" ? 0.9 : 1), cvr: dp === "desktop" ? 1.35 : dp === "mobile_web" ? 0.9 : 1 });
    }
  }
  // Merge duplicate value combinations (e.g. platform-only breakdowns).
  const merged = new Map<string, Segment>();
  for (const s of out) {
    const k = JSON.stringify(s.values);
    const m = merged.get(k);
    if (!m) merged.set(k, { ...s });
    else {
      const t = m.imp + s.imp;
      m.cpm = (m.cpm * m.imp + s.cpm * s.imp) / t;
      m.ctr = (m.ctr * m.imp + s.ctr * s.imp) / t;
      m.cvr = (m.cvr * m.imp + s.cvr * s.imp) / t;
      m.imp = t;
    }
  }
  return [...merged.values()];
}

function hourSegments(state: SimState, adSet: MetaAdSet, date: string, key: string): Segment[] {
  const brand = brandForAccount(state, adSet.accountId);
  if (!brand) return [];
  const w = deliveryHourWeights(brand);
  const nowMs = Date.parse(state.now);
  const day = Date.parse(accountMidnight(state, adSet.accountId, date)); // hours are account-local
  const demand = brand.seasonality.hourly;
  const dsum = demand.reduce((a, b) => a + b, 0) || 1;
  return w
    .map((x, h) => ({
      values: { [key]: `${String(h).padStart(2, "0")}:00:00 - ${String(h).padStart(2, "0")}:59:59` },
      imp: day + (h + 1) * 3_600_000 <= nowMs ? x : 0,
      cpm: 0.94 + 0.06 * ((demand[h] ?? 1) / dsum) * 24,
      ctr: 0.9 + 0.2 * ((demand[h] ?? 1) / dsum) * 24 * 0.5,
      cvr: 0.85 + 0.3 * ((demand[h] ?? 1) / dsum) * 24 * 0.5,
    }))
    .filter((s) => s.imp > 0);
}

/** Advantage+ catalog ads: delivery by product (popularity within the ad set's product set). */
function productSegments(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet): Segment[] {
  const set = adSet.productSetId ? state.meta.productSets[adSet.productSetId] : undefined;
  const catalogId = campaign.catalogId ?? set?.catalogId ?? null;
  if (!catalogId) return [{ values: { product_id: "unknown" }, imp: 1, cpm: 1, ctr: 1, cvr: 1 }];
  let products = Object.values(state.meta.products).filter((p) => p.catalogId === catalogId && p.reviewStatus === "approved" && p.availability !== "out of stock" && p.availability !== "discontinued");
  if (set?.productIds) products = products.filter((p) => set.productIds!.includes(p.id));
  products = products.sort((a, b) => b.popularity - a.popularity || (a.id < b.id ? -1 : 1)).slice(0, 25);
  if (!products.length) return [{ values: { product_id: "unknown" }, imp: 1, cpm: 1, ctr: 1, cvr: 1 }];
  return products.map((p) => ({ values: { product_id: `${p.retailerId}, ${p.title}` }, imp: Math.max(0.02, p.popularity), cpm: 1, ctr: 0.8 + Math.max(0.02, p.popularity) * 0.4, cvr: p.salePrice ? 1.2 : 1 }));
}

/** Segments (with relative rates) for a breakdown of one ad set on one date. */
export function segmentsFor(state: SimState, campaign: MetaCampaign, adSet: MetaAdSet, date: string, breakdown: string): Segment[] {
  return memo(state, `seg|${adSet.id}|${date}|${breakdown}|${state.now.slice(0, 13)}`, () => {
    const keys = BREAKDOWN_KEYS[breakdown] ?? [];
    let segs: Segment[];
    switch (breakdown) {
      case "age":
      case "gender":
      case "age_gender": {
        segs = ageGenderSegments(state, campaign, adSet);
        if (breakdown !== "age_gender") {
          const k = breakdown;
          const merged = new Map<string, Segment>();
          for (const s of segs) {
            const v = s.values[k]!;
            const m = merged.get(v);
            if (!m) merged.set(v, { ...s, values: { [k]: v } });
            else {
              const t = m.imp + s.imp;
              m.cpm = (m.cpm * m.imp + s.cpm * s.imp) / t;
              m.ctr = (m.ctr * m.imp + s.ctr * s.imp) / t;
              m.cvr = (m.cvr * m.imp + s.cvr * s.imp) / t;
              m.imp = t;
            }
          }
          segs = [...merged.values()];
        }
        break;
      }
      case "country":
      case "region":
        segs = geoSegments(adSet, breakdown);
        break;
      case "hourly_advertiser":
      case "hourly_viewer":
        segs = hourSegments(state, adSet, date, keys[0]!);
        break;
      case "product_id":
        segs = productSegments(state, campaign, adSet);
        break;
      default:
        segs = placementSegments(state, campaign, adSet, date, keys);
    }
    return segs;
  });
}

const IMPRESSION_KEYS = new Set(["impressions", "reach", "video_plays", "video_2s_continuous_views", "video_3s_views", "video_p25", "video_p50", "video_p75", "video_p95", "video_p100", "thruplays", "video_avg_watch_seconds_sum", "estimated_ad_recallers", "post_reactions", "post_comments", "post_shares", "post_saves", "page_likes", "event_responses", "reminders_set"]);

/** Deterministic multinomial split of a small count (largest-remainder rounding for big counts). */
function splitCount(rng: Rng, n: number, weights: number[]): number[] {
  if (n >= 2000) return allocateInt(n, weights);
  let rest = weights.reduce((a, b) => a + Math.max(0, b), 0);
  const out = weights.map(() => 0);
  if (rest <= 0 || n <= 0) return out;
  let left = Math.round(n);
  for (let i = 0; i < weights.length && left > 0; i++) {
    const w = Math.max(0, weights[i]!);
    const x = i === weights.length - 1 ? left : rng.binomial(left, rest > 0 ? Math.min(1, w / rest) : 0);
    out[i] = x;
    left -= x;
    rest -= w;
  }
  return out;
}

/** Split one row's (visible) metrics into segments. Deterministic; sums equal the totals and nested
 * click windows stay nested in every segment (1-day <= 7-day <= 28-day). */
export function splitRow(state: SimState, row: StatRow, metrics: Metrics, segs: Segment[]): { values: Record<string, string>; metrics: Metrics }[] {
  if (!segs.length) return [];
  const key = (s: Segment) => JSON.stringify(s.values);
  const noise = segs.map((s) => hashLognormal(0.12, state.seed, "seg", row.adId ?? "", row.date, key(s)));
  const wImp = segs.map((s, i) => s.imp * noise[i]!);
  const wSpend = segs.map((s, i) => wImp[i]! * s.cpm);
  const wClick = segs.map((s, i) => wImp[i]! * s.ctr);
  const wConv = segs.map((s, i) => wClick[i]! * s.cvr);
  const rng = createRng(hash(state.seed, "split", row.adId ?? "", row.date, segs.length, segs.map(key).join()));
  const out = segs.map((s) => ({ values: s.values, metrics: {} as Metrics }));
  const put = (i: number, k: string, x: number) => {
    if (x) out[i]!.metrics[k] = (out[i]!.metrics[k] ?? 0) + x;
  };
  // Conversion families: <metric>@<window> (+ matching value metric).
  const families = new Map<string, Record<string, number>>();
  for (const [k, v] of Object.entries(metrics)) {
    if (!v) continue;
    const [base, w] = splitKey(k);
    if (w && !isMoneyKey(base)) {
      let f = families.get(base);
      if (!f) families.set(base, (f = {}));
      f[w] = v;
      continue;
    }
    if (w) continue; // value metrics follow their counts below
    const weights = k === "spend" ? wSpend : base === "leads_on_facebook" || base === "conversion_leads" || base === "messaging_conversations_started" || base === "calls_placed" ? wConv : IMPRESSION_KEYS.has(base) ? wImp : wClick;
    const parts = isMoneyKey(k) ? allocateMoney(v, weights) : splitCount(rng, v, weights);
    parts.forEach((x, i) => put(i, k, x));
  }
  const VALUE_OF: Record<string, string> = { purchases: "purchase_value", adds_to_cart: "adds_to_cart_value", checkouts_initiated: "checkouts_initiated_value", subscriptions: "subscriptions_value", app_purchases: "app_purchase_value", in_store_purchases: "in_store_purchase_value", custom_conversions: "custom_conversion_value", conversions: "conversion_value" };
  for (const [base, f] of families) {
    const valueKey = VALUE_OF[base];
    const c28 = Math.max(f["28d_click"] ?? 0, f["7d_click"] ?? 0, f["1d_click"] ?? 0);
    // Assign each 28-day click conversion to a segment, then the 7-day and 1-day subsets are its first units.
    const units: number[] = [];
    const alloc = splitCount(rng, c28, wConv);
    alloc.forEach((n, i) => {
      for (let j = 0; j < n; j++) units.push(i);
    });
    for (let i = units.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [units[i], units[j]] = [units[j]!, units[i]!];
    }
    for (const w of ["1d_click", "7d_click", "28d_click"] as const) {
      const n = f[w] ?? 0;
      if (!n) continue;
      const counts = segs.map(() => 0);
      for (const u of units.slice(0, n)) counts[u]! += 1;
      counts.forEach((x, i) => put(i, `${base}@${w}`, x));
      const total = valueKey ? metrics[`${valueKey}@${w}`] : undefined;
      if (valueKey && total) allocateMoney(total, counts).forEach((x, i) => put(i, `${valueKey}@${w}`, x));
    }
    for (const w of ["1d_ev", "1d_view"] as const) {
      const n = f[w] ?? 0;
      if (!n) continue;
      const counts = splitCount(rng, n, wConv);
      counts.forEach((x, i) => put(i, `${base}@${w}`, x));
      const total = valueKey ? metrics[`${valueKey}@${w}`] : undefined;
      if (valueKey && total) allocateMoney(total, counts).forEach((x, i) => put(i, `${valueKey}@${w}`, x));
    }
  }
  return out.filter((o) => Object.keys(o.metrics).length > 0);
}
