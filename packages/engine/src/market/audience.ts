// OWNER: market team. Meta "Estimated audience size" model.
// Ads Manager shows a range ("Estimated audience size: 2,500,000 - 2,900,000") and an audience
// definition note. Estimates are not designed to match exactly (Meta: "estimates may vary").
// https://www.facebook.com/business/help/1665333080167380 (About estimated audience size), verified 2026-11.

import { META_US_AGE_SHARE, META_US_FEMALE_SHARE } from "./benchmarks.ts";
import { META_COUNTRIES, META_US_METROS, META_US_REGIONS, findTargeting } from "./meta-taxonomy.ts";
import type { Brand, MetaPlacementId, SpecialAdCategory, TargetingAffinity } from "./types.ts";

export interface MetaAudienceInput {
  locations?: {
    countries?: string[];
    /** Region keys, e.g. "US-TX". */
    regions?: string[];
    /** Metro keys from META_US_METROS with a radius (miles). */
    metros?: { key: string; radiusMiles?: number }[];
    /** Radius around the brand's home metro (local brands). */
    radiusMiles?: number;
  };
  excludedRegions?: string[];
  /** 13-65 (65 means 65+). Meta's minimum is 18 for most ads in the US sim. */
  ageMin?: number;
  ageMax?: number;
  /** "all", ["female"], ["male"], or Meta API style [1] (men) / [2] (women). */
  genders?: "all" | ("male" | "female" | 1 | 2)[];
  /** Detailed targeting (ids or names), OR'ed together. */
  interests?: string[];
  /** Each inner list is a "Narrow audience" group (people must match one item in every group). */
  narrowing?: string[][];
  /** Detailed targeting exclusions. */
  exclusions?: string[];
  /** Included custom audience sizes (matched people). */
  customAudiences?: number[];
  excludedCustomAudiences?: number[];
  lookalike?: { country: string; ratio: number };
  advantagePlusAudience?: boolean;
  specialAdCategories?: SpecialAdCategory[];
  placements?: "advantage" | MetaPlacementId[];
}

export interface MetaAudienceEstimate {
  lower: number;
  upper: number;
  /** Point estimate used by delivery. */
  estimate: number;
  status: "too_narrow" | "specific" | "defined" | "broad";
  /** Ads Manager style note. */
  label: string;
  warnings: string[];
  breakdown: { location: number; afterAgeGender: number; afterTargeting: number; afterPlacements: number };
  /** Expected CTR/CVR multiplier from the chosen targeting (1 = broad). */
  affinity: number;
  /** Ignored inputs because of special ad categories. */
  restricted: string[];
}

const AGES: [keyof typeof META_US_AGE_SHARE, number, number][] = [
  ["18-24", 18, 24],
  ["25-34", 25, 34],
  ["35-44", 35, 44],
  ["45-54", 45, 54],
  ["55-64", 55, 64],
  ["65+", 65, 90],
];

const PLATFORM_REACH: Record<string, number> = { facebook: 0.82, instagram: 0.72, audience_network: 0.55, messenger: 0.5, threads: 0.24 };

function ageShare(min: number, max: number): number {
  let share = 0;
  for (const [band, lo, hi] of AGES) {
    const a = Math.max(lo, min);
    const b = Math.min(hi, max >= 65 ? 90 : max);
    if (b < a) continue;
    share += META_US_AGE_SHARE[band] * ((b - a + 1) / (hi - lo + 1));
  }
  return share;
}

function resolve(brand: Brand, idOrName: string): TargetingAffinity | null {
  const own = [...(brand.meta?.interests ?? []), ...(brand.meta?.behaviors ?? [])].find((t) => t.id === idOrName || t.name.toLowerCase() === idOrName.toLowerCase());
  if (own) return own;
  const c = findTargeting(idOrName);
  return c ? { ...c, affinity: 1 } : null;
}

function unionShare(items: TargetingAffinity[], base: number): number {
  // Overlapping interests: union grows sub-additively.
  const ps = items.map((t) => Math.min(0.95, (t.sizeLower + t.sizeUpper) / 2 / base)).sort((a, b) => b - a);
  if (!ps.length) return 1;
  let u = ps[0]!;
  for (const p of ps.slice(1)) u = u + (1 - u) * p * 0.55;
  return Math.min(1, u);
}

function roundSig(n: number, mode: "down" | "up"): number {
  if (n <= 0) return 0;
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 1));
  return (mode === "down" ? Math.floor(n / mag) : Math.ceil(n / mag)) * mag;
}

