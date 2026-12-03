// OWNER: scenarios team.
// Grading: goals (HUD + outcome checks) and the rubric (outcome checks on results, process checks on the
// command log and on what the tracker observed). Pure over (state, run, def).

import type { LogEntry, SimState } from "../core/types.ts";
import { evalMetric } from "./metrics.ts";
import { learnerResets } from "./observe.ts";
import type { CheckContext, CheckOutcome, CheckResult, CheckSpec, Comparator, GoalProgress, MetricRef, ScenarioBaseline, ScenarioDef, ScenarioGoal, ScenarioGrade, ScenarioRun, ValueFormat } from "./types.ts";

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);

/** Credit for a value against a target with linear partial credit. */
export function thresholdScore(value: number | null, op: Comparator, target: number, partialFrom?: number): number {
  if (value === null || !Number.isFinite(value)) return 0;
  if (op === ">=") {
    if (value >= target) return 1;
    const pf = partialFrom ?? target * 0.5;
    return pf >= target ? 0 : clamp01((value - pf) / (target - pf));
  }
  if (value <= target) return 1;
  const pf = partialFrom ?? target * 1.5;
  return pf <= target ? 0 : clamp01((pf - value) / (pf - target));
}

/** Score for "count must stay <= max", reaching 0 at zeroAt. */
function countScore(count: number, max: number, zeroAt?: number): number {
  if (count <= max) return 1;
  const z = zeroAt ?? max + 3;
  return z <= max ? 0 : clamp01((z - count) / (z - max));
}

export function formatValue(v: number | null, f: ValueFormat): string {
  if (v === null || !Number.isFinite(v)) return "—";
  switch (f) {
    case "money":
      return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case "int":
      return Math.round(v).toLocaleString("en-US");
    case "decimal":
      return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
    case "percent":
      return `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
    case "ratio":
      return `${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`;
  }
}

function patternMatch(type: string, pattern: string): boolean {
  if (pattern === "*") return true;
  if (pattern.endsWith(".*")) return type.startsWith(pattern.slice(0, -1));
  return type === pattern;
}
export const matchesAny = (type: string, patterns: string[]) => patterns.some((p) => patternMatch(type, p));

function getPath(obj: unknown, path: string): unknown {
  let cur = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function whereMatches(payload: unknown, where: Record<string, unknown> | undefined, refs: Record<string, string>): boolean {
  if (!where) return true;
  const sub = (v: unknown): unknown => (typeof v === "string" && v.startsWith("$") ? (refs[v.slice(1)] ?? v) : Array.isArray(v) ? v.map(sub) : v);
  return Object.entries(where).every(([k, raw]) => {
    const v = sub(raw);
    const actual = getPath(payload, k);
    if (Array.isArray(v)) return v.includes(actual as never);
    return JSON.stringify(actual) === JSON.stringify(v);
  });
}

/** Learner log entries (after scenario.start, up to the end), excluding scenario.* commands. */
export function learnerLog(state: SimState, run: ScenarioRun, includeFailed = false): LogEntry[] {
  const end = run.endSeq ?? Infinity;
  return state.log.filter((l) => l.seq > run.startSeq && l.seq <= end && l.actor !== "scenario" && l.actor !== "system" && !l.type.startsWith("scenario.") && (includeFailed || l.ok));
}

/** Relative improvement of `value` over the do-nothing `baseline` in the goal's direction (0.2 = 20% better).
 * A baseline with no value (no conversions, so no CPA) or zero (no purchases) counts any real value as an improvement. */
export function improvementOver(value: number | null, baseline: number | null | undefined, op: Comparator): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (baseline === null || baseline === undefined || !Number.isFinite(baseline)) return op === "<=" ? Infinity : value > 0 ? Infinity : 0;
  if (op === ">=") return baseline > 0 ? (value - baseline) / baseline : value > 0 ? Infinity : 0;
  return baseline > 0 ? (baseline - value) / baseline : value <= 0 ? 0 : -Infinity;
}

/**
 * Goal progress. `baseline` is the goal's value in the do-nothing world (undefined when not computed, e.g. the live
 * HUD). `acted` is false when the learner hasn't changed the account: then the result is the do-nothing world, so the
 * goal earns no credit (an idle run can't pass on a lucky seed).
 */
export function goalProgress(state: SimState, run: ScenarioRun, goal: ScenarioGoal, truth: boolean, baseline?: number | null, acted = true): GoalProgress {
  const value = evalMetric(state, run, goal.metric, truth);
  let note: string | null = null;
  let score = thresholdScore(value, goal.op, goal.target, goal.partialFrom);
  if (goal.baseline && baseline !== undefined && value !== null) {
    const { improve, floor } = goal.baseline;
    const withinFloor = floor === undefined || (goal.op === ">=" ? value >= floor : value <= floor);
    const imp = improvementOver(value, baseline, goal.op);
    const rel = withinFloor && imp !== null ? (imp === Infinity ? 1 : thresholdScore(imp, ">=", improve, 0)) : 0;
    if (rel > score) {
      score = rel;
      if (rel >= 1) note = `Counts as met: ${Math.round(improve * 100)}%+ better than doing nothing (${formatValue(baseline ?? null, goal.format)}).`;
    }
  }
  if (goal.minSpend !== undefined) {
    const spend = evalMetric(state, run, { ...goal.metric, metric: "spend" }, truth) ?? 0;
    if (spend < goal.minSpend) {
      note = `Counts once you've spent at least ${formatValue(goal.minSpend, "money")} (so far ${formatValue(spend, "money")}).`;
      score = Math.min(score, 0);
    }
  }
  if (goal.minConversions !== undefined) {
    const conv = evalMetric(state, run, { ...goal.metric, metric: "conversions" }, truth) ?? 0;
    if (conv < goal.minConversions) {
      note = `Counts once you have at least ${goal.minConversions} conversions (so far ${formatValue(conv, "decimal")}).`;
      score = Math.min(score, 0);
    }
  }
  if (!acted && score > 0) {
    note = "No credit: nothing was changed, so this is what the account does on its own.";
    score = 0;
  }
  if (value === null && !note) note = "No data yet.";
  return { id: goal.id, label: goal.label, op: goal.op, target: goal.target, format: goal.format, unit: goal.unit ?? null, value, score: Math.round(score * 1000) / 1000, met: score >= 1, note, ...(baseline !== undefined ? { baseline } : {}) };
}

