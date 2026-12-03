// OWNER: meta delivery team. Budget pacing.
//
// Meta rules (Meta Business Help Center, "About daily and lifetime budgets",
// https://www.facebook.com/business/help/190490051321426, verified 2026-11; spec/bidding.ts):
// - Daily budgets: may spend up to 75% more than the daily budget on a given day (better
//   opportunities), but never more than 7x the daily budget in a calendar week (Sunday-Saturday).
// - Lifetime budgets: paced across the schedule; ad scheduling (dayparting) only with lifetime budgets;
//   a day may again take up to 1.75x its even share; never more than the lifetime budget.
// - Budget scheduling raises the daily budget during scheduled periods (model.effectiveDailyBudget).
// The sim decides today's target once per day (deterministic "opportunity" shock per entity and day,
// balanced against what was already spent this week), then releases it hour by hour following the
// brand's demand curve, catching up if earlier hours under-delivered.

import type { ISODate, ISODateTime } from "../../core/time.ts";
import { localDateOf, zonedInstant, UTC_ZONE } from "../../core/time.ts";
import { addDays, dayOfWeek } from "./util.ts";
import type { FullBrand } from "../../market/types.ts";
import type { MetaBudget, MetaBudgetSchedule, MetaDaypart, MetaDeliveryRuntime } from "../types.ts";
import { effectiveDailyBudget } from "../model.ts";
import { DAILY_BUDGET_OVERDELIVERY, LIFETIME_BUDGET_PACING } from "../spec/bidding.ts";
import { deliveryHourWeights } from "./attribution.ts";
import { clamp, hashLognormal, r2, weekStartOf } from "./util.ts";

/** Is hour `h` on weekday `dow` inside the ad schedule (empty dayparting = always on)? */
export function inDaypart(dayparting: MetaDaypart[], dow: number, h: number): boolean {
  if (!dayparting.length) return true;
  return dayparting.some((d) => d.days.includes(dow) && d.startMinute <= h * 60 && h * 60 < d.endMinute);
}

/** Hour weights for a day with the ad schedule applied (sum <= 1; zero for scheduled-off hours). */
const hwCache = new WeakMap<object, Map<string, number[]>>();

export function hourWeightsForDay(brand: FullBrand, dayparting: MetaDaypart[], date: ISODate, schedule?: { startTime: ISODateTime; endTime: ISODateTime | null }, tz: string = UTC_ZONE): number[] {
  let m = hwCache.get(brand.seasonality.hourly);
  if (!m) hwCache.set(brand.seasonality.hourly, (m = new Map()));
  const key = `${date}|${tz}|${dayparting.length ? JSON.stringify(dayparting) : ""}|${schedule ? `${schedule.startTime}|${schedule.endTime}` : ""}`;
  let v = m.get(key);
  if (!v) {
    if (m.size > 5000) m.clear();
    v = computeHourWeights(brand, dayparting, date, schedule, tz);
    m.set(key, v);
  }
  return v;
}

/** Hours are local hours of `date` in the account zone `tz`; the schedule's start/end are instants. */
function computeHourWeights(brand: FullBrand, dayparting: MetaDaypart[], date: ISODate, schedule: { startTime: ISODateTime; endTime: ISODateTime | null } | undefined, tz: string): number[] {
  const w = deliveryHourWeights(brand);
  const dow = dayOfWeek(date);
  return w.map((x, h) => {
    if (!inDaypart(dayparting, dow, h)) return 0;
    if (schedule) {
      const slotStart = Date.parse(zonedInstant(date, tz, h));
      if (slotStart + 3_600_000 <= Date.parse(schedule.startTime)) return 0;
      if (schedule.endTime && slotStart >= Date.parse(schedule.endTime)) return 0;
    }
    return x;
  });
}

export interface DayTarget {
  /** What the entity aims to spend today (USD). */
  target: number;
  /** The budget the target derives from (daily budget incl. schedules, or even lifetime share). */
  reference: number;
  /** Weights per hour for releasing the target (normalized to 1 over the day's active hours). */
  weights: number[];
}

function normalize(w: number[]): number[] {
  const s = w.reduce((a, b) => a + b, 0);
  return s > 0 ? w.map((x) => x / s) : w.map(() => 0);
}

export interface PacingInput {
  seed: number;
  entityId: string;
  brand: FullBrand;
  budget: MetaBudget;
  budgetSchedules: MetaBudgetSchedule[];
  schedule: { startTime: ISODateTime; endTime: ISODateTime | null };
  dayparting: MetaDaypart[];
  runtime: MetaDeliveryRuntime;
  now: ISODateTime;
  /** The ad account's IANA zone: "today" and the pacing hours are local (core/clock.ts). */
  tz?: string;
  /** Market demand index today (busy days give more opportunities). */
  demandIndex: number;
}

/** Spend already recorded today / this week for the runtime (0 when the runtime is from an older day). */
export function spentToday(rt: MetaDeliveryRuntime, date: ISODate): number {
  return rt.spendTodayDate === date ? rt.spendToday : 0;
}
export function spentThisWeek(rt: MetaDeliveryRuntime, date: ISODate): number {
  return rt.weekStart === weekStartOf(date) ? rt.spendThisWeek : 0;
}

