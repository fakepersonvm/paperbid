// OWNER: meta delivery team. "Estimated audience size" for an ad set's targeting, plus the effective
// delivery pool the auction draws from (Advantage+ audience and the relaxation toggles can go beyond
// the narrow definition, like they do on Meta).
//
// Ads Manager shows a rounded range ("1.2M - 1.4M") and an "Audience definition" note; estimates are
// "not designed to match" actual reach (Meta Business Help Center, "About estimated audience size",
// https://www.facebook.com/business/help/1665333080167380, verified 2026-11). Since 2021 Meta shows
// ranges rather than point estimates (https://developers.facebook.com/blog/post/2021/09/30/updates-potential-reach-pre-campaign-estimates/).
//
// EXPORTED CONTRACT (used by the commands team to seed adSet.audienceSize):
//   estimateAudienceSize(state, accountId, targeting, opts?) => AudienceSizeEstimate

import type { SimState } from "../../core/types.ts";
import type { FullBrand, SpecialAdCategory } from "../../market/types.ts";
import { META_US_AGE_SHARE, META_US_FEMALE_SHARE } from "../../market/benchmarks.ts";
import { META_COUNTRIES, META_US_METROS, META_US_REGIONS } from "../../market/meta-taxonomy.ts";
import type { MetaAudienceTargeting, MetaGeoLocation, MetaPlacementSettings } from "../types.ts";
import { ALL_LOCATIONS, DETAILED_TARGETING_OPTIONS } from "../spec/targeting.ts";
import { AUDIENCE_LIMITS } from "../spec/audiences.ts";
import { RESTRICTED_CATEGORY_RULES } from "../spec/special-ad-categories.ts";
import type { MetaSpecialAdCategory } from "../spec/special-ad-categories.ts";
import { brandForAccount } from "./cache.ts";
import { clamp } from "./util.ts";


/**
 * Delivery optimization vs targeting (simulated). Meta's delivery system concentrates any audience
 * on the people most likely to take the optimized action, so a broad audience already reaches the
 * brand's best demographics and interests. Hand-picked age/gender/interests therefore only beat
 * broad when they're more selective than the algorithm would be, and lose when they exclude the
 * brand's buyers. In 2025-26 tests broad / Advantage+ audience matches or beats detailed targeting
 * on cost per result (Meta reports 33% lower cost per result in its own 2023 test; Jon Loomer's
 * A/B test found a small, not significant edge for Advantage+ audience).
 * https://www.jonloomer.com/test-results-advantage-plus-audience-detailed-targeting-lookalikes/
 * https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/reference/advantage-targeting
 *
 * Model: a = raw affinity of the targeting (demographic fit x interests); best = what perfect
 * targeting would get (brand's top interest x 1.15 demographic fit); the algorithm adds
 * concentration algo = 1 + (best - 1) x ALGO_SHARE on a broad pool, less on small pools and less
 * when the targeting is already selective. Reported affinity is relative to broad (broad = 1), so
 * brand benchmarks stay calibrated to broad delivery. Custom audiences (real intent signals the
 * algorithm can't recreate) multiply on top.
 */
export const ALGO_SHARE = 0.9;

export function deliveryAffinity(a: number, best: number, pool: number): number {
  const algo = 1 + Math.max(0, best - 1) * ALGO_SHARE;
  const poolFactor = 1 - 0.08 * clamp(Math.log10(50_000_000 / Math.max(1, pool)), 0, 3);
  const selectivity = clamp((a - 1) / Math.max(0.01, best - 1), 0, 1);
  const eff = a * (1 + (algo - 1) * poolFactor * (1 - selectivity));
  return eff / algo;
}

/** Best raw targeting affinity a brand could reach (top interest/behavior x a strong demographic fit). */
export function brandBestAffinity(brand: FullBrand | null | undefined): number {
  const top = Math.max(1.2, ...[...(brand?.meta.interests ?? []), ...(brand?.meta.behaviors ?? [])].map((t) => t.affinity));
  return top * 1.15;
}
export interface AudienceSizeEstimate {
  /** Rounded range as Ads Manager shows it. lower 0 / upper 1000 = "Below 1,000". */
  lower: number;
  upper: number;
  /** Point estimate (not shown in Ads Manager). */
  estimate: number;
  /** Audience definition gauge. */
  breadth: "specific" | "defined" | "broad";
  /** True when the audience is too small to deliver (< 1,000). */
  tooNarrow: boolean;
  /** Audience definition note, e.g. "Your audience selection is fairly broad." */
  label: string;
  warnings: string[];
  /** CTR/CVR multiplier from how well the targeting matches the brand's best customers (1 = broad). */
  affinity: number;
  /** People the delivery system can actually reach (Advantage+ audience / relaxation may expand). */
  deliveryPool: number;
}