/** Estimate a Meta audience for a targeting spec against a brand's market. Pure and deterministic. */
export function estimateMetaAudience(brand: Brand, input: MetaAudienceInput = {}): MetaAudienceEstimate {
  const warnings: string[] = [];
  const restricted: string[] = [];
  const sac = (input.specialAdCategories ?? []).filter((c) => c !== "NONE");
  const special = sac.length > 0;
  const US = META_COUNTRIES[0]!.adults;

  // Location.
  let location = 0;
  const loc = input.locations ?? {};
  const homeMetro = brand.meta?.localRadius;
  for (const code of loc.countries ?? []) location += META_COUNTRIES.find((c) => c.code === code)?.adults ?? 0;
  for (const key of loc.regions ?? []) {
    if (loc.countries?.includes(key.slice(0, 2))) continue;
    location += META_US_REGIONS.find((r) => r.key === key)?.adults ?? 0;
  }
  for (const m of loc.metros ?? []) {
    const metro = META_US_METROS.find((x) => x.key === m.key);
    let miles = m.radiusMiles ?? 25;
    if (special && miles < 15) {
      restricted.push("radius");
      warnings.push("Special ad categories require a location radius of at least 15 miles. Radius set to 15 mi.");
      miles = 15;
    }
    if (metro) location += metro.adults25mi * Math.pow(Math.min(miles, 50) / 25, 1.5);
  }
  if (loc.radiusMiles !== undefined && homeMetro) {
    let miles = loc.radiusMiles;
    if (special && miles < 15) {
      restricted.push("radius");
      warnings.push("Special ad categories require a location radius of at least 15 miles. Radius set to 15 mi.");
      miles = 15;
    }
    location += homeMetro.adults * Math.pow(Math.min(miles, 50) / homeMetro.miles, 1.5);
  }
  if (!location) location = homeMetro?.adults ?? brand.meta?.homeCountryAdults ?? US;
  for (const key of input.excludedRegions ?? []) location -= META_US_REGIONS.find((r) => r.key === key)?.adults ?? 0;
  location = Math.max(0, location);

  // Age and gender.
  let ageMin = Math.max(13, input.ageMin ?? 18);
  let ageMax = Math.min(65, input.ageMax ?? 65);
  let genders = input.genders ?? "all";
  if (special) {
    if (ageMin !== 18 || ageMax !== 65) {
      restricted.push("age");
      warnings.push("Age can't be customized for special ad categories. Using 18 - 65+.");
      ageMin = 18;
      ageMax = 65;
    }
    if (genders !== "all") {
      restricted.push("gender");
      warnings.push("Gender can't be customized for special ad categories. Using all genders.");
      genders = "all";
    }
  }
  if (ageMin < 18) ageMin = 18;
  if (ageMax < ageMin) ageMax = ageMin;
  let genderShare = 1;
  if (genders !== "all") {
    const g = new Set(genders.map((x) => (x === 1 ? "male" : x === 2 ? "female" : x)));
    genderShare = (g.has("female") ? META_US_FEMALE_SHARE : 0) + (g.has("male") ? 1 - META_US_FEMALE_SHARE : 0);
  }
  const afterAgeGender = location * ageShare(ageMin, ageMax) * genderShare;

  // Brand age/gender affinity of the chosen demo (for the performance multiplier).
  let demoFit = 0;
  for (const cell of brand.meta?.ageGender ?? []) {
    const [, lo, hi] = AGES.find((a) => a[0] === cell.age)!;
    if (hi < ageMin || lo > (ageMax >= 65 ? 90 : ageMax)) continue;
    const gset = genders === "all" ? ["female", "male"] : genders.map((x) => (x === 1 ? "male" : x === 2 ? "female" : x));
    for (const g of gset) demoFit += g === "female" ? cell.female : cell.male;
  }
  const demoAffinity = brand.meta?.ageGender?.length ? Math.max(0.5, Math.min(1.6, demoFit / Math.max(0.05, ageShare(ageMin, ageMax) * genderShare))) : 1;

  // Detailed targeting.
  let pool = afterAgeGender;
  let affinity = demoAffinity;
  const interests = (input.interests ?? []).map((i) => resolve(brand, i)).filter((x): x is TargetingAffinity => !!x);
  if ((input.interests?.length ?? 0) > interests.length) warnings.push("Some detailed targeting options are no longer available and were removed.");
  if (interests.length) {
    pool *= unionShare(interests, US);
    affinity *= interests.reduce((a, t) => a + t.affinity, 0) / interests.length;
  }
  for (const group of input.narrowing ?? []) {
    if (special) {
      restricted.push("narrowing");
      continue;
    }
    const items = group.map((i) => resolve(brand, i)).filter((x): x is TargetingAffinity => !!x);
    if (!items.length) continue;
    // Interests are positively correlated, so AND-ing is less restrictive than independence.
    pool *= Math.min(1, unionShare(items, US) * 1.35);
    affinity *= 1 + (items.reduce((a, t) => a + t.affinity, 0) / items.length - 1) * 0.6;
  }
  if (special && (input.narrowing?.length ?? 0)) warnings.push("Narrowing isn't available for special ad categories.");
  for (const ex of input.exclusions ?? []) {
    if (special) {
      restricted.push("exclusions");
      continue;
    }
    const t = resolve(brand, ex);
    if (t) pool *= 1 - Math.min(0.9, (t.sizeLower + t.sizeUpper) / 2 / US) * 0.9;
  }
  if (special && (input.exclusions?.length ?? 0)) warnings.push("Detailed targeting exclusions aren't available for special ad categories.");

  // Custom and lookalike audiences replace the interest pool.
  if (input.lookalike) {
    if (special) {
      restricted.push("lookalike");
      warnings.push("Lookalike audiences can't be used with special ad categories.");
    } else {
      const c = META_COUNTRIES.find((x) => x.code === input.lookalike!.country);
      const ratio = Math.min(0.1, Math.max(0.01, input.lookalike.ratio));
      pool = (c?.adults ?? US) * ratio * ageShare(ageMin, ageMax) * genderShare;
      affinity *= 1.45 - ratio * 3.5;
    }
  }
  if (input.customAudiences?.length) {
    const ca = input.customAudiences.reduce((a, b) => a + b, 0);
    pool = input.lookalike ? pool + ca : Math.min(afterAgeGender, ca * (location / US > 0.9 ? 1 : location / US) + (interests.length ? pool * 0.1 : 0));
    affinity *= 1.6;
  }
  for (const ex of input.excludedCustomAudiences ?? []) pool = Math.max(0, pool - ex * (location / US));
  const afterTargeting = pool;

  // Advantage+ audience: your inputs are suggestions; delivery may go broader.
  if (input.advantagePlusAudience && !special) {
    pool = Math.max(pool, afterAgeGender * 0.92);
    affinity = 1 + (affinity - 1) * 0.55;
  }

  // Placements.
  let placementShare = 1;
  if (input.placements && input.placements !== "advantage" && input.placements.length) {
    const fams = new Set(input.placements.map((p) => (p.startsWith("facebook") ? "facebook" : p.startsWith("instagram") ? "instagram" : p.startsWith("messenger") ? "messenger" : p.startsWith("threads") ? "threads" : "audience_network")));
    const rs = [...fams].map((f) => PLATFORM_REACH[f]!).sort((a, b) => b - a);
    placementShare = rs[0]!;
    for (const r of rs.slice(1)) placementShare += (1 - placementShare) * r * 0.5;
    placementShare = Math.min(1, placementShare / 0.92);
  }
  const estimate = Math.round(pool * placementShare);

  let status: MetaAudienceEstimate["status"];
  let label: string;
  if (estimate < 1000) {
    status = "too_narrow";
    label = "Your audience selection is too specific for your ads to be delivered. Try broadening your audience.";
  } else if (estimate < 200_000) {
    status = "specific";
    label = "Your audience selection is fairly specific.";
  } else if (estimate < 12_000_000) {
    status = "defined";
    label = "Your audience selection is well defined.";
  } else {
    status = "broad";
    label = "Your audience selection is fairly broad.";
  }
  if (special) warnings.unshift("Because your ad is in a special ad category, some audience selections are limited.");
  return {
    lower: estimate < 1000 ? 0 : roundSig(estimate * 0.86, "down"),
    upper: estimate < 1000 ? 1000 : roundSig(estimate * 1.01, "up"),
    estimate,
    status,
    label,
    warnings: [...new Set(warnings)],
    breakdown: { location: Math.round(location), afterAgeGender: Math.round(afterAgeGender), afterTargeting: Math.round(afterTargeting), afterPlacements: estimate },
    affinity: Math.round(Math.max(0.4, Math.min(2.5, affinity)) * 100) / 100,
    restricted: [...new Set(restricted)],
  };
}
