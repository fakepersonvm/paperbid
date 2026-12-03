// OWNER: meta delivery team. Automated rules (Ads Manager > Automated rules).
// Rules check their conditions on a schedule (Continuously = as often as possible, ~every 30-60
// minutes; Daily = 12:00 AM account time; Custom = chosen days/times) and act on campaigns, ad sets or
// ads directly (live changes, not drafts). Time ranges include today ("Last 7 days (including today)").
// https://www.facebook.com/business/help/1188085964605553 (verified 2026-11); constants spec/tools.ts.

import type { Ctx, SimState } from "../../core/types.ts";
import { accountDate, accountDayStart, accountHour, accountZone } from "../../core/clock.ts";
import { addDays, dayOfWeek } from "./util.ts";
import type { MetaAd, MetaAdSet, MetaAttributionSetting, MetaAutomatedRule, MetaCampaign, MetaRuleCondition } from "../types.ts";
import { RULE_LIMITS } from "../spec/tools.ts";
import { formatMoney, minDailyBudget, pauseResetsLearning, resolveBudget, significantEdits } from "../model.ts";
import { aggregate } from "../reporting/aggregate.ts";
import { columnValue } from "../reporting/columns.ts";
import { hoursBetween, r2 } from "./util.ts";

const SETTINGS: Record<MetaAutomatedRule["attributionWindow"], MetaAttributionSetting> = {
  "7d_click_1d_view": { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 0, viewThroughDays: 1 },
  "1d_click": { model: "STANDARD", clickThroughDays: 1, engageThroughDays: 0, viewThroughDays: 0 },
  "7d_click": { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 0, viewThroughDays: 0 },
};

function rangeFor(rule: MetaAutomatedRule, today: string, createdAt: string): { since: string; until: string } {
  switch (rule.timeRange) {
    case "TODAY":
      return { since: today, until: today };
    case "YESTERDAY":
      return { since: addDays(today, -1), until: addDays(today, -1) };
    case "LAST_2_DAYS":
      return { since: addDays(today, -1), until: today };
    case "LAST_3_DAYS":
      return { since: addDays(today, -2), until: today };
    case "LAST_7_DAYS":
      return { since: addDays(today, -6), until: today };
    case "LAST_14_DAYS":
      return { since: addDays(today, -13), until: today };
    case "LAST_30_DAYS":
      return { since: addDays(today, -29), until: today };
    default:
      return { since: createdAt.slice(0, 10), until: today };
  }
}

type Entity = MetaCampaign | MetaAdSet | MetaAd;

function entitiesFor(state: SimState, rule: MetaAutomatedRule): Entity[] {
  const { level, mode, entityIds } = rule.applyTo;
  const pool: Entity[] = level === "campaign" ? Object.values(state.meta.campaigns) : level === "adset" ? Object.values(state.meta.adSets) : Object.values(state.meta.ads);
  return pool.filter((e) => {
    if (e.accountId !== rule.accountId || e.publishedAt === null || e.status === "DELETED" || e.status === "ARCHIVED") return false;
    if (mode === "selected") return entityIds.includes(e.id);
    // "All active": the TURN_ON action looks at paused objects instead.
    return rule.action.type === "TURN_ON" ? e.status === "PAUSED" : e.status === "ACTIVE";
  });
}

function campaignOf(state: SimState, e: Entity): MetaCampaign | undefined {
  return "campaignId" in e ? state.meta.campaigns[e.campaignId] : (e as MetaCampaign);
}

function budgetHolder(state: SimState, e: Entity): { holder: MetaCampaign | MetaAdSet; level: "campaign" | "adset" } | null {
  const c = campaignOf(state, e);
  if (!c) return null;
  if ("adSetId" in e) return null; // ads have no budget
  if ("campaignId" in e) return c.advantageCampaignBudget ? null : { holder: e as MetaAdSet, level: "adset" };
  return c.advantageCampaignBudget ? { holder: c, level: "campaign" } : null;
}

