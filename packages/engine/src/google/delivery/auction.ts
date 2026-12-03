// OWNER: google-delivery. Search auction model: fictional competitors per brand and day, Monte Carlo "auction
// ladders" per competition tier, and fast interpolation of outcomes (show rate, top / absolute top rates, price ratio,
// position CTR factor, competitor overlap for Auction insights) for any bid x quality.
//
// Ad Rank = bid x auction-time quality x asset impact x context noise. Ads below the reserve threshold don't show; the
// top-of-page threshold is AD_RANK.thresholdTopMultiplier x higher. Actual CPC = max(next Ad Rank, threshold) / your
// quality + $0.01, capped at your max CPC ("About Ad Rank", https://support.google.com/google-ads/answer/1722122,
// verified 2026-11). Auction insights metrics follow https://support.google.com/google-ads/answer/2579754.

import { createRng, hash } from "../../core/rng.ts";
import type { ISODate } from "../../core/time.ts";
import type { SimState } from "../../core/types.ts";
import { competitorsFor } from "../../market/index.ts";
import type { Brand } from "../../market/types.ts";
import { AD_RANK } from "../spec/keywords.ts";
import { AUCTION } from "./constants.ts";
import { clamp } from "./util.ts";

export interface Rival {
  id: string;
  name: string;
  domain: string;
  named: boolean;
  /** Bid level relative to the keyword's reference bid (today). */
  m: number;
  /** Auction-time quality relative to average. */
  q: number;
  /** Participation probability per tier (0..5 competition buckets, 6 = brand terms). */
  p: number[];
}

export interface Ladder {
  tier: number;
  levels: readonly number[];
  show: number[];
  top: number[];
  abs: number[];
  /** E[price / my rank | shown] (CPC = bid x rho + 0.01). */
  rho: number[];
  /** E[slot CTR factor | shown]. */
  ctrF: number[];
  /** Per rival per level. */
  both: number[][];
  above: number[][];
  rivalShown: number[];
  rivalTop: number[];
  rivalAbs: number[];
}

export interface AuctionField {
  rivals: Rival[];
  ladders: Ladder[];
}

export const BRAND_TIER = 6;
export const tierOf = (competitionIndex: number, branded: boolean): number => (branded ? BRAND_TIER : clamp(Math.floor(competitionIndex / 20), 0, 5));

const PREFIX = ["Harbor", "Summit", "Maple", "Copper", "Juniper", "Atlas", "Nimbus", "Willow", "Cobalt", "Meridian", "Sparrow", "Redwood", "Lumen", "Bramble", "Tidewater", "Granite"];
const SUFFIX = ["Direct", "Supply", "Hub", "Co", "Market", "Pros", "Online", "Depot", "Outlet", "Works"];

/** Fictional generic rivals (never real brands) seeded by the brand id. */
function genericRivals(brand: Brand, n: number): Array<{ id: string; name: string; domain: string }> {
  const out: Array<{ id: string; name: string; domain: string }> = [];
  const taken = new Set([(brand.identity?.domain ?? "").toLowerCase(), ...(brand.competitors ?? []).map((c) => c.domain.toLowerCase())]);
  let i = 0;
  while (out.length < n && i < 200) {
    const h = hash(brand.id, "rival", i++);
    const name = `${PREFIX[h % PREFIX.length]} ${SUFFIX[(h >>> 8) % SUFFIX.length]}`;
    const domain = `${name.toLowerCase().replace(/[^a-z]/g, "")}.com`;
    if (taken.has(domain)) continue;
    taken.add(domain);
    out.push({ id: `generic_${out.length}`, name, domain });
  }
  return out;
}

const TIER_SCALE = [0.35, 0.55, 0.75, 0.9, 1, 1.05];

const fieldCache = new WeakMap<object, Map<string, AuctionField>>();