function metaAdSetsInScope(state: SimState, run: ScenarioRun, which: string[] | "learner" | "all" | undefined): string[] {
  const initial = new Set(run.tracking.initialIds);
  const all = Object.values(state.meta.adSets).filter((s) => s.publishedAt && s.status === "ACTIVE" && state.accounts[s.accountId]);
  if (which === "learner") return all.filter((s) => !initial.has(s.id)).map((s) => s.id);
  if (!which || which === "all") return all.map((s) => s.id);
  return which.map((r) => run.refs[r] ?? r);
}

function evaluate(spec: CheckSpec, c: CheckContext, goals: Map<string, GoalProgress>): CheckOutcome {
  const { state, run } = c;
  switch (spec.type) {
    case "goal": {
      const g = goals.get(spec.goalId);
      if (!g) return { score: 0, detail: `Unknown goal ${spec.goalId}` };
      return { score: g.score, value: g.value, detail: g.note && g.score < 1 ? `${formatValue(g.value, g.format)} (${g.note})` : `${formatValue(g.value, g.format)} (target ${g.op === ">=" ? "at least" : "at most"} ${formatValue(g.target, g.format)})` };
    }
    case "metric": {
      const v = c.metric(spec.metric);
      let score = thresholdScore(v, spec.op, spec.target, spec.partialFrom);
      if (spec.minSpend !== undefined && (c.metric({ ...spec.metric, metric: "spend" }) ?? 0) < spec.minSpend) score = 0;
      const f = spec.format ?? "decimal";
      return { score, value: v, detail: `${formatValue(v, f)} (target ${spec.op === ">=" ? "at least" : "at most"} ${formatValue(spec.target, f)})` };
    }
    case "learningResets": {
      const ids = spec.adSets?.map((r) => run.refs[r] ?? r);
      const n = learnerResets(state, run, ids);
      return { score: countScore(n, spec.max, spec.zeroAt), value: n, detail: `${n} learning reset${n === 1 ? "" : "s"} caused by significant edits` };
    }
    case "budgetJumps": {
      const dir = spec.direction ?? "both";
      const evs = run.tracking.events.filter((e) => e.kind === "budget" && (!spec.platform || e.platform === spec.platform) && Math.abs(e.pct) > spec.maxPct / 100 + 0.005 && (dir === "both" || (dir === "up" ? e.pct > 0 : e.pct < 0)));
      const worst = evs.reduce((m, e) => Math.max(m, Math.abs(e.pct)), 0);
      return { score: countScore(evs.length, spec.max, spec.zeroAt), value: evs.length, detail: evs.length ? `${evs.length} budget change${evs.length === 1 ? "" : "s"} over ${spec.maxPct}% (largest ${Math.round(worst * 100)}%)` : `No budget change over ${spec.maxPct}%` };
    }
    case "targetJumps": {
      const evs = run.tracking.events.filter((e) => e.kind !== "budget" && Math.abs(e.pct) > spec.maxPct / 100 + 1e-9);
      return { score: countScore(evs.length, spec.max, spec.zeroAt), value: evs.length, detail: evs.length ? `${evs.length} bid target change${evs.length === 1 ? "" : "s"} over ${spec.maxPct}%` : `No target change over ${spec.maxPct}%` };
    }
    case "pausedEverything": {
      const h = run.tracking.allPausedHours[spec.platform];
      return { score: h <= spec.maxHours ? 1 : countScore(h, spec.maxHours, spec.maxHours + 48), value: h, detail: h ? `Everything was off for ${h} hour${h === 1 ? "" : "s"}` : "Delivery never fully stopped" };
    }
    case "commands": {
      const n = c.commands().filter((l) => matchesAny(l.type, spec.patterns) && whereMatches(l.payload, spec.where, run.refs)).length;
      let score = 1;
      if (spec.min !== undefined && n < spec.min) score = spec.min > 0 ? clamp01(n / spec.min) : 1;
      if (spec.max !== undefined && n > spec.max) score = 0;
      return { score, value: n, detail: `${n} × ${spec.label ?? spec.patterns.join(", ")}` };
    }
    case "learningPhase": {
      const ids = metaAdSetsInScope(state, run, spec.adSets);
      const hits = ids.filter((id) => spec.phases.includes(state.meta.adSets[id]?.learning.phase ?? ""));
      const partialHits = spec.partial ? ids.filter((id) => spec.partial!.phases.includes(state.meta.adSets[id]?.learning.phase ?? "")).length : 0;
      const min = spec.min ?? 1;
      const labels = ids.map((id) => `${state.meta.adSets[id]?.name ?? id}: ${phaseLabel(state.meta.adSets[id]?.learning.phase)}`);
      return { score: learningPhaseScore(hits.length, partialHits, min, spec.partial?.score ?? 0), value: hits.length, detail: labels.length ? labels.slice(0, 4).join("; ") : "No active ad sets" };
    }
    case "adsApproved": {
      if (spec.platform === "meta") {
        const ids = spec.ads ? new Set(spec.ads.map((r) => run.refs[r] ?? r)) : null;
        const ads = Object.values(state.meta.ads).filter((a) => a.publishedAt && a.status !== "DELETED" && state.accounts[a.accountId] && (!ids || ids.has(a.id)));
        const approved = ads.filter((a) => a.status === "ACTIVE" && (a.review.status === "APPROVED" || a.review.status === "APPROVED_LIMITED")).length;
        const activeRejected = ads.filter((a) => a.status === "ACTIVE" && a.review.status === "REJECTED").length;
        let score = clamp01(approved / Math.max(1, spec.minApproved ?? 1));
        if (spec.noActiveRejected && activeRejected) score *= 0.5;
        return { score, value: approved, detail: `${approved} approved active ad${approved === 1 ? "" : "s"}${activeRejected ? `, ${activeRejected} rejected ad${activeRejected === 1 ? "" : "s"} still on` : ""}` };
      }
      const ids = spec.ads ? new Set(spec.ads.map((r) => run.refs[r] ?? r)) : null;
      const ads = Object.values(state.google.ads).filter((a) => a.status === "ENABLED" && state.accounts[a.customerId] && (!ids || ids.has(a.id)));
      const approved = ads.filter((a) => a.policy.approvalStatus === "APPROVED" || a.policy.approvalStatus === "APPROVED_LIMITED").length;
      const dis = ads.filter((a) => a.policy.approvalStatus === "DISAPPROVED").length;
      let score = clamp01(approved / Math.max(1, spec.minApproved ?? 1));
      if (spec.noActiveRejected && dis) score *= 0.5;
      return { score, value: approved, detail: `${approved} eligible ad${approved === 1 ? "" : "s"}${dis ? `, ${dis} disapproved still enabled` : ""}` };
    }
    case "adReview": {
      const ad = state.meta.ads[run.refs[spec.ad] ?? spec.ad];
      const st = ad?.review.status ?? "MISSING";
      const appeal = ad?.review.appeal?.status ? ` (appeal ${ad.review.appeal.status})` : "";
      return { score: spec.states.includes(st) ? 1 : 0, value: null, detail: `${ad?.name ?? spec.ad}: ${reviewLabel(st)}${appeal}` };
    }
    case "specialAdCategory": {
      const initial = new Set(run.tracking.initialIds);
      const camps = Object.values(state.meta.campaigns).filter((x) => !initial.has(x.id) && x.publishedAt && x.status !== "DELETED" && state.accounts[x.accountId]);
      let best = 0;
      let label = "No new published campaign";
      for (const x of camps) {
        const has = spec.categories.filter((cat) => x.specialAdCategories.includes(cat as never)).length;
        const s = spec.anyOf ? (has > 0 ? 1 : 0) : has / spec.categories.length;
        if (s >= best) {
          best = s;
          label = `"${x.name}": ${x.specialAdCategories.length ? x.specialAdCategories.join(", ") : "no special ad category"}`;
        }
      }
      return { score: best, value: null, detail: label };
    }
    case "wastedSpend": {
      const v = c.metric({ metric: "wasted_spend_share", scope: { platform: "google", ...(spec.campaigns ? { campaigns: spec.campaigns } : {}) }, window: { kind: "last", days: 7 } });
      return { score: v === null ? 0 : thresholdScore(v, "<=", spec.maxShare, spec.zeroAt), value: v, detail: `${formatValue(v, "percent")} of search spend on irrelevant terms in the last 7 days (target at most ${formatValue(spec.maxShare, "percent")})` };
    }
    case "negatives": {
      const initial = new Set(run.tracking.initialIds);
      const g = state.google;
      const texts: string[] = [];
      for (const k of Object.values(g.adGroupCriteria)) if (k.negative && k.status !== "REMOVED" && !initial.has(k.id) && k.target.kind === "KEYWORD") texts.push(k.target.text);
      for (const k of Object.values(g.campaignCriteria)) if (k.negative && k.status !== "REMOVED" && !initial.has(k.id) && k.target.kind === "KEYWORD") texts.push(k.target.text);
      for (const k of Object.values(g.sharedCriteria)) {
        const set = g.sharedSets[k.sharedSetId];
        if (!initial.has(k.id) && k.target.kind === "KEYWORD" && set && set.status !== "REMOVED" && (set.type === "ACCOUNT_LEVEL_NEGATIVE_KEYWORDS" || set.type === "NEGATIVE_KEYWORDS")) texts.push(k.target.text);
      }
      const words = spec.words.map((w) => w.toLowerCase());
      const hits = texts.filter((t) => words.some((w) => t.toLowerCase().includes(w)));
      return { score: clamp01(hits.length / Math.max(1, spec.min)), value: hits.length, detail: hits.length ? `${hits.length} relevant negative${hits.length === 1 ? "" : "s"} added (${hits.slice(0, 5).join(", ")}${hits.length > 5 ? "…" : ""})` : `No relevant negatives added (${texts.length} negatives total)` };
    }
    case "qualityScore": {
      const camps = spec.campaigns ? new Set(spec.campaigns.map((r) => run.refs[r] ?? r)) : null;
      let wsum = 0;
      let w = 0;
      for (const k of Object.values(state.google.adGroupCriteria)) {
        if (k.negative || k.status !== "ENABLED" || k.target.kind !== "KEYWORD" || !state.accounts[k.customerId]) continue;
        if (camps && !camps.has(k.campaignId)) continue;
        const ag = state.google.adGroups[k.adGroupId];
        const camp = state.google.campaigns[k.campaignId];
        if (!ag || ag.status !== "ENABLED" || !camp || camp.status !== "ENABLED") continue;
        const qs = k.quality?.qualityScore;
        if (!qs) continue;
        wsum += qs;
        w += 1;
      }
      const avg = w ? wsum / w : null;
      return { score: avg === null ? 0 : thresholdScore(avg, ">=", spec.min, spec.zeroAt ?? Math.max(1, spec.min - 3)), value: avg, detail: avg === null ? "No enabled keywords with a Quality Score yet" : `Average Quality Score ${avg.toFixed(1)}/10 across ${w} keyword${w === 1 ? "" : "s"}` };
    }
    case "forbiddenAttempts": {
      const n = c.commands({ includeFailed: true }).filter((l) => !l.ok && l.error?.code === "scenario_forbidden").length;
      return { score: n <= spec.max ? 1 : 0.5, value: n, detail: n ? `${n} blocked attempt${n === 1 ? "" : "s"} at a forbidden action` : "Stayed within the rules" };
    }
    case "custom":
      return spec.evaluate(c);
  }
}

