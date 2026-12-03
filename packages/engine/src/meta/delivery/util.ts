// OWNER: meta delivery team. Small shared helpers for the Meta delivery simulation and reporting.
// Everything here is pure and deterministic (hash-seeded streams, no Math.random / Date.now).

import { createRng, hash, type Rng } from "../../core/rng.ts";
import { addDays as coreAddDays, dateOf, dayOfWeek as coreDayOfWeek, hourOf, type ISODate, type ISODateTime } from "../../core/time.ts";
import type { MetaPlacementId } from "../../market/types.ts";
import type { MetaPlacementPosition } from "../spec/placements.ts";

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const r4 = (n: number) => Math.round(n * 10000) / 10000;
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** A deterministic stream for a key that does not depend on how many draws happened elsewhere.
 * Same seed + same parts = same numbers, which lets us derive per-entity-per-day shocks without
 * storing them. */
export function streamFor(seed: number, ...parts: Array<string | number>): Rng {
  return createRng(hash(seed, "meta-delivery", ...parts));
}

/** Uniform [0,1) from a hash of the parts (one-shot, no stream). */
export function unit(seed: number, ...parts: Array<string | number>): number {
  return hash(seed, "meta-u", ...parts) / 4294967296;
}

/** Deterministic lognormal multiplier (median 1) from a hash. */
export function hashLognormal(sigma: number, seed: number, ...parts: Array<string | number>): number {
  const u1 = Math.max(1e-9, unit(seed, ...parts, "a"));
  const u2 = unit(seed, ...parts, "b");
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.exp(z * sigma);
}

/** Calendar week start (Sunday) for a date; Meta's 7x weekly cap uses Sun-Sat weeks. */
export function weekStartOf(date: ISODate): ISODate {
  return addDays(date, -dayOfWeek(date));
}

export const hoursBetween = (a: ISODateTime, b: ISODateTime) => (Date.parse(b) - Date.parse(a)) / 3_600_000;

export { dateOf, hourOf };

// Date math is a hot path in hourly delivery; these memoized versions are pure (same output as core/time).
const addDaysCache = new Map<string, string>();
export function addDays(date: ISODate, days: number): ISODate {
  const k = `${date}|${days}`;
  let v = addDaysCache.get(k);
  if (v === undefined) {
    v = coreAddDays(date, days);
    if (addDaysCache.size > 50_000) addDaysCache.clear();
    addDaysCache.set(k, v);
  }
  return v;
}
const dowCache = new Map<string, number>();
export function dayOfWeek(date: ISODate): number {
  let v = dowCache.get(date);
  if (v === undefined) {
    v = coreDayOfWeek(date);
    if (dowCache.size > 20_000) dowCache.clear();
    dowCache.set(date, v);
  }
  return v;
}

/** Map Ads Manager placement positions to the market model's placement baselines. */
export const POSITION_TO_MARKET: Record<MetaPlacementPosition, MetaPlacementId> = {
  "facebook:feed": "facebook_feed",
  "facebook:profile_feed": "facebook_profile_feed",
  "facebook:marketplace": "facebook_marketplace",
  "facebook:video_feeds": "facebook_video_feeds",
  "facebook:right_hand_column": "facebook_right_column",
  "facebook:business_explore": "facebook_feed",
  "facebook:notification": "facebook_feed",
  "facebook:story": "facebook_stories",
  "facebook:facebook_reels": "facebook_reels",
  "facebook:facebook_reels_overlay": "facebook_reels",
  "facebook:instream_video": "facebook_video_feeds",
  "facebook:search": "facebook_search",
  "instagram:stream": "instagram_feed",
  "instagram:profile_feed": "instagram_profile_feed",
  "instagram:explore": "instagram_explore",
  "instagram:explore_home": "instagram_explore",
  "instagram:story": "instagram_stories",
  "instagram:reels": "instagram_reels",
  "instagram:profile_reels": "instagram_reels",
  "instagram:ig_search": "instagram_explore",
  "messenger:messenger_home": "messenger_inbox",
  "messenger:sponsored_messages": "messenger_inbox",
  "threads:threads_stream": "threads_feed",
  "whatsapp:status": "messenger_stories",
  "audience_network:classic": "audience_network",
  "audience_network:rewarded_video": "audience_network",
};

/** Largest-remainder rounding: integer parts of `total` proportional to weights, summing exactly to total. */
export function allocateInt(total: number, weights: number[]): number[] {
  const t = Math.round(total);
  const ws = weights.map((w) => Math.max(0, w));
  const s = sum(ws);
  if (t <= 0 || s <= 0) return ws.map(() => 0);
  const raw = ws.map((w) => (w / s) * t);
  const out = raw.map(Math.floor);
  let left = t - sum(out);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k]![1]]! += 1;
  return out;
}

/** Proportional (float) split, rounded to cents for money keys; residual goes to the largest share. */
export function allocateMoney(total: number, weights: number[]): number[] {
  const ws = weights.map((w) => Math.max(0, w));
  const s = sum(ws);
  if (s <= 0 || total === 0) return ws.map(() => 0);
  const out = ws.map((w) => r2((w / s) * total));
  const diff = r2(total - sum(out));
  if (diff !== 0) {
    let best = 0;
    for (let i = 1; i < ws.length; i++) if (ws[i]! > ws[best]!) best = i;
    out[best] = r2(out[best]! + diff);
  }
  return out;
}

/** Money metric keys (rounded to cents, split with allocateMoney). */
export function isMoneyKey(key: string): boolean {
  return key === "spend" || key.includes("_value") || key === "video_avg_watch_seconds_sum";
}

export const dayOf = dateOf;
export const hourOfDay = hourOf;