/** Competitors and auction ladders for a brand on a date. Pure (seeded by workspace seed, brand and date). */
export function auctionField(state: SimState, brand: Brand, date: ISODate): AuctionField {
  const key = `${state.seed}|${brand.id}|${date}|${brand.market?.events.length ?? 0}|${brand.market?.history.at(-1)?.date ?? ""}`;
  let bucket = fieldCache.get(brand);
  if (!bucket) fieldCache.set(brand, (bucket = new Map()));
  const hit = bucket.get(key);
  if (hit) return hit;
  if (bucket.size > 60) bucket.clear();
  const rng = createRng(hash(state.seed, "gauction", brand.id, date));
  const named = competitorsFor(brand, "google", date);
  const rivals: Rival[] = [];
  for (const c of named) {
    const base = createRng(hash(state.seed, "rivalq", brand.id, c.id));
    const eventMult = c.activeEvents.reduce((a, e) => a * e.costMult, 1);
    const budgetFactor = clamp(Math.log10(Math.max(100, c.platformBudget)) / 5, 0.5, 1.2);
    const m = (0.55 + 0.9 * c.aggressiveness) * budgetFactor * eventMult * Math.exp(rng.normal(0, 0.12));
    const q = Math.exp(base.normal(0, 0.18)) * (c.positioning === "premium" || c.positioning === "brand" ? 1.08 : 1);
    const brandBid = c.bidsOnYourBrand || c.activeEvents.some((e) => e.kind === "brand_bidding");
    const p = TIER_SCALE.map((s) => clamp((0.15 + 0.75 * c.overlap * (0.5 + c.aggressiveness)) * s, 0.05, 0.95));
    p.push(brandBid ? clamp(0.12 + 0.45 * c.aggressiveness, 0, 0.7) : 0);
    rivals.push({ id: c.id, name: c.name, domain: c.domain, named: true, m, q, p });
  }
  const gens = genericRivals(brand, AUCTION.genericRivals[5]);
  gens.forEach((g, k) => {
    const base = createRng(hash(state.seed, "rivalq", brand.id, g.id));
    const m = 0.85 * Math.exp(base.normal(0, 0.3)) * Math.exp(rng.normal(0, 0.1));
    const q = Math.exp(base.normal(0, 0.2));
    const p = AUCTION.genericRivals.map((n, t) => (k < n ? 0.45 * TIER_SCALE[t]! : 0));
    p.push(k === 0 ? 0.15 : 0);
    rivals.push({ id: g.id, name: g.name, domain: g.domain, named: false, m, q, p });
  });
  const ladders: Ladder[] = [];
  for (let t = 0; t <= BRAND_TIER; t++) ladders.push(buildLadder(rivals, t, createRng(hash(state.seed, "ladder", brand.id, date, t))));
  const field = { rivals, ladders };
  bucket.set(key, field);
  return field;
}

function buildLadder(rivals: Rival[], tier: number, rng: ReturnType<typeof createRng>): Ladder {
  const L = AUCTION.levels;
  const S = AUCTION.samples;
  const R = rivals.length;
  const zero = () => L.map(() => 0);
  const show = zero(), top = zero(), abs = zero(), rho = zero(), ctrF = zero();
  const both = rivals.map(() => zero());
  const above = rivals.map(() => zero());
  const rivalShown = rivals.map(() => 0), rivalTop = rivals.map(() => 0), rivalAbs = rivals.map(() => 0);
  const reserve = AUCTION.reserve;
  const topThr = reserve * AD_RANK.thresholdTopMultiplier;
  const absThr = reserve * AUCTION.absTopMultiplier;
  const maxSlots = AD_RANK.topSlots + AD_RANK.bottomSlots;
  const ranks = new Array<number>(R);
  for (let s = 0; s < S; s++) {
    for (let j = 0; j < R; j++) {
      const r = rivals[j]!;
      ranks[j] = rng.next() < (r.p[tier] ?? 0) ? r.m * r.q * Math.exp(rng.normal(0, AUCTION.rivalNoise)) : 0;
    }
    const sorted = ranks.filter((x) => x > 0).sort((a, b) => b - a);
    const myZ = Math.exp(rng.normal(0, AUCTION.myNoise));
    // Bottom-of-page ad slots only render on some result pages (sim model; most Search ad impressions are top of page).
    const bottomOn = rng.next() < AUCTION.bottomShare;
    // Rival-only outcome (when I'm not in the auction) for rival impression share.
    for (let j = 0; j < R; j++) {
      const rk = ranks[j]!;
      if (rk < reserve) continue;
      const pos = sorted.indexOf(rk) + 1;
      if (pos <= maxSlots) rivalShown[j]! += 1 / S;
      if (pos <= AD_RANK.topSlots && rk >= topThr) rivalTop[j]! += 1 / S;
      if (pos === 1 && rk >= absThr) rivalAbs[j]! += 1 / S;
    }
    for (let k = 0; k < L.length; k++) {
      const my = L[k]! * myZ;
      let pos = 1;
      let next = 0;
      for (const x of sorted) {
        if (x > my) pos++;
        else {
          next = x;
          break;
        }
      }
      const isTop = pos <= AD_RANK.topSlots && my >= topThr;
      const shown = my >= reserve && pos <= maxSlots && (isTop || bottomOn);
      if (!shown) continue;
      const isAbs = pos === 1 && my >= absThr;
      show[k]! += 1 / S;
      if (isTop) top[k]! += 1 / S;
      if (isAbs) abs[k]! += 1 / S;
      const thr = isAbs ? absThr : isTop ? topThr : reserve;
      rho[k]! += Math.min(1, Math.max(next, thr) / my);
      ctrF[k]! += AUCTION.slotCtr[Math.min(pos, AUCTION.slotCtr.length) - 1]! * (isTop ? 1 : 0.85);
      for (let j = 0; j < R; j++) {
        const rk = ranks[j]!;
        if (rk < reserve) continue;
        // rival position among everyone (including me)
        let rpos = 1;
        for (const x of sorted) if (x > rk) rpos++;
        if (my > rk) rpos++;
        if (rpos > maxSlots) continue;
        both[j]![k]! += 1 / S;
        if (rk > my) above[j]![k]! += 1 / S;
      }
    }
  }
  for (let k = 0; k < L.length; k++) {
    const n = show[k]! * S;
    rho[k] = n ? rho[k]! / n : 1;
    ctrF[k] = n ? ctrF[k]! / n : AUCTION.slotCtr[AUCTION.slotCtr.length - 1]!;
  }
  return { tier, levels: L, show, top, abs, rho, ctrF, both, above, rivalShown, rivalTop, rivalAbs };
}

