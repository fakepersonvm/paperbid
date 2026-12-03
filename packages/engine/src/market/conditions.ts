// OWNER: market team. Daily market conditions: seasonality, Q4/holiday auction pressure,
// day-of-week effects, competitor pressure events and a mean-reverting random walk.

import type { Rng } from "../core/rng.ts";
import { addDays, dayOfWeek, type ISODate } from "../core/time.ts";
import type { Platform, SimState } from "../core/types.ts";
import { COST_DOW, GOOGLE_PRESSURE_SHARE, VERTICALS, normalizeVertical, retailCalendar } from "./benchmarks.ts";
import type { Brand, BrandMarketState, CompetitorEvent, DailyConditions, Seasonality } from "./types.ts";

/** Days of realized conditions kept per brand. */
export const MAX_HISTORY = 120;
/** Competitor events older than this many days after ending are pruned. */
const EVENT_RETENTION_DAYS = 30;

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function emptyMarketState(): BrandMarketState {
  return { walk: { metaCpm: 0, googleCpc: 0, demand: 0 }, events: [], history: [] };
}

function seasonalityOf(brand: Brand): Seasonality {
  if (brand.seasonality) return brand.seasonality;
  const v = VERTICALS[normalizeVertical(brand.vertical)];
  return { monthly: v.monthly, weekday: v.weekday, hourly: v.hourly, q4Sensitivity: v.q4Sensitivity, events: [] };
}

export interface SeasonalComponents {
  metaCost: number;
  googleCost: number;
  demand: number;
  cvr: number;
  events: string[];
}

/** Deterministic calendar part of market conditions for a brand on a date (no randomness). */
export function seasonalComponents(brand: Brand, date: ISODate): SeasonalComponents {
  const s = seasonalityOf(brand);
  const cal = retailCalendar(date);
  const q = s.q4Sensitivity;
  const month = Number(date.slice(5, 7)) - 1;
  const dow = dayOfWeek(date);
  const monthDemand = s.monthly[month] ?? 1;
  const weekday = s.weekday[dow] ?? 1;
  // Retail purchase demand only lifts retail-like brands (a plumber's demand doesn't spike on Cyber Monday).
  const retailDemand = 1 + (cal.demand - 1) * q * q;
  // Meta's auction is shared by every advertiser, so even non-retail brands feel part of Q4 pressure.
  const retailCost = 1 + (cal.cost - 1) * (0.25 + 0.75 * q);
  let evDemand = 1;
  let evCost = 1;
  const events = [...cal.events];
  for (const e of s.events) {
    if (date >= e.from && date <= e.to) {
      evDemand *= e.demandMult;
      evCost *= e.costMult;
      events.push(e.name);
    }
  }
  const demand = monthDemand * weekday * retailDemand * evDemand;
  return {
    metaCost: retailCost * (COST_DOW[dow] ?? 1) * evCost,
    googleCost: (1 + (retailCost - 1) * GOOGLE_PRESSURE_SHARE) * Math.pow(evCost, 0.7) * (1 + (monthDemand * evDemand - 1) * 0.3),
    demand,
    cvr: 1 + (retailDemand - 1) * 0.22 + (evDemand - 1) * 0.15,
    events,
  };
}

function competitorFactors(market: BrandMarketState | undefined, date: ISODate) {
  let meta = 1;
  let google = 1;
  let cvr = 1;
  const names: string[] = [];
  for (const e of market?.events ?? []) {
    if (date < e.from || date > e.to) continue;
    if (e.platform !== "google") meta *= e.costMult;
    if (e.platform !== "meta") google *= e.costMult;
    cvr *= e.cvrMult;
    names.push(e.description);
  }
  return { meta, google, cvr, names };
}

function competitionLevel(brand: Brand): number {
  const comps = brand.competitors ?? [];
  if (!comps.length) return 1;
  return comps.reduce((a, c) => a + c.aggressiveness * c.overlap, 0) / comps.length / 0.45;
}