function metricValue(state: SimState, rule: MetaAutomatedRule, e: Entity, metric: MetaRuleCondition["metric"], now: string): number | null {
  if (metric === "lifetime_spend") return e.delivery.lifetimeSpend;
  if (metric === "hours_since_creation") return hoursBetween(e.createdAt, now);
  if (metric === "daily_budget") {
    const c = campaignOf(state, e);
    if (!c) return null;
    if ("adSetId" in e) return null;
    const b = "campaignId" in e ? resolveBudget(c, e as MetaAdSet).budget : c.budget;
    return b?.type === "DAILY" ? b.amount : null;
  }
  const today = accountDate(state, rule.accountId, now);
  const range = rangeFor(rule, today, accountDate(state, rule.accountId, e.createdAt));
  const level = "adSetId" in e ? "ad" : "campaignId" in e ? "adset" : "campaign";
  const acc = aggregate(state, { accountId: rule.accountId, level, ids: [e.id], since: range.since, until: range.until, choice: { setting: SETTINGS[rule.attributionWindow] } });
  const v = columnValue(acc, metric);
  return typeof v === "number" ? v : null;
}

function conditionMet(c: MetaRuleCondition, v: number | null): boolean {
  if (v === null || Number.isNaN(v)) return false;
  switch (c.operator) {
    case "GREATER_THAN":
      return v > c.value;
    case "LESS_THAN":
      return v < c.value;
    case "EQUAL":
      return Math.abs(v - c.value) < 1e-9;
    case "IN_RANGE":
      return v >= c.value && v <= (c.value2 ?? c.value);
    case "NOT_IN_RANGE":
      return v < c.value || v > (c.value2 ?? c.value);
  }
  return false;
}

function resetLearning(adSet: MetaAdSet, now: string) {
  adSet.learning.phase = "learning";
  adSet.learning.startedAt = now;
  adSet.learning.eventsSinceStart = 0;
  adSet.learning.exitedAt = null;
  adSet.learning.limitedReason = null;
  adSet.learning.lastSignificantEditAt = now;
  adSet.learning.resetCount += 1;
}

function applyAction(state: SimState, rule: MetaAutomatedRule, e: Entity, now: string): string | null {
  const a = rule.action;
  const changeAmount = (current: number, up: boolean) => {
    const delta = a.unit === "AMOUNT" ? a.amount ?? 0 : (current * (a.amount ?? 0)) / 100;
    let next = r2(up ? current + delta : current - delta);
    if (a.maxBudget !== null && up) next = Math.min(next, a.maxBudget);
    if (a.minBudget !== null && !up) next = Math.max(next, a.minBudget);
    return next;
  };
  switch (a.type) {
    case "NOTIFY":
      return "Notification sent";
    case "TURN_OFF":
      if (e.status !== "ACTIVE") return null;
      e.status = "PAUSED";
      e.updatedAt = now;
      if ("campaignId" in e && !("adSetId" in e)) (e as MetaAdSet).pausedAt = now;
      return "Turned off";
    case "TURN_ON":
      if (e.status !== "PAUSED") return null;
      e.status = "ACTIVE";
      e.updatedAt = now;
      if ("campaignId" in e && !("adSetId" in e)) {
        const s = e as MetaAdSet;
        if (pauseResetsLearning(s.pausedAt, now, accountZone(state, s.accountId))) resetLearning(s, now);
        s.pausedAt = null;
      }
      return "Turned on";
    case "INCREASE_DAILY_BUDGET":
    case "DECREASE_DAILY_BUDGET":
    case "INCREASE_LIFETIME_BUDGET":
    case "DECREASE_LIFETIME_BUDGET": {
      const bh = budgetHolder(state, e);
      if (!bh || !bh.holder.budget) return null;
      const wantType = a.type.includes("DAILY") ? "DAILY" : "LIFETIME";
      if (bh.holder.budget.type !== wantType) return null;
      const last = rule.history.find((h) => h.actionsTaken.some((x) => x.entityId === e.id && x.result.startsWith("Budget")));
      const freq = Math.max(a.frequencyHours ?? RULE_LIMITS.minBudgetChangeFrequencyHours, RULE_LIMITS.minBudgetChangeFrequencyHours);
      if (last && hoursBetween(last.at, now) < freq) return null;
      const before = bh.holder.budget.amount;
      let next = changeAmount(before, a.type.startsWith("INCREASE"));
      const goalMin = bh.level === "adset" ? minDailyBudget((bh.holder as MetaAdSet).performanceGoal, (bh.holder as MetaAdSet).billingEvent) : 1;
      if (wantType === "DAILY") next = Math.max(next, goalMin);
      if (wantType === "LIFETIME") next = Math.max(next, bh.holder.delivery.lifetimeSpend + 1);
      if (next === before) return null;
      const changes = { budget: { type: wantType, amount: next } };
      const sig = significantEdits(bh.level, bh.holder, changes);
      bh.holder.budget = { type: wantType, amount: next };
      bh.holder.updatedAt = now;
      if (sig.length) {
        if (bh.level === "adset") resetLearning(bh.holder as MetaAdSet, now);
        else for (const s of Object.values(state.meta.adSets)) if (s.campaignId === bh.holder.id && s.publishedAt) resetLearning(s, now);
      }
      return `Budget changed from ${formatMoney(before)} to ${formatMoney(next)}`;
    }
    case "INCREASE_BID":
    case "DECREASE_BID": {
      const c = campaignOf(state, e);
      if (!c || "adSetId" in e) return null;
      const holder: MetaCampaign | MetaAdSet = "campaignId" in e ? (c.advantageCampaignBudget ? c : (e as MetaAdSet)) : c;
      if (holder.bidAmount === null) return null;
      const before = holder.bidAmount;
      const delta = a.unit === "AMOUNT" ? a.amount ?? 0 : (before * (a.amount ?? 0)) / 100;
      const next = Math.max(0.01, r2(a.type === "INCREASE_BID" ? before + delta : before - delta));
      holder.bidAmount = next;
      holder.updatedAt = now;
      return `Bid changed from ${formatMoney(before)} to ${formatMoney(next)}`;
    }
  }
  return null;
}

