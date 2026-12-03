// OWNER: google-delivery. Experiment lifecycle (Scheduled -> Running -> Ended) and results: per goal metric the
// relative change of the trial arm vs the base arm (normalized by traffic split), confidence intervals from daily
// differences, "Directional" (80% CI) vs "Statistically significant" (95% CI) results.
// Source: https://support.google.com/google-ads/answer/6261395 (verified 2026-11).

import { accountDate } from "../../core/clock.ts";
import type { Ctx, SimState } from "../../core/types.ts";
import type { GoogleExperiment } from "../types.ts";
import { clamp, peekCampaignRt, r4, type DayHist } from "./util.ts";

type Metric = GoogleExperiment["goals"][number]["metric"];

function value(metric: Metric, h: { spend: number; impr: number; clicks: number; conv: number; value: number }): number | null {
  switch (metric) {
    case "CLICKS":
      return h.clicks;
    case "CONVERSIONS":
      return h.conv;
    case "CONVERSION_VALUE":
      return h.value;
    case "COST":
      return h.spend;
    case "IMPRESSIONS":
      return h.impr;
    case "CPC":
      return h.clicks ? h.spend / h.clicks : null;
    case "CPA":
      return h.conv ? h.spend / h.conv : null;
    case "ROAS":
      return h.spend ? h.value / h.spend : null;
    case "CTR":
      return h.impr ? h.clicks / h.impr : null;
  }
}

const fromHist = (d: DayHist) => ({ spend: d[1], impr: d[2], clicks: d[3], conv: d[4], value: d[5] });
const additive = (m: Metric) => m === "CLICKS" || m === "CONVERSIONS" || m === "CONVERSION_VALUE" || m === "COST" || m === "IMPRESSIONS";

/** Midnight upkeep for the experiments of the accounts whose local day starts now (core/clock.ts). */
export function experimentsDaily(draft: SimState, ctx: Ctx, customers: ReadonlySet<string>): void {
  for (const e of Object.values(draft.google.experiments)) {
    if (!customers.has(e.customerId)) continue;
    const today = accountDate(draft, e.customerId);
    if (e.status === "SCHEDULED" && today >= e.startDate) {
      e.status = "ENABLED";
      e.updatedAt = draft.now;
      ctx.notify({ platform: "google", accountId: e.customerId, severity: "info", title: `Experiment "${e.name}" is running`, ref: { kind: "experiment", id: e.id } });
    }
    if (e.status === "ENABLED" && e.endDate && today > e.endDate) {
      e.status = "ENDED";
      e.updatedAt = draft.now;
      ctx.notify({ platform: "google", accountId: e.customerId, severity: "info", title: `Experiment "${e.name}" ended`, body: "Review the results and apply or convert the trial.", ref: { kind: "experiment", id: e.id } });
    }
    if (e.status === "ENABLED" || e.status === "ENDED") e.result = computeResult(draft, e);
  }
}

export function computeResult(draft: SimState, e: GoogleExperiment): GoogleExperiment["result"] {
  if (!e.trialCampaignId) return null;
  const end = e.endDate ?? "9999-12-31";
  const base = (peekCampaignRt(draft, e.baseCampaignId)?.hist ?? []).filter((d) => d[0] >= e.startDate && d[0] <= end);
  const trial = (peekCampaignRt(draft, e.trialCampaignId)?.hist ?? []).filter((d) => d[0] >= e.startDate && d[0] <= end);
  const sT = clamp(e.trafficSplitPercent / 100, 0.01, 0.99);
  const sB = 1 - sT;
  const days = base.filter((b) => trial.some((t) => t[0] === b[0]));
  const goals = e.goals.length ? e.goals : [{ metric: "CONVERSIONS" as Metric, direction: "INCREASE" as const }, { metric: "CLICKS" as Metric, direction: "INCREASE" as const }];
  const metrics: NonNullable<GoogleExperiment["result"]>["metrics"] = [];
  let verdict: NonNullable<GoogleExperiment["result"]>["verdict"] = "NOT_ENOUGH_DATA";
  for (const goal of goals) {
    const sum = (rows: DayHist[]) => rows.reduce((a, d) => ({ spend: a.spend + d[1], impr: a.impr + d[2], clicks: a.clicks + d[3], conv: a.conv + d[4], value: a.value + d[5] }), { spend: 0, impr: 0, clicks: 0, conv: 0, value: 0 });
    const bt = sum(base);
    const tt = sum(trial);
    const bv = value(goal.metric, bt);
    const tv = value(goal.metric, tt);
    const norm = additive(goal.metric);
    const bN = bv === null ? null : norm ? bv / sB : bv;
    const tN = tv === null ? null : norm ? tv / sT : tv;
    const diffs: number[] = [];
    for (const b of days) {
      const t = trial.find((x) => x[0] === b[0])!;
      const vb = value(goal.metric, fromHist(b));
      const vt = value(goal.metric, fromHist(t));
      if (vb === null || vt === null || vb === 0) continue;
      diffs.push((norm ? vt / sT / (vb / sB) : vt / vb) - 1);
    }
    const rel = bN && tN !== null ? tN / bN - 1 : 0;
    const n = diffs.length;
    const mean = n ? diffs.reduce((s, x) => s + x, 0) / n : 0;
    const sd = n > 1 ? Math.sqrt(diffs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 1;
    const se = n > 1 ? sd / Math.sqrt(n) : 1;
    const ciLow = rel - 1.96 * se;
    const ciHigh = rel + 1.96 * se;
    const z = se > 0 ? Math.abs(rel) / se : 0;
    const confidence = clamp(1 - 2 * (1 - normCdf(z)), 0, 0.999);
    const significant = n >= 7 && (ciLow > 0 || ciHigh < 0);
    metrics.push({ metric: goal.metric, base: r4(bN ?? 0), trial: r4(tN ?? 0), relativeChange: r4(rel), ciLow: r4(ciLow), ciHigh: r4(ciHigh), significant, confidence: r4(confidence) });
    if (metrics.length === 1) {
      const good = goal.direction === "DECREASE" ? rel < 0 : rel > 0;
      if (n < 7) verdict = "NOT_ENOUGH_DATA";
      else if (significant) verdict = good ? "SIGNIFICANT_WIN" : "SIGNIFICANT_LOSS";
      else if (Math.abs(rel) > 1.2816 * se) verdict = "DIRECTIONAL";
      else verdict = "NO_DIFFERENCE";
    }
  }
  return { computedAt: draft.now, metrics, verdict };
}

function normCdf(z: number): number {
  // Abramowitz-Stegun approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