/** Compute the conditions for a date from the calendar, competitor events and the walk. */
export function computeConditions(brand: Brand, date: ISODate, market: BrandMarketState | undefined): DailyConditions {
  const sc = seasonalComponents(brand, date);
  const cf = competitorFactors(market, date);
  const w = market?.walk ?? { metaCpm: 0, googleCpc: 0, demand: 0 };
  const demand = sc.demand * Math.exp(w.demand);
  return {
    date,
    meta: {
      cpmIndex: r3(sc.metaCost * cf.meta * Math.exp(w.metaCpm)),
      ctrIndex: r3(1 + (sc.demand - 1) * 0.12),
      cvrIndex: r3(sc.cvr * cf.cvr),
    },
    google: {
      cpcIndex: r3(sc.googleCost * cf.google * Math.exp(w.googleCpc)),
      volumeIndex: r3(demand),
      ctrIndex: r3(1 + (demand - 1) * 0.05),
      cvrIndex: r3(sc.cvr * cf.cvr),
      competitionIndex: r3(competitionLevel(brand) * cf.google * (1 + (sc.googleCost - 1) * 0.5)),
    },
    demandIndex: r3(demand),
    events: [...sc.events, ...cf.names],
  };
}

const KIND_TEXT: Record<CompetitorEvent["kind"], (name: string) => string> = {
  promo_push: (n) => `${n} is running a sitewide promotion`,
  budget_surge: (n) => `${n} increased ad budgets`,
  new_entrant: (n) => `${n} started bidding in your auctions`,
  pullback: (n) => `${n} paused part of its advertising`,
  brand_bidding: (n) => `${n} is bidding on your brand terms`,
  price_cut: (n) => `${n} cut prices`,
};