/** Rule schedules run in the ad account's time zone ("Daily" = 12:00 AM account time). */
function due(state: SimState, rule: MetaAutomatedRule, now: string): boolean {
  if (rule.runRequestedAt) return true;
  if (rule.schedule.type === "CONTINUOUSLY") return true;
  if (rule.schedule.type === "DAILY") return accountDayStart(state, rule.accountId, now);
  const h = accountHour(state, rule.accountId, now);
  const dow = dayOfWeek(accountDate(state, rule.accountId, now));
  return rule.schedule.custom.some((d) => d.days.includes(dow) && d.startMinute <= h * 60 && h * 60 < d.endMinute);
}

/** Evaluate due rules at the start of an hour. */
export function runRules(draft: SimState, ctx: Ctx) {
  const now = ctx.now;
  for (const rule of Object.values(draft.meta.rules)) {
    if (rule.status !== "ACTIVE" && !rule.runRequestedAt) continue;
    if (rule.status === "DELETED") continue;
    if (!due(draft, rule, now)) continue;
    rule.runRequestedAt = null;
    rule.lastEvaluatedAt = now;
    const matched: string[] = [];
    const actions: { entityId: string; result: string }[] = [];
    for (const e of entitiesFor(draft, rule)) {
      const ok = rule.conditions.length > 0 && rule.conditions.every((c) => conditionMet(c, metricValue(draft, rule, e, c.metric, now)));
      if (!ok) continue;
      matched.push(e.id);
      const result = applyAction(draft, rule, e, now);
      if (result) actions.push({ entityId: e.id, result });
    }
    if (!matched.length && rule.schedule.type === "CONTINUOUSLY") continue; // keep history readable
    rule.history.unshift({ at: now, matched, actionsTaken: actions });
    if (rule.history.length > RULE_LIMITS.historyKept) rule.history.length = RULE_LIMITS.historyKept;
    if (actions.length && rule.notify.onAction) {
      const names = actions.map((x) => draft.meta.campaigns[x.entityId]?.name ?? draft.meta.adSets[x.entityId]?.name ?? draft.meta.ads[x.entityId]?.name ?? x.entityId);
      ctx.notify({ platform: "meta", accountId: rule.accountId, severity: "info", title: `Your rule "${rule.name}" ran`, body: `${actions[0]!.result} for ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}.`, ref: { kind: "rule", id: rule.id } });
    }
  }
}