/** Commands that don't touch the ad accounts (they never count as working the account). */
/** Learner commands that don't change the simulated accounts: inbox, preferences and download bookkeeping. */
export const NON_ACCOUNT_COMMANDS = ["notifications.*", "settings.update", "workspace.rename", "meta.leadForm.recordDownload", "google.alert.dismiss", "google.recommendation.dismiss", "meta.recommendation.dismiss", "meta.dataset.dismissDiagnostic"];

/** True once the learner has run at least one successful command that changes the simulated accounts. */
export function learnerActed(state: SimState, run: ScenarioRun): boolean {
  return learnerLog(state, run).some((l) => !matchesAny(l.type, NON_ACCOUNT_COMMANDS));
}

/** Process checks that reward *not* doing something (they pass by default when nothing happens). */
export function isAvoidanceCheck(spec: CheckSpec): boolean {
  switch (spec.type) {
    case "learningResets":
    case "budgetJumps":
    case "targetJumps":
    case "pausedEverything":
    case "forbiddenAttempts":
      return true;
    case "commands":
      return spec.max !== undefined && !spec.min;
    default:
      return false;
  }
}

/**
 * learningPhase score: full credit only once `min` ad sets are in a target phase. Below that, each real hit is worth
 * 1/min and ad sets in a `partial` phase fill only the remaining gap (one per missing hit, at `partialScore` each), so
 * several ad sets still learning can never add up to a real exit.
 */