const AGES: [keyof typeof META_US_AGE_SHARE, number, number][] = [
  ["18-24", 18, 24],
  ["25-34", 25, 34],
  ["35-44", 35, 44],
  ["45-54", 45, 54],
  ["55-64", 55, 64],
  ["65+", 65, 90],
];

/** Share of Meta adults between ages min..max (65 = 65+). */
export function ageShare(min: number, max: number): number {
  let share = 0;
  for (const [band, lo, hi] of AGES) {
    const a = Math.max(lo, min);
    const b = Math.min(hi, max >= 65 ? 90 : max);
    if (b < a) continue;
    share += META_US_AGE_SHARE[band] * ((b - a + 1) / (hi - lo + 1));
  }
  return share;
}

const PLATFORM_REACH: Record<string, number> = { facebook: 0.82, instagram: 0.72, audience_network: 0.55, messenger: 0.5, threads: 0.24, whatsapp: 0.35 };

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function nearestMetro(lat: number, lng: number) {
  let best: (typeof META_US_METROS)[number] | null = null;
  let bestD = Infinity;
  for (const m of META_US_METROS) {
    const d = haversineMiles(lat, lng, m.lat, m.lng);
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return bestD <= 40 ? best : null;
}

const toMiles = (loc: MetaGeoLocation) => (loc.radius === null ? null : loc.radiusUnit === "kilometer" ? loc.radius * 0.621 : loc.radius);

/** Adults on Meta in one location (approximate). */
export function locationAdults(loc: MetaGeoLocation, minRadiusMiles = 0): number {
  if (loc.type === "country") {
    const m = META_COUNTRIES.find((c) => c.code === loc.countryCode);
    if (m) return m.adults;
    const s = ALL_LOCATIONS.find((l) => l.key === loc.key);
    return Math.round((s?.population ?? 5_000_000) * 0.9);
  }
  if (loc.type === "region") {
    const m = META_US_REGIONS.find((r) => r.key === loc.key);
    if (m) return m.adults;
    const s = ALL_LOCATIONS.find((l) => l.key === loc.key);
    return Math.round((s?.population ?? 2_000_000) * 0.9);
  }
  let miles = toMiles(loc);
  if (miles !== null) miles = clamp(Math.max(miles, minRadiusMiles), 1, 50);
  const spec = ALL_LOCATIONS.find((l) => l.key === loc.key);
  let lat = spec?.lat;
  let lng = spec?.lng;
  if (loc.type === "pin" && loc.key.startsWith("pin:")) {
    const [a, b] = loc.key.slice(4).split(",").map(Number);
    lat = a;
    lng = b;
  }
  const metro = lat !== undefined && lng !== undefined ? nearestMetro(lat, lng) : null;
  if (metro) {
    // City alone (no radius) is roughly the metro core; radius scales with area, sub-quadratically.
    const r = miles ?? 10;
    return Math.round(metro.adults25mi * Math.pow(r / 25, 1.5));
  }
  if (loc.type === "zip") {
    const r = miles ?? 0;
    return Math.round(24_000 * (r > 0 ? Math.pow(1 + r / 4, 1.6) : 1));
  }
  const base = spec ? spec.population * 0.78 : loc.type === "pin" ? 40_000 : 80_000;
  const r = miles ?? 0;
  return Math.round(base * (r > 0 ? Math.pow(Math.max(r, 3) / 10, 1.3) : 1));
}

function roundSig(n: number, mode: "down" | "up"): number {
  if (n <= 0) return 0;
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 1));
  return (mode === "down" ? Math.floor(n / mag) : Math.ceil(n / mag)) * mag;
}

export interface EstimateOptions {
  specialAdCategories?: (MetaSpecialAdCategory | SpecialAdCategory)[];
  placements?: MetaPlacementSettings | null;
  /** Override the brand (used by previews before an account exists). */
  brand?: FullBrand | null;
}