/** Maybe start a competitor event today (deterministic via rng). */
function spawnEvents(brand: Brand, market: BrandMarketState, date: ISODate, rng: Rng) {
  if (market.quiet) return;
  const month = Number(date.slice(5, 7));
  const q4 = month >= 11 ? 1.6 : month === 10 ? 1.2 : 1;
  for (const c of [...(brand.competitors ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (market.events.some((e) => e.competitorId === c.id && e.to >= date)) continue;
    const p = (0.01 + c.aggressiveness * 0.025) * q4;
    if (!rng.chance(p)) continue;
    const kinds: CompetitorEvent["kind"][] = ["promo_push", "budget_surge", "pullback", "price_cut", "brand_bidding"];
    const weights = [
      c.positioning === "price" ? 3 : 2,
      1.5 + c.aggressiveness * 2,
      1.2 - c.aggressiveness,
      c.positioning === "price" ? 2 : 0.6,
      c.bidsOnYourBrand ? 1.5 : 0,
    ];
    const kind = rng.weighted(kinds, weights);
    const duration = rng.int(2, kind === "pullback" ? 12 : 8);
    const strength = c.aggressiveness * c.overlap;
    let costMult = 1;
    let cvrMult = 1;
    let platform: CompetitorEvent["platform"] = "both";
    switch (kind) {
      case "promo_push":
        costMult = 1 + rng.range(0.05, 0.16) * strength * 1.6;
        cvrMult = 1 - rng.range(0.03, 0.1) * strength;
        break;
      case "budget_surge":
        costMult = 1 + rng.range(0.06, 0.18) * strength * 1.5;
        platform = rng.pick(["meta", "google", "both"] as const);
        break;
      case "pullback":
        costMult = 1 - rng.range(0.04, 0.1) * c.overlap;
        break;
      case "price_cut":
        costMult = 1 + rng.range(0.01, 0.05) * strength;
        cvrMult = 1 - rng.range(0.05, 0.14) * c.overlap;
        break;
      case "brand_bidding":
        costMult = 1 + rng.range(0.02, 0.06);
        platform = "google";
        break;
    }
    market.events.push({
      id: `cev_${brand.id}_${date}_${c.id}`,
      competitorId: c.id,
      competitorName: c.name,
      kind,
      platform,
      from: date,
      to: addDays(date, duration - 1),
      costMult: r3(costMult),
      cvrMult: r3(cvrMult),
      description: KIND_TEXT[kind](c.name),
    });
  }
  // Rare new entrant into the auction (not one of the known competitors).
  if (rng.chance(0.004 * q4)) {
    market.events.push({
      id: `cev_${brand.id}_${date}_new`,
      competitorId: "new_entrant",
      competitorName: "A new advertiser",
      kind: "new_entrant",
      platform: "both",
      from: date,
      to: addDays(date, rng.int(10, 30)),
      costMult: r3(1 + rng.range(0.04, 0.1)),
      cvrMult: 1,
      description: KIND_TEXT.new_entrant("A new advertiser"),
    });
  }
  market.events = market.events.filter((e) => addDays(e.to, EVENT_RETENTION_DAYS) >= date).slice(-40);
}

/** Advance one brand's market by one day and record that day's realized conditions. */
export function stepBrandMarket(brand: Brand, date: ISODate, rng: Rng): DailyConditions {
  const market = (brand.market ??= emptyMarketState());
  const last = market.history.at(-1);
  if (last?.date === date) return last;
  // Mean-reverting walk (AR(1) on log scale): daily noise ~3-4%, half-life ~4 days.
  market.walk.metaCpm = r3(market.walk.metaCpm * 0.84 + rng.normal(0, 0.035));
  market.walk.googleCpc = r3(market.walk.googleCpc * 0.86 + rng.normal(0, 0.028));
  market.walk.demand = r3(market.walk.demand * 0.8 + rng.normal(0, 0.04));
  spawnEvents(brand, market, date, rng);
  const c = computeConditions(brand, date, market);
  market.history.push(c);
  if (market.history.length > MAX_HISTORY) market.history.splice(0, market.history.length - MAX_HISTORY);
  return c;
}

export interface PlatformConditions {
  date: ISODate;
  platform: Platform;
  brandId: string | null;
  /** Meta: CPM index. Google: CPC index. 1 = baseline. */
  costIndex: number;
  ctrIndex: number;
  cvrIndex: number;
  /** Google: search volume index. Meta: demand / purchase intent index. */
  volumeIndex: number;
  demandIndex: number;
  /** Relative auction competition (1 = typical). */
  competitionIndex: number;
  events: string[];
  /** True when read from realized history; false when projected from the calendar. */
  realized: boolean;
}

function toPlatform(c: DailyConditions, platform: Platform, brandId: string | null, realized: boolean, competition: number): PlatformConditions {
  return platform === "meta"
    ? { date: c.date, platform, brandId, costIndex: c.meta.cpmIndex, ctrIndex: c.meta.ctrIndex, cvrIndex: c.meta.cvrIndex, volumeIndex: c.demandIndex, demandIndex: c.demandIndex, competitionIndex: competition, events: c.events, realized }
    : { date: c.date, platform, brandId, costIndex: c.google.cpcIndex, ctrIndex: c.google.ctrIndex, cvrIndex: c.google.cvrIndex, volumeIndex: c.google.volumeIndex, demandIndex: c.demandIndex, competitionIndex: c.google.competitionIndex, events: c.events, realized };
}

/**
 * Market conditions for a platform on a date. Pass `brandId` for a brand's own market (recommended);
 * without it the average over all brands in the workspace is returned (or the retail calendar alone).
 * Realized days come from `brand.market.history`; other dates are projected from the calendar and
 * active competitor events with the random walk decayed toward 0.
 */
export function marketConditions(state: SimState, platform: Platform, date: ISODate, brandId?: string): PlatformConditions {
  const pick = (b: Brand): PlatformConditions => {
    const hist = b.market?.history.find((h) => h.date === date);
    if (hist) return toPlatform(hist, platform, b.id, true, hist.google.competitionIndex);
    const last = b.market?.history.at(-1);
    const gap = last ? Math.abs(daysApart(last.date, date)) : 0;
    const decay = Math.pow(0.84, gap);
    const projected: BrandMarketState | undefined = b.market
      ? { ...b.market, walk: { metaCpm: b.market.walk.metaCpm * decay, googleCpc: b.market.walk.googleCpc * decay, demand: b.market.walk.demand * decay } }
      : undefined;
    const c = computeConditions(b, date, projected);
    return toPlatform(c, platform, b.id, false, c.google.competitionIndex);
  };
  if (brandId) {
    const b = state.brands[brandId];
    if (b) return pick(b);
  }
  const brands = Object.values(state.brands);
  if (!brands.length) {
    const generic: Brand = { id: "_market", name: "Market", source: "fictional", vertical: "ecommerce_general", description: "", website: "", aov: 0 };
    return { ...pick(generic), brandId: null };
  }
  const all = brands.map(pick);
  const avg = (f: (p: PlatformConditions) => number) => r3(all.reduce((a, p) => a + f(p), 0) / all.length);
  return {
    date,
    platform,
    brandId: null,
    costIndex: avg((p) => p.costIndex),
    ctrIndex: avg((p) => p.ctrIndex),
    cvrIndex: avg((p) => p.cvrIndex),
    volumeIndex: avg((p) => p.volumeIndex),
    demandIndex: avg((p) => p.demandIndex),
    competitionIndex: avg((p) => p.competitionIndex),
    events: [...new Set(all.flatMap((p) => p.events))],
    realized: all.every((p) => p.realized),
  };
}

function daysApart(a: ISODate, b: ISODate): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);
}