export function learningPhaseScore(hits: number, partialHits: number, min: number, partialScore: number): number {
  const need = Math.max(1, min);
  if (hits >= need) return 1;
  const gap = need - hits;
  const partial = Math.min(partialHits, gap) * clamp01(partialScore);
  // Never a full score without enough real exits, even with partialScore 1.
  return Math.min(clamp01((hits + partial) / need), (need - 1 + 0.99) / need);
}

function phaseLabel(p: string | undefined): string {
  return p === "learning" ? "Learning" : p === "success" ? "Active (exited learning)" : p === "learning_limited" ? "Learning limited" : p === "not_started" ? "Not started" : p === "not_applicable" ? "No learning phase" : "—";
}

function reviewLabel(s: string): string {
  return ({ APPROVED: "Active (approved)", APPROVED_LIMITED: "Approved (limited)", REJECTED: "Rejected", PENDING_REVIEW: "In review", APPEAL_IN_REVIEW: "In review (review requested)", NOT_SUBMITTED: "Not submitted" } as Record<string, string>)[s] ?? s;
}

function letterFor(score: number): ScenarioGrade["letter"] {
  return score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";
}

const VERDICTS: Record<ScenarioGrade["letter"], string> = {
  A: "Excellent work. This is how an experienced media buyer would handle it.",
  B: "Good job. You solved the main problem; a few choices cost you points.",
  C: "You got there, but the account paid for some avoidable mistakes.",
  D: "Partly solved. Read the debrief and try again with a different approach.",
  F: "Not solved this time. The debrief walks through the right approach.",
};

