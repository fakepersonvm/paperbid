// OWNER: meta delivery team. Experiments: A/B tests (win probability per version) and lift studies.
//
// Meta A/B tests compare 2-5 versions over 1-30 days on a key metric (cost per result etc.) and show
// the winner with a confidence percentage ("the chance you'd get the same results if you ran the
// test again"); a test can end early once a winner is found.
// https://www.facebook.com/business/help/1738164643098669 ; conversion/brand lift use holdouts
// https://www.facebook.com/business/help/1693381447650068 (verified 2026-11). We estimate the win
// probability with a Bayesian Gamma-Poisson model (results per dollar) using Monte Carlo draws.

import type { Ctx, SimState } from "../../core/types.ts";
import type { Rng } from "../../core/rng.ts";
import { accountDate } from "../../core/clock.ts";
import type { MetaExperiment } from "../types.ts";
import { EXPERIMENT_LIMITS } from "../spec/tools.ts";
import { aggregate } from "../reporting/aggregate.ts";
import { columnValue, type Acc } from "../reporting/columns.ts";
import { incrementalityOf } from "./profile.ts";
import { hoursBetween, clamp } from "./util.ts";

/** Gamma(shape, 1) sample (Marsaglia-Tsang). */
function gamma(rng: Rng, shape: number): number {
  if (shape < 1) return gamma(rng, shape + 1) * Math.pow(Math.max(1e-12, rng.next()), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let i = 0; i < 100; i++) {
    let x: number;
    let v: number;
    do {
      x = rng.normal();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng.next();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(Math.max(1e-12, u)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return shape;
}

/** Normal CDF. */
export function phi(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

/** Which count backs the key metric, and whether higher values are better. */
export function keyMetricBasis(key: string): { count: string; higherIsBetter: boolean; column: string } {
  switch (key) {
    case "cost_per_purchase":
      return { count: "purchases", higherIsBetter: false, column: "cost_per_purchase" };
    case "cost_per_lead":
      return { count: "leads", higherIsBetter: false, column: "cost_per_lead" };
    case "cost_per_landing_page_view":
      return { count: "landing_page_views", higherIsBetter: false, column: "cost_per_landing_page_view" };
    case "cost_per_link_click":
      return { count: "link_clicks", higherIsBetter: false, column: "cpc_link" };
    case "cost_per_app_install":
      return { count: "app_installs", higherIsBetter: false, column: "cost_per_app_install" };
    case "cost_per_thruplay":
      return { count: "thruplays", higherIsBetter: false, column: "cost_per_thruplay" };
    case "cpm":
      return { count: "impressions", higherIsBetter: false, column: "cpm" };
    case "purchase_roas":
      return { count: "purchases", higherIsBetter: true, column: "purchase_roas" };
    default:
      return { count: "results", higherIsBetter: false, column: "cost_per_result" };
  }
}

/** Chance each cell is the best (results per dollar) under a Gamma-Poisson model. */
export function winProbabilities(rng: Rng, cells: { id: string; spend: number; count: number; valuePerCount?: number }[], draws = 3000): Record<string, number> {
  const wins: Record<string, number> = {};
  for (const c of cells) wins[c.id] = 0;
  const eligible = cells.filter((c) => c.spend > 0);
  if (eligible.length < 2) {
    for (const c of cells) wins[c.id] = eligible.length === 1 && c.spend > 0 ? 1 : 0;
    return wins;
  }
  for (let i = 0; i < draws; i++) {
    let best = "";
    let bestV = -Infinity;
    for (const c of eligible) {
      const v = (gamma(rng, c.count + 1) / c.spend) * (c.valuePerCount ?? 1);
      if (v > bestV) {
        bestV = v;
        best = c.id;
      }
    }
    wins[best] = (wins[best] ?? 0) + 1;
  }
  for (const k of Object.keys(wins)) wins[k] = Math.round((wins[k]! / draws) * 1000) / 1000;
  return wins;
}

function cellAcc(state: SimState, exp: MetaExperiment, cell: MetaExperiment["cells"][number], since: string, until: string): Acc {
  const ids = cell.adSetIds.length ? cell.adSetIds : cell.campaignIds;
  return aggregate(state, { accountId: exp.accountId, level: cell.adSetIds.length ? "adset" : "campaign", ids, since, until });
}

function countOf(acc: Acc, count: string): number {
  if (count === "results") return acc.results;
  const v = columnValue(acc, count);
  return typeof v === "number" ? v : 0;
}

/** Recompute an experiment's results. */
export function computeExperimentResults(state: SimState, rng: Rng, exp: MetaExperiment): NonNullable<MetaExperiment["results"]> {
  const since = accountDate(state, exp.accountId, exp.startTime);
  const until = accountDate(state, exp.accountId, exp.endTime < state.now ? exp.endTime : state.now);
  const basis = keyMetricBasis(exp.keyMetric);
  const perCell: NonNullable<MetaExperiment["results"]>["perCell"] = {};
  const accs = new Map<string, Acc>();
  for (const cell of exp.cells) {
    const acc = cellAcc(state, exp, cell, since, until);
    accs.set(cell.id, acc);
    const spend = (acc.metrics.spend ?? 0);
    const kv = columnValue(acc, basis.column);
    perCell[cell.id] = { spend: Math.round(spend * 100) / 100, results: countOf(acc, basis.count), keyMetricValue: typeof kv === "number" ? Math.round(kv * 100) / 100 : null };
  }
  let winProbability: Record<string, number> = {};
  let winnerCellId: string | null = null;
  let lift: NonNullable<MetaExperiment["results"]>["lift"] = null;
  if (exp.type === "AB_TEST") {
    const cells = exp.cells.map((c) => {
      const acc = accs.get(c.id)!;
      const count = basis.count === "impressions" ? Math.round((acc.metrics.impressions ?? 0) / 1000) : countOf(acc, basis.count);
      const valuePerCount = basis.higherIsBetter && count > 0 ? (acc.attributed.purchase_value ?? 0) / count : undefined;
      return { id: c.id, spend: acc.metrics.spend ?? 0, count, valuePerCount };
    });
    winProbability = winProbabilities(rng, cells);
    const best = Object.entries(winProbability).sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= EXPERIMENT_LIMITS.winnerConfidence && cells.every((c) => c.spend > 0)) winnerCellId = best[0];
  } else {
    const test = exp.cells.filter((c) => !c.isHoldout);
    const holdout = exp.cells.find((c) => c.isHoldout);
    const h = clamp(holdout?.share ?? EXPERIMENT_LIMITS.liftHoldoutPctDefault / 100, 0.02, 0.5);
    let attributedConv = 0;
    let incremental = 0;
    let reach = 0;
    let recallers = 0;
    for (const c of test) {
      const acc = accs.get(c.id)!;
      attributedConv += acc.results;
      reach += acc.reach();
      recallers += acc.metrics.estimated_ad_recallers ?? 0;
      for (const id of c.adSetIds.length ? c.adSetIds : Object.values(state.meta.adSets).filter((s) => c.campaignIds.includes(s.campaignId)).map((s) => s.id)) {
        const s = state.meta.adSets[id];
        if (!s) continue;
        const a = aggregate(state, { accountId: exp.accountId, level: "adset", ids: [id], since, until });
        incremental += a.results * incrementalityOf(state, s);
      }
    }
    if (exp.type === "BRAND_LIFT") {
      const liftPct = reach > 0 ? (recallers / reach) * 100 : 0;
      const se = reach > 0 ? Math.sqrt(Math.max(1, recallers)) / reach : 1;
      lift = { incrementalConversions: Math.round(recallers), liftPercent: Math.round(liftPct * 10) / 10, confidence: Math.round(phi(liftPct / 100 / Math.max(1e-6, se * 1.5)) * 100) / 100 };
    } else {
      const noisy = Math.max(0, incremental + rng.normal(0, Math.sqrt(Math.max(1, incremental)) * 0.5));
      const baseline = Math.max(1, (attributedConv - incremental) * 2.2);
      const variance = noisy + baseline + baseline * ((1 - h) / h);
      lift = { incrementalConversions: Math.round(noisy), liftPercent: Math.round((noisy / baseline) * 1000) / 10, confidence: Math.round(phi(noisy / Math.sqrt(Math.max(1, variance))) * 100) / 100 };
    }
  }
  return { updatedAt: state.now, perCell, winProbability, winnerCellId, lift };
}

/** Hourly: start/finish experiments; daily (or on finish): refresh results. */
export function experimentsTick(draft: SimState, ctx: Ctx, dayStarts: ReadonlySet<string>) {
  for (const exp of Object.values(draft.meta.experiments)) {
    const daily = dayStarts.has(exp.accountId);
    if (exp.status === "draft" || exp.status === "completed" || exp.status === "cancelled") continue;
    const rng = ctx.rng.fork(`exp:${exp.id}`);
    if (exp.status === "scheduled" && exp.startTime <= ctx.now) {
      exp.status = "running";
      ctx.notify({ platform: "meta", accountId: exp.accountId, severity: "info", title: "Your test has started", body: `"${exp.name}" is now running. Results will update daily.`, ref: { kind: "experiment", id: exp.id } });
    }
    if (exp.status !== "running") continue;
    const ending = exp.endTime <= ctx.now;
    if (!daily && !ending) continue;
    exp.results = computeExperimentResults(draft, rng, exp);
    const elapsedDays = hoursBetween(exp.startTime, ctx.now) / 24;
    const early = exp.type === "AB_TEST" && exp.endEarlyOnWinner && exp.results.winnerCellId !== null && elapsedDays >= 2;
    if (ending || early) {
      exp.status = "completed";
      const winner = exp.cells.find((c) => c.id === exp.results?.winnerCellId);
      const conf = winner ? Math.round((exp.results.winProbability[winner.id] ?? 0) * 100) : 0;
      const body =
        exp.type === "AB_TEST"
          ? winner
            ? `"${winner.name}" won with ${conf}% confidence${early ? " and the test ended early" : ""}.`
            : "There was no clear winner. Results were too close to be confident another test would get the same outcome."
          : `Lift: ${exp.results.lift?.liftPercent ?? 0}% (${Math.round((exp.results.lift?.confidence ?? 0) * 100)}% confidence).`;
      ctx.notify({ platform: "meta", accountId: exp.accountId, severity: "success", title: "Your test results are ready", body: `"${exp.name}": ${body}`, ref: { kind: "experiment", id: exp.id } });
      for (const c of exp.cells) {
        for (const id of [...c.campaignIds, ...c.adSetIds]) {
          const e = draft.meta.campaigns[id] ?? draft.meta.adSets[id];
          if (e && e.experimentId === exp.id) e.experimentId = null;
        }
      }
    }
  }
}