/** Share of a day's demand that falls in an hour (0-23) for a brand. */
export function hourlyDemandShare(brand: Brand, hour: number): number {
  const h = seasonalityOf(brand).hourly;
  const total = h.reduce((a, b) => a + b, 0) || 1;
  return (h[hour] ?? 0) / total;
}

/** Calendar and brand events in the next `days` days (for coaching banners like "Cyber Monday: CPMs are high"). */
export function upcomingEvents(brand: Brand, from: ISODate, days: number): { date: ISODate; name: string; costIndex: number; demandIndex: number }[] {
  const out: { date: ISODate; name: string; costIndex: number; demandIndex: number }[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const sc = seasonalComponents(brand, d);
    for (const name of sc.events) {
      if (seen.has(name)) continue;
      seen.add(name);
      out.push({ date: d, name, costIndex: r3(sc.metaCost), demandIndex: r3(sc.demand) });
    }
  }
  return out;
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

/**
 * Expected Google searches for a keyword on a date (before impression share / ad rank):
 * Keyword Planner monthly average x the keyword's (normalized) seasonality for that month / days in
 * the month x the day's non-monthly factors (day of week, BFCM and brand events, competitor events,
 * random walk). Use this instead of multiplying monthlyVolume by volumeIndex, which would count
 * monthly seasonality twice.
 */
export function dailySearchVolume(state: SimState, brand: Brand, keyword: { monthlyVolume: number; seasonality?: number[] }, date: ISODate): number {
  const m = Number(date.slice(5, 7)) - 1;
  const y = Number(date.slice(0, 4));
  const s = seasonalityOf(brand);
  const brandMonth = (s.monthly[m] ?? 1) / (mean(s.monthly) || 1);
  const kwMonth = keyword.seasonality ? (keyword.seasonality[m] ?? 1) / (mean(keyword.seasonality) || 1) : brandMonth;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const cond = marketConditions(state, "google", date, brand.id);
  const dayFactor = cond.volumeIndex / (s.monthly[m] ?? 1);
  return (keyword.monthlyVolume * kwMonth * dayFactor) / days;
}