export function hintPenalty(def: ScenarioDef, run: ScenarioRun): number {
  return run.hintsRevealed.reduce((s, h) => s + (def.hints[h.index]?.cost ?? 3), 0);
}

/** Grade a run. `final` grades use the truth view; provisional ones too (they're for API/MCP agents and tests).
 * `baseline` holds the goals' values in the do-nothing world (computeBaseline); without it, goals are graded on their
 * absolute targets only. */
export function gradeRun(state: SimState, run: ScenarioRun, def: ScenarioDef, final: boolean, baseline?: ScenarioBaseline | null): ScenarioGrade {
  const truth = true;
  const acted = learnerActed(state, run);
  const goals = def.goals.map((g) => goalProgress(state, run, g, truth, baseline ? (baseline.goals[g.id] ?? null) : undefined, acted));
  const goalMap = new Map(goals.map((g) => [g.id, g]));
  const ctx: CheckContext = {
    state,
    run,
    def,
    truth,
    metric: (ref: MetricRef) => evalMetric(state, run, ref, truth),
    commands: (o) => learnerLog(state, run, o?.includeFailed ?? false),
  };
  const checks: CheckResult[] = def.rubric.map((r) => {
    let out: CheckOutcome;
    try {
      out = evaluate(r.check, ctx, goalMap);
    } catch (e) {
      out = { score: 0, detail: `Couldn't evaluate: ${(e as Error).message}` };
    }
    const score = Math.round(clamp01(out.score) * 1000) / 1000;
    const status = score >= 0.999 ? "pass" : score > 0 ? "partial" : "fail";
    return { id: r.id, category: r.category, label: r.label, weight: r.weight, score, status, detail: out.detail, feedback: status === "pass" ? r.pass : status === "partial" ? (r.partial ?? r.fail) : r.fail };
  });
  // Gated checks: no credit for avoiding a mistake on a task that wasn't attempted.
  for (const [i, r] of def.rubric.entries()) {
    if (!r.creditIf) continue;
    const gate = checks.find((c) => c.id === r.creditIf!.check);
    if (!gate || gate.score > (r.creditIf.min ?? 0)) continue;
    const c = checks[i]!;
    checks[i] = { ...c, score: 0, status: "fail", detail: `No credit until "${gate.label}" is at least partly achieved (${c.detail})`, feedback: `Avoiding this mistake only counts once "${gate.label}" is underway.` };
  }
  // Doing nothing earns no credit for avoiding mistakes: "no budget jumps", "no learning resets", "never paused
  // everything" and "stayed within the rules" are only achievements when the learner actually worked the account.
  // (creditIf gates this per check; this covers the idle run for every scenario, whatever the world's seed did.)
  if (!acted) {
    for (const [i, r] of def.rubric.entries()) {
      const c = checks[i]!;
      if (r.category !== "process" || !isAvoidanceCheck(r.check) || c.score === 0) continue;
      checks[i] = { ...c, score: 0, status: "fail", detail: `No credit: no changes were made to the account (${c.detail})`, feedback: "Avoiding a mistake only counts once you've worked on the account." };
    }
  }
  const avg = (cat: "outcome" | "process") => {
    const xs = checks.filter((x) => x.category === cat);
    const w = xs.reduce((s, x) => s + x.weight, 0);
    return w ? (xs.reduce((s, x) => s + x.score * x.weight, 0) / w) * 100 : null;
  };
  const o = avg("outcome");
  const p = avg("process");
  const outcomeScore = Math.round(o ?? p ?? 0);
  const processScore = Math.round(p ?? o ?? 0);
  const ow = def.outcomeWeight ?? 0.6;
  const penalty = hintPenalty(def, run);
  const passScore = def.passScore ?? 70;
  let overall = Math.max(0, Math.min(100, Math.round(ow * outcomeScore + (1 - ow) * processScore - penalty)));
  const missedRequired = def.rubric.filter((r, i) => r.required && checks[i]!.score === 0);
  if (missedRequired.length && overall >= passScore) overall = Math.max(0, passScore - 1);
  const letter = letterFor(overall);
  const log = learnerLog(state, run, true);
  let spend = 0;
  for (const p of def.platforms) spend += evalMetric(state, run, { metric: "spend", scope: { platform: p } }, true) ?? 0;
  const endAt = run.endedAt ?? state.now;
  return {
    scenarioId: def.id,
    version: def.version,
    final,
    gradedAt: state.now,
    outcomeScore,
    processScore,
    hintPenalty: penalty,
    overall,
    passed: overall >= passScore,
    letter,
    verdict: missedRequired.length ? `${VERDICTS[letter]} A run can't pass without: ${missedRequired.map((r) => r.label).join("; ")}.` : VERDICTS[letter],
    goals,
    checks,
    stats: {
      daysUsed: Math.round(((Date.parse(endAt) - Date.parse(run.startedAt)) / 86_400_000) * 10) / 10,
      spend: Math.round(spend * 100) / 100,
      commands: log.filter((l) => l.ok).length,
      failedCommands: log.filter((l) => !l.ok).length,
      hintsUsed: run.hintsRevealed.length,
      learningResets: learnerResets(state, run),
      budgetJumps: run.tracking.events.filter((e) => e.kind === "budget" && Math.abs(e.pct) > 0.2 + 1e-9).length,
    },
    debrief: def.debrief,
  };
}
