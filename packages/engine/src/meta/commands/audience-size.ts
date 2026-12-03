// OWNER: meta commands team. Seeds `adSet.audienceSize` / saved audience sizes at command time
// from the market model (estimateMetaAudience). Delivery refreshes sizes daily with its own estimator.
//
// Locations come from spec/targeting.ts (ALL_LOCATIONS populations, with a radius model for cities
// and pins); everything else (age, gender, detailed targeting, custom/lookalike audiences, Advantage+
// audience expansion, placements, special ad category rules) comes from market/audience.ts against a
// US-wide base, scaled to the location population.
import type { SimState } from "../../core/types.ts";
import { estimateMetaAudience, META_COUNTRIES, type MetaAudienceInput } from "../../market/index.ts";
import type { MetaAudienceTargeting, MetaPlacementSettings } from "../types.ts";
import { findLocation } from "../model.ts";
import { COUNTRIES } from "../spec/targeting.ts";
import type { MetaSpecialAdCategory } from "../spec/special-ad-categories.ts";

const US_ADULTS = META_COUNTRIES[0]?.adults ?? 238_000_000;
/** Simulated adults per ZIP code area. */
const ZIP_POP = 22_000;

function geoPopulation(g: MetaAudienceTargeting["locations"]["include"][number]): number {
  const known = findLocation(g.key);
  const radiusMi = g.radius === null ? null : g.radiusUnit === "kilometer" ? g.radius / 1.609 : g.radius;
  if (g.type === "zip") return ZIP_POP * Math.max(1, Math.pow((radiusMi ?? 1) / 2, 1.2));
  if (g.type === "pin") return 60_000 * Math.pow(Math.min(50, radiusMi ?? 10) / 5, 1.6);
  if (!known) return 0;
  // Spec populations are Meta monthly active people; convert to adults roughly (0.92).
  let pop = known.population * 0.92;
  if (known.type === "city" && radiusMi !== null) pop = pop * Math.max(0.15, Math.min(4, Math.pow(radiusMi / 10, 1.2)));
  return pop;
}

function round2sig(n: number, mode: "down" | "up"): number {
  if (n <= 0) return 0;
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 1));
  return (mode === "down" ? Math.floor(n / mag) : Math.ceil(n / mag)) * mag;
}

export interface SeedAudienceEstimate {
  lower: number;
  upper: number;
  estimate: number;
  status: "too_narrow" | "specific" | "defined" | "broad";
  warnings: string[];
}

/** Estimated audience size for a targeting spec in an account's brand market. Pure. */
export function estimateTargetingSize(
  state: SimState,
  accountId: string,
  targeting: MetaAudienceTargeting,
  opts: { specialAdCategories?: MetaSpecialAdCategory[]; placements?: MetaPlacementSettings } = {},
): SeedAudienceEstimate {
  const acct = state.accounts[accountId];
  const brand = acct ? state.brands[acct.brandId] : undefined;
  let location = 0;
  const countries = new Set(targeting.locations.include.filter((g) => g.type === "country").map((g) => g.key));
  for (const g of targeting.locations.include) {
    if (g.type !== "country" && countries.has(g.countryCode)) continue; // inside an included country
    location += geoPopulation(g);
  }
  for (const g of targeting.locations.exclude) location -= geoPopulation(g) * 0.95;
  location = Math.max(0, location);

  const customSizes = (ids: string[]) =>
    ids.map((id) => state.meta.customAudiences[id]).filter((a) => a && a.type === "custom" && a.size).map((a) => ((a!.size!.lower + a!.size!.upper) / 2));
  const lookalike = targeting.customAudienceIds.map((id) => state.meta.customAudiences[id]).find((a) => a?.type === "lookalike" && a.lookalike);
  const interests = targeting.detailedTargeting[0]?.map((i) => i.id) ?? [];
  const narrowing = targeting.detailedTargeting.slice(1).map((g) => g.map((i) => i.id));
  const input: MetaAudienceInput = {
    locations: { countries: ["US"] },
    ageMin: targeting.advantageAudience ? Math.max(18, targeting.minAgeControl) : targeting.ageMin,
    ageMax: targeting.advantageAudience ? 65 : targeting.ageMax,
    genders: targeting.advantageAudience || targeting.gender === "all" ? "all" : [targeting.gender === "men" ? "male" : "female"],
    interests: targeting.advantageAudience ? [] : interests,
    narrowing: targeting.advantageAudience ? [] : narrowing,
    customAudiences: targeting.advantageAudience ? [] : customSizes(targeting.customAudienceIds),
    excludedCustomAudiences: customSizes(targeting.excludedCustomAudienceIds),
    lookalike: !targeting.advantageAudience && lookalike?.lookalike ? { country: "US", ratio: lookalike.lookalike.endPercent / 100 } : undefined,
    advantagePlusAudience: targeting.advantageAudience,
    specialAdCategories: opts.specialAdCategories,
    placements: !opts.placements || opts.placements.mode === "advantage" ? "advantage" : (opts.placements.positions.map((p) => p.replace(":", "_")) as MetaAudienceInput["placements"]),
  };
  const base = brand
    ? estimateMetaAudience(brand, input)
    : { estimate: US_ADULTS, warnings: [] as string[] };
  // Non-US country lists: spec populations; US share from market.
  const usBase = COUNTRIES.find((c) => c.key === "US")!.population * 0.92;
  const scale = location / usBase;
  const estimate = Math.round(base.estimate * scale);
  const status: SeedAudienceEstimate["status"] = estimate < 1000 ? "too_narrow" : estimate < 200_000 ? "specific" : estimate < 12_000_000 ? "defined" : "broad";
  return {
    lower: estimate < 1000 ? 0 : round2sig(estimate * 0.86, "down"),
    upper: estimate < 1000 ? 1000 : round2sig(estimate * 1.01, "up"),
    estimate,
    status,
    warnings: base.warnings,
  };
}