export interface Outcome {
  show: number;
  top: number;
  abs: number;
  rho: number;
  ctrF: number;
}

/** Interpolate a ladder at relative rank x (my bid x quality / reference bid) on a log scale. */
export function evalLadder(l: Ladder, x: number): Outcome {
  const { idx, f } = locate(l.levels, x);
  const lerp = (a: number[]) => a[idx]! + (a[idx + 1]! - a[idx]!) * f;
  return { show: lerp(l.show), top: lerp(l.top), abs: lerp(l.abs), rho: lerp(l.rho), ctrF: lerp(l.ctrF) };
}

export function locate(levels: readonly number[], x: number): { idx: number; f: number } {
  const n = levels.length;
  if (!(x > levels[0]!)) return { idx: 0, f: 0 };
  if (x >= levels[n - 1]!) return { idx: n - 2, f: 1 };
  let i = 0;
  while (i < n - 2 && x > levels[i + 1]!) i++;
  const a = Math.log(levels[i]!);
  const b = Math.log(levels[i + 1]!);
  return { idx: i, f: clamp((Math.log(x) - a) / (b - a), 0, 1) };
}

/** Relative rank needed for a given show / top / absolute-top probability (bid estimates). */
export function levelFor(l: Ladder, which: "show" | "top" | "abs", target: number): number | null {
  const arr = l[which];
  for (let k = 0; k < arr.length; k++) {
    if (arr[k]! >= target) {
      if (k === 0) return l.levels[0]!;
      const f = (target - arr[k - 1]!) / Math.max(1e-9, arr[k]! - arr[k - 1]!);
      return Math.exp(Math.log(l.levels[k - 1]!) + f * (Math.log(l.levels[k]!) - Math.log(l.levels[k - 1]!)));
    }
  }
  return null;
}

/** Auction insight stats for each rival at relative rank x, given my show rate. */
export function rivalStatsAt(l: Ladder, x: number): Array<{ both: number; above: number; shown: number; top: number; abs: number }> {
  const { idx, f } = locate(l.levels, x);
  return l.rivalShown.map((shown, j) => ({
    both: l.both[j]![idx]! + (l.both[j]![idx + 1]! - l.both[j]![idx]!) * f,
    above: l.above[j]![idx]! + (l.above[j]![idx + 1]! - l.above[j]![idx]!) * f,
    shown,
    top: l.rivalTop[j]!,
    abs: l.rivalAbs[j]!,
  }));
}