const targetCache = new Map<string, DayTarget>();

/** Today's spend target for a campaign (Advantage+ campaign budget) or an ad set. Memoized on every
 * input that can change it (budget, schedules, spend before today), so it's stable within a day. */
export function dayTarget(p: PacingInput): DayTarget {
  const date = localDateOf(p.now, p.tz ?? UTC_ZONE);
  const today = spentToday(p.runtime, date);
  const key = [p.seed, p.entityId, date, p.tz ?? UTC_ZONE, p.brand.id, p.budget.type, p.budget.amount, JSON.stringify(p.budgetSchedules), p.schedule.startTime, p.schedule.endTime, JSON.stringify(p.dayparting), r2(spentThisWeek(p.runtime, date) - today), r2(p.runtime.lifetimeSpend - today), p.demandIndex, p.budget.type === "DAILY" ? (effectiveDailyBudget(p.budget, p.budgetSchedules, p.now) ?? 0) : 0].join("|");
  let v = targetCache.get(key);
  if (!v) {
    if (targetCache.size > 20_000) targetCache.clear();
    v = computeDayTarget(p);
    targetCache.set(key, v);
  }
  return v;
}

function computeDayTarget(p: PacingInput): DayTarget {
  const tz = p.tz ?? UTC_ZONE;
  const date = localDateOf(p.now, tz);
  const opp = clamp(hashLognormal(0.14, p.seed, "opp", p.entityId, date) * Math.pow(Math.max(0.3, p.demandIndex), 0.12), 0.55, DAILY_BUDGET_OVERDELIVERY.maxDailyMultiplier);
  const today = spentToday(p.runtime, date);
  if (p.budget.type === "DAILY") {
    const B = effectiveDailyBudget(p.budget, p.budgetSchedules, p.now) ?? p.budget.amount;
    const weights = normalize(hourWeightsForDay(p.brand, [], date, p.schedule, tz));
    // Weekly balance: days this ad set could have run this week (incl. today) vs what it spent.
    const ws = weekStartOf(date);
    const startLocal = localDateOf(p.schedule.startTime, tz);
    const startDate = startLocal > ws ? startLocal : ws;
    const daysActive = Math.max(1, Math.round((Date.parse(date) - Date.parse(startDate)) / 86_400_000) + 1);
    const weekSpentBeforeToday = Math.max(0, spentThisWeek(p.runtime, date) - today);
    const balance = B * (daysActive - 1) - weekSpentBeforeToday; // >0: under-spent earlier this week
    const weeklyRoom = B * DAILY_BUDGET_OVERDELIVERY.maxWeeklyMultipleOfDaily - weekSpentBeforeToday;
    const target = clamp(B * opp + clamp(balance, -B * 0.6, B * 0.6) * 0.5, 0, Math.min(B * DAILY_BUDGET_OVERDELIVERY.maxDailyMultiplier, Math.max(0, weeklyRoom)));
    return { target: r2(target), reference: B, weights };
  }
  // Lifetime budget: even share of the remaining budget over the remaining active time.
  const end = p.schedule.endTime;
  const remaining = Math.max(0, p.budget.amount - (p.runtime.lifetimeSpend - today));
  if (!end || remaining <= 0) return { target: 0, reference: 0, weights: new Array(24).fill(0) };
  const todayW = hourWeightsForDay(p.brand, p.dayparting, date, p.schedule, tz);
  let totalW = todayW.reduce((a, b) => a + b, 0);
  const endDate = localDateOf(end, tz);
  for (let d = addDays(date, 1), i = 0; d <= endDate && i < 400; d = addDays(d, 1), i++) totalW += hourWeightsForDay(p.brand, p.dayparting, d, p.schedule, tz).reduce((a, b) => a + b, 0);
  const todayShare = totalW > 0 ? todayW.reduce((a, b) => a + b, 0) / totalW : 0;
  const even = remaining * todayShare;
  const target = clamp(even * opp, 0, Math.min(even * LIFETIME_BUDGET_PACING.maxDailyMultiplierOfEvenShare, remaining));
  return { target: r2(target), reference: even, weights: normalize(todayW) };
}

/** Money released for this hour: the target's cumulative share through the end of this hour, minus
 * what was already spent today (so slow hours are made up later in the day). */
export function hourAllowance(t: DayTarget, hour: number, spent: number): number {
  let cum = 0;
  for (let h = 0; h <= hour; h++) cum += t.weights[h] ?? 0;
  if ((t.weights[hour] ?? 0) <= 0) return 0;
  return Math.max(0, Math.min(t.target - spent, t.target * cum - spent));
}

/** Cumulative share of the day's pacing weights through the end of `hour`. */
export function cumulativeShare(weights: number[], hour: number): number {
  let cum = 0;
  for (let h = 0; h <= hour; h++) cum += weights[h] ?? 0;
  return cum;
}