/** Estimated audience size for a targeting spec in an ad account (pure, deterministic). */
export function estimateAudienceSize(state: SimState, accountId: string, targeting: MetaAudienceTargeting, opts: EstimateOptions = {}): AudienceSizeEstimate {
  const brand = opts.brand ?? brandForAccount(state, accountId);
  const warnings: string[] = [];
  // Housing, employment and financial products restrict targeting; political ads don't.
  const special = (opts.specialAdCategories ?? []).some((c) => c === "HOUSING" || c === "EMPLOYMENT" || c === "FINANCIAL_PRODUCTS_SERVICES");
  const minRadius = special ? RESTRICTED_CATEGORY_RULES.minRadiusMiles : 0;

  // ---- Locations (audience control) ----
  const inc = targeting.locations.include;
  const countries = new Set(inc.filter((l) => l.type === "country").map((l) => l.countryCode));
  const regions = new Set(inc.filter((l) => l.type === "region").map((l) => l.key));
  let location = 0;
  for (const l of inc) {
    if (l.type !== "country" && countries.has(l.countryCode)) continue; // inside an included country
    if ((l.type === "city" || l.type === "zip" || l.type === "pin" || l.type === "dma") && l.countryCode === "US") {
      const spec = ALL_LOCATIONS.find((x) => x.key === l.key);
      const regionKey = spec?.name.split(", ")[1];
      const regionOpt = regionKey ? ALL_LOCATIONS.find((x) => x.type === "region" && x.name === regionKey) : undefined;
      if (regionOpt && regions.has(regionOpt.key)) continue;
    }
    if (special && l.type !== "country" && l.type !== "region" && (toMiles(l) ?? 0) < minRadius) {
      warnings.push(`Special ad categories require a location radius of at least ${minRadius} miles.`);
    }
    location += locationAdults(l, minRadius);
  }
  for (const l of targeting.locations.exclude) location -= Math.min(location * 0.9, locationAdults(l));
  if (!inc.length) location = 0;
  location = Math.max(0, location);

  // ---- Age and gender ----
  let ageMin = targeting.ageMin;
  let ageMax = targeting.ageMax;
  let gender = targeting.gender;
  if (special) {
    if (ageMin !== 18 || ageMax !== 65 || gender !== "all") warnings.push("Age and gender can't be changed for ads in a special ad category. Using 18 - 65+ and all genders.");
    ageMin = 18;
    ageMax = 65;
    gender = "all";
  }
  const adv = targeting.advantageAudience;
  const hardMinAge = adv ? Math.max(18, Math.min(25, targeting.minAgeControl || 18)) : ageMin;
  const genderShare = gender === "all" ? 1 : gender === "women" ? META_US_FEMALE_SHARE : 1 - META_US_FEMALE_SHARE;
  const locAge = location * ageShare(hardMinAge, 65);
  const narrowAgeGender = location * ageShare(ageMin, ageMax) * genderShare;

  // Brand demographic fit of the chosen age/gender (performance multiplier).
  let demoFit = 0;
  for (const cell of brand?.meta.ageGender ?? []) {
    const [, lo, hi] = AGES.find((a) => a[0] === cell.age)!;
    if (hi < ageMin || lo > (ageMax >= 65 ? 90 : ageMax)) continue;
    if (gender !== "men") demoFit += cell.female;
    if (gender !== "women") demoFit += cell.male;
  }
  const demoAffinity = brand?.meta.ageGender.length ? clamp(demoFit / Math.max(0.05, ageShare(ageMin, ageMax) * genderShare), 0.5, 1.6) : 1;

  // ---- Detailed targeting (OR within a group, AND across groups) ----
  const US = 238_000_000;
  let pool = narrowAgeGender;
  let affinity = demoAffinity;
  const groups = targeting.detailedTargeting.filter((g) => g.length);
  if (groups.length) {
    const groupShare = (g: typeof groups[number]) => {
      const ps = g
        .map((it) => DETAILED_TARGETING_OPTIONS.find((o) => o.id === it.id || o.name === it.name)?.sizeUS ?? 15_000_000)
        .map((s) => Math.min(0.9, s / US))
        .sort((a, b) => b - a);
      let u = ps[0] ?? 1;
      for (const p of ps.slice(1)) u = u + (1 - u) * p * 0.55;
      return Math.min(1, u);
    };
    const itemAffinity = (it: { id: string; name: string }) => {
      const own = [...(brand?.meta.interests ?? []), ...(brand?.meta.behaviors ?? [])].find((t) => t.name.toLowerCase() === it.name.toLowerCase());
      if (own) return own.affinity;
      const o = DETAILED_TARGETING_OPTIONS.find((x) => x.id === it.id || x.name === it.name);
      const v = brand ? String(brand.vertical) : "";
      return o?.verticals?.some((x) => v.includes(x) || x.includes(v.split("_")[0] ?? "")) ? 1.12 : 0.92;
    };
    pool *= groupShare(groups[0]!);
    affinity *= groups[0]!.reduce((a, it) => a + itemAffinity(it), 0) / groups[0]!.length;
    for (const g of groups.slice(1)) {
      pool *= Math.min(1, groupShare(g) * 1.35);
      affinity *= 1 + (g.reduce((a, it) => a + itemAffinity(it), 0) / g.length - 1) * 0.6;
    }
  }

  // Delivery optimization: relative to what the algorithm finds on its own in a broad audience.
  affinity = deliveryAffinity(affinity, brandBestAffinity(brand), pool);

  // ---- Custom and lookalike audiences ----
  const sizeOf = (id: string) => {
    const a = state.meta.customAudiences[id];
    if (!a || a.status === "deleted") return 0;
    if (!a.size) return 0;
    return (a.size.lower + a.size.upper) / 2;
  };
  const caIds = targeting.customAudienceIds;
  if (caIds.length) {
    const lal = caIds.filter((id) => state.meta.customAudiences[id]?.type === "lookalike");
    const own = caIds.filter((id) => state.meta.customAudiences[id]?.type !== "lookalike");
    const ownSize = own.reduce((a, id) => a + sizeOf(id), 0) * (location > 0 ? Math.min(1, location / US + 0.15) : 1);
    // New lookalikes (no country picked) are sized on the ad set's own locations: the top x% of the people there.
    // Older lookalikes that picked countries keep their own size.
    const lalPeople = (id: string) => {
      const l = state.meta.customAudiences[id];
      if (!l || l.status === "deleted" || !l.size || !l.lookalike) return sizeOf(id);
      if (l.lookalike.countries.length) return sizeOf(id);
      return location * Math.max(0.01, (l.lookalike.endPercent - l.lookalike.startPercent) / 100);
    };
    const lalSize = lal.reduce((a, id) => a + lalPeople(id), 0) * ageShare(ageMin, ageMax) * genderShare;
    const ca = Math.min(narrowAgeGender, ownSize + lalSize);
    pool = groups.length ? ca * Math.min(1, pool / Math.max(1, narrowAgeGender) * 1.5) : ca;
    affinity *= own.length ? 1.7 : 1.35;
  }
  for (const id of targeting.excludedCustomAudienceIds) pool = Math.max(0, pool - sizeOf(id) * (location / US));
  if (targeting.languages.length) pool *= 0.85;
  const narrowed = pool;

  // ---- Advantage+ audience: inputs become suggestions; delivery may go broader ----
  let deliveryPool = narrowed;
  if (adv) {
    const broad = locAge * 0.95;
    // The estimated audience size reflects the full eligible audience; suggestions are prioritized first.
    pool = Math.max(narrowed, broad);
    deliveryPool = pool;
    affinity = 1 + (affinity - 1) * 0.55;
  } else {
    if (targeting.advantageDetailedTargeting && groups.length) deliveryPool = Math.max(deliveryPool, narrowAgeGender * 0.55);
    if (targeting.advantageLookalike && caIds.some((id) => state.meta.customAudiences[id]?.type === "lookalike")) deliveryPool = Math.max(deliveryPool, narrowAgeGender * 0.4);
    if (targeting.advantageCustomAudience && caIds.length) deliveryPool = Math.max(deliveryPool, narrowAgeGender * 0.35);
  }

  // ---- Placements (manual placements on fewer platforms reach fewer people) ----
  let placementShare = 1;
  const pl = opts.placements;
  if (pl && pl.mode === "manual" && pl.positions.length) {
    const fams = [...new Set(pl.positions.map((p) => p.split(":")[0]!))];
    const rs = fams.map((f) => PLATFORM_REACH[f] ?? 0.3).sort((a, b) => b - a);
    placementShare = rs[0]!;
    for (const r of rs.slice(1)) placementShare += (1 - placementShare) * r * 0.5;
    placementShare = Math.min(1, placementShare / 0.92);
  }
  if (pl && pl.devices === "desktop") placementShare *= 0.32;
  else if (pl && pl.devices === "mobile") placementShare *= 0.96;
  if (pl && pl.mobileOs !== "all") placementShare *= pl.mobileOs === "ios" ? 0.52 : 0.47;

  const estimate = Math.round(pool * placementShare);
  deliveryPool = Math.round(deliveryPool * placementShare);
  const tooNarrow = estimate < AUDIENCE_LIMITS.sizeDisplayFloor;
  let breadth: AudienceSizeEstimate["breadth"];
  let label: string;
  if (tooNarrow) {
    breadth = "specific";
    label = "Your audience selection is too specific for your ads to be delivered. Try broadening your audience.";
  } else if (estimate < 200_000) {
    breadth = "specific";
    label = "Your audience selection is fairly specific.";
  } else if (estimate < 12_000_000) {
    breadth = "defined";
    label = "Your audience selection is well defined.";
  } else {
    breadth = "broad";
    label = "Your audience selection is fairly broad.";
  }
  if (special) warnings.unshift("Because your ad is in a special ad category, some audience selections are limited.");
  if (!inc.length) warnings.push("Select at least one location.");
  return {
    lower: tooNarrow ? 0 : roundSig(estimate * 0.86, "down"),
    upper: tooNarrow ? 1000 : roundSig(estimate * 1.01, "up"),
    estimate,
    breadth,
    tooNarrow,
    label,
    warnings: [...new Set(warnings)],
    affinity: Math.round(clamp(affinity, 0.4, 2.5) * 100) / 100,
    deliveryPool,
  };
}
