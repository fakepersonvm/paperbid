// OWNER: scenarios team.
// Guided scenarios: data-driven lessons on top of the sandbox. A ScenarioDef describes the business, a
// pre-built world (setup), goals, rules, a grading rubric, hints and a debrief. ScenarioRun is the live
// state of one attempt, stored in SimState.scenario. See docs/scenarios.md.

import type { Platform, SimState } from "../core/types.ts";
import type { ISODate, ISODateTime } from "../core/time.ts";

// ---------------------------------------------------------------------------------------------
// Scenario definition (authoring format)
// ---------------------------------------------------------------------------------------------

export type ScenarioDifficulty = "beginner" | "intermediate" | "advanced";

export interface ScenarioBrief {
  /** One-line hook shown on the library card. */
  summary: string;
  /** Who you are in this story ("You just joined Northloop as the first paid social hire"). */
  role: string;
  /** Business context: what the company sells, economics, what happened before you arrived. */
  context: string;
  /** The problem to solve, in the client's words. */
  problem: string;
  /** Hard constraints (budget, time, what you may not do). */
  constraints: string[];
  /** Useful facts (break-even CPA, AOV, margins) in "label: value" pairs. */
  facts?: Array<{ label: string; value: string }>;
  /** Where to look first (UI deep links, e.g. "/meta/adsmanager/manage/campaigns"). */
  startHere?: { label: string; href: string };
}

/** A value from `refs` is substituted into payloads: the string "$name" (whole string) or "${name}" inside a string. */
export type SetupPayload = unknown;

export type SetupStep =
  /** Run an engine command as actor "scenario" (logged, shows in activity history as the previous manager). */
  | { cmd: string; payload?: SetupPayload; save?: Record<string, string>; note?: string }
  /** Move the clock forward (delivery runs). */
  | { advanceHours: number }
  | { advanceDays: number }
  /** Escape hatch for things the commands can't express (forcing a review outcome, seeding fatigue). */
  | { run: (w: SetupWorld) => void; note?: string };

export interface SetupWorld {
  /** The world being built (mutable). */
  state: SimState;
  /** Named ids ("metaAccount", "campaign", "adSet1"...). */
  refs: Record<string, string>;
  /** Run a command as the scenario actor; throws with the platform error if it fails. */
  cmd<T = Record<string, unknown>>(type: string, payload?: unknown): T;
  /** Run a command and return the raw result (no throw). */
  tryCmd<T = Record<string, unknown>>(type: string, payload?: unknown): { ok: boolean; data?: T; error?: { code: string; message: string } };
  q<T = unknown>(name: string, params?: unknown): T;
  advanceHours(hours: number): void;
  advanceDays(days: number): void;
  ref(name: string): string;
}

export interface ScenarioSetup {
  /** World seed (the learner's run is reproducible from it). */
  seed: number;
  /** When the learner takes over (day 1 of the scenario), on the hour. */
  startAt: ISODateTime;
  /** Days of history simulated before startAt (the world starts at startAt - historyDays). */
  historyDays: number;
  /** Chaos level during the learner's run (setup always runs at 0). Default 0. */
  chaosLevel?: 0 | 1 | 2 | 3;
  /**
   * The brand's market has no random competitor events (promotions, budget surges, new entrants) for the whole
   * world, history included. Use it when the brief or debrief says nothing changed in the market, so a custom seed
   * can't contradict the lesson. Seasonality and the daily cost / demand walk still apply. Default false.
   */
  quietMarket?: boolean;
  /** Steps, executed in order from the history start. Remaining time to startAt is advanced at the end. */
  steps: SetupStep[];
}

export type MetricId =
  | "spend"
  | "impressions"
  | "clicks"
  | "ctr"
  | "cpc"
  | "cpm"
  | "conversions"
  | "cpa"
  | "conversion_value"
  | "roas"
  | "frequency"
  | "reach"
  | "avg_daily_spend"
  | "search_impression_share"
  | "search_lost_is_budget"
  | "search_lost_is_rank"
  | "wasted_spend_share";

export interface MetricScope {
  platform: Platform;
  /** Account ref (defaults to the first account of the platform). */
  account?: string;
  /** Campaign refs; omitted = whole account. Use "*new" to mean campaigns created by the learner. */
  campaigns?: string[];
  /** Meta ad set refs. */
  adSets?: string[];
  /** Meta: which conversion metric counts ("purchases" default for Sales, "leads"...). Google: primary conversions. */
  conversion?: "purchases" | "leads" | "results" | "app_installs";
}

export interface MetricWindow {
  /** "scenario" = from the learner's start to the end of the run (default). "last" = the last `days` days of the run. */
  kind: "scenario" | "last";
  days?: number;
  /** "last" only: end the window this many days before the run's end, so conversion-based goals are graded on
   * data that has had time to mature (conversion lag: Google reports conversions on the click date, so the last
   * days keep filling in). Default 0. */
  skipLastDays?: number;
}

export interface MetricRef {
  metric: MetricId;
  scope: MetricScope;
  window?: MetricWindow;
}

export type Comparator = ">=" | "<=";
export type ValueFormat = "money" | "int" | "decimal" | "percent" | "ratio";

export interface ScenarioGoal {
  id: string;
  label: string;
  description?: string;
  metric: MetricRef;
  op: Comparator;
  target: number;
  format: ValueFormat;
  /** Value at which partial credit starts (linear to target). Default: 50% worse than target. */
  partialFrom?: number;
  /** Minimum spend in the window before the goal counts (avoids "CPA met with 1 conversion"). */
  minSpend?: number;
  /** Minimum conversions in the window for cost metrics to count. */
  minConversions?: number;
  /** What the value counts, for UI copy like "at least 50 purchases" (e.g. "purchases", "orders"). */
  unit?: string;
  /**
   * Counterfactual grading (see docs/scenarios.md, "Grading against doing nothing"). The grader re-simulates the
   * same world from the learner's start with no learner commands and reads this goal there too. With this set, the
   * goal also gives full credit when the learner's value beats that do-nothing value by `improve` (0.2 = 20% better,
   * partial credit from 0% up), as long as it is within the absolute sanity `floor` (for "<=" goals the value must be
   * at most `floor`, for ">=" at least `floor`). Credit is the better of the absolute target and this relative path.
   */
  baseline?: { improve: number; floor?: number };
}

/** Command patterns: exact type, "prefix.*", or "*". */
export interface ScenarioRules {
  /** If set, only these command patterns are allowed while the run is active (scenario.*, notifications.*, settings.update, workspace.rename are always allowed). */
  allow?: string[];
  /** Patterns rejected with a scenario error while active. */
  forbid?: Array<{ pattern: string; reason: string }>;
}

export type CheckSpec =
  /** Score a goal (with partial credit). */
  | { type: "goal"; goalId: string }
  /** A metric threshold that isn't a headline goal. */
  | { type: "metric"; metric: MetricRef; op: Comparator; target: number; partialFrom?: number; format?: ValueFormat; minSpend?: number }
  /** Learning resets the learner caused on Meta ad sets (significant edits). */
  | { type: "learningResets"; adSets?: string[]; max: number; zeroAt?: number }
  /** Budget edits above `maxPct` on live entities, as observed hour by hour. */
  | { type: "budgetJumps"; platform?: Platform; maxPct: number; max: number; zeroAt?: number; direction?: "up" | "down" | "both" }
  /** Changes to Smart Bidding targets (tCPA/tROAS) larger than `maxPct`. */
  | { type: "targetJumps"; maxPct: number; max: number; zeroAt?: number }
  /** Hours in which every originally-active campaign on the platform was off. */
  | { type: "pausedEverything"; platform: Platform; maxHours: number }
  /** Count successful commands matching patterns (optionally with payload field matches). */
  | { type: "commands"; patterns: string[]; where?: Record<string, unknown>; min?: number; max?: number; label?: string }
  /** Meta ad set in a learning phase at the end. */
  /** `partial` gives part credit per ad set in other phases (e.g. still "learning", on track, at the deadline). */
  | { type: "learningPhase"; adSets?: string[] | "learner" | "all"; phases: string[]; min?: number; partial?: { phases: string[]; score: number } }
  /** Ads in scope approved and able to deliver; or specific refs in a review state. */
  | { type: "adsApproved"; platform: Platform; ads?: string[]; minApproved?: number; noActiveRejected?: boolean }
  /** Meta ad review state for specific ads (e.g. appealed the false positive). */
  | { type: "adReview"; ad: string; states: string[] }
  /** Meta campaign (created by the learner or ref) declares special ad categories. */
  | { type: "specialAdCategory"; categories: string[]; anyOf?: boolean }
  /** Google: share of Search spend on irrelevant search terms. */
  | { type: "wastedSpend"; maxShare: number; zeroAt: number; campaigns?: string[] }
  /** Google: negative keywords added by the learner matching any of these words. */
  | { type: "negatives"; words: string[]; min: number }
  /** Google: average Quality Score (impression-weighted) of enabled keywords in scope. */
  | { type: "qualityScore"; min: number; zeroAt?: number; campaigns?: string[] }
  /** Forbidden actions the learner attempted (each attempt is logged). */
  | { type: "forbiddenAttempts"; max: number }
  /** Escape hatch evaluated in code. */
  | { type: "custom"; evaluate: (c: CheckContext) => CheckOutcome };

export interface RubricCheck {
  id: string;
  /** "outcome" = results on the account. "process" = how you got there (command log, edits). */
  category: "outcome" | "process";
  label: string;
  weight: number;
  check: CheckSpec;
  /** Feedback shown in the grade report. */
  pass: string;
  fail: string;
  partial?: string;
  /**
   * Only award this check once another rubric check (by id) scores above `min` (default 0). Use it for
   * "avoid the mistake" process checks that would otherwise pass when the learner does nothing at all:
   * "no budget jump over 20%" is only an achievement if the budget was actually scaled.
   */
  creditIf?: { check: string; min?: number };
  /**
   * The run can't pass while this check scores 0, whatever the other checks add up to: the overall score is capped
   * just under passScore. Use it for the lesson's core decision (the right objective, the special ad category), so a
   * run that got the decision wrong can't pass on a lucky world.
   */
  required?: boolean;
}

export interface ScenarioHint {
  title: string;
  body: string;
  /** Points deducted from the overall score when revealed. Default 3. */
  cost?: number;
}

export interface ScenarioDebrief {
  /** What was really going on. */
  diagnosis: string;
  /** The right approach, step by step. */
  steps: string[];
  /** Common mistakes and why they hurt. */
  pitfalls: string[];
  /** How this plays out on the real platform. */
  realWorld: string;
  sources?: Array<{ label: string; url: string }>;
}

export interface ScenarioDef {
  id: string;
  /** Bump when setup or rubric changes (stored on runs). */
  version: number;
  title: string;
  platforms: Platform[];
  difficulty: ScenarioDifficulty;
  /** Rough minutes of real time. */
  estMinutes: number;
  skills: string[];
  brandTemplateId: string;
  brief: ScenarioBrief;
  setup: ScenarioSetup;
  timeLimitDays: number;
  goals: ScenarioGoal[];
  rules: ScenarioRules;
  rubric: RubricCheck[];
  hints: ScenarioHint[];
  debrief: ScenarioDebrief;
  /** Overall = outcome * w + process * (1 - w). Default 0.6. */
  outcomeWeight?: number;
  /** Score needed to pass. Default 70. */
  passScore?: number;
}

// ---------------------------------------------------------------------------------------------
// Grading
// ---------------------------------------------------------------------------------------------

export interface CheckOutcome {
  /** 0..1 */
  score: number;
  /** Measured value / evidence shown in the report ("$42.10 cost per purchase", "3 budget jumps"). */
  detail: string;
  value?: number | null;
}

export interface CheckContext {
  state: SimState;
  run: ScenarioRun;
  def: ScenarioDef;
  /** Grading view: true = truth (all conversions, ignores reporting delay). */
  truth: boolean;
  metric(ref: MetricRef): number | null;
  /** Learner commands (successful unless includeFailed) since the run started, up to the end. */
  commands(opts?: { includeFailed?: boolean }): SimState["log"];
}

export interface CheckResult {
  id: string;
  category: "outcome" | "process";
  label: string;
  weight: number;
  score: number;
  status: "pass" | "partial" | "fail";
  detail: string;
  feedback: string;
}

export interface GoalProgress {
  id: string;
  label: string;
  op: Comparator;
  target: number;
  format: ValueFormat;
  /** What the value counts ("purchases"), when the goal defines one. */
  unit?: string | null;
  value: number | null;
  /** 0..1 credit right now. */
  score: number;
  met: boolean;
  /** Why the value doesn't count yet ("Needs at least $200 spend"). */
  note: string | null;
  /** The same metric in the counterfactual world (the scenario re-run from the learner's start with no learner
   * changes). Present on graded goals once the baseline has been computed; null when the metric has no value there. */
  baseline?: number | null;
}

export interface ScenarioGrade {
  scenarioId: string;
  version: number;
  final: boolean;
  gradedAt: ISODateTime;
  outcomeScore: number;
  processScore: number;
  hintPenalty: number;
  overall: number;
  passed: boolean;
  letter: "A" | "B" | "C" | "D" | "F";
  verdict: string;
  goals: GoalProgress[];
  checks: CheckResult[];
  stats: { daysUsed: number; spend: number; commands: number; failedCommands: number; hintsUsed: number; learningResets: number; budgetJumps: number };
  debrief: ScenarioDebrief;
}

// ---------------------------------------------------------------------------------------------
// Live run (SimState.scenario)
// ---------------------------------------------------------------------------------------------

/** Settings that change how the world simulates (coaching only changes what's shown). */
export interface ScenarioStartSettings {
  chaosLevel: 0 | 1 | 2 | 3;
  reportingDelay: boolean;
}

/** Goal values in the do-nothing counterfactual world, at `at`. */
export interface ScenarioBaseline {
  at: ISODateTime;
  goals: Record<string, number | null>;
}

export type ScenarioRunStatus = "active" | "submitted" | "expired" | "abandoned";

export interface BudgetEvent {
  at: ISODateTime;
  platform: Platform;
  entityId: string;
  entityName: string;
  kind: "budget" | "target_cpa" | "target_roas";
  from: number;
  to: number;
  /** Signed change, e.g. 0.5 = +50%. */
  pct: number;
}

export interface ScenarioTracking {
  /** Last observed budgets / targets by key ("meta:adset:<id>", "google:budget:<id>", "google:tcpa:<campaignId>"). */
  values: Record<string, number>;
  events: BudgetEvent[];
  /** Meta learning resetCount per ad set when the learner took over (or when first seen). */
  resetBaseline: Record<string, number>;
  /** Campaign ids active at start, per platform. */
  activeAtStart: Record<Platform, string[]>;
  /** Hours in which every campaign active at start (and every learner campaign) on the platform was off. */
  allPausedHours: Record<Platform, number>;
  /** Daily goal snapshots for the HUD sparkline (bounded). */
  daily: Array<{ date: ISODate; values: Record<string, number | null> }>;
  /** Ids existing when the learner took over (to tell learner-created entities apart). */
  initialIds: string[];
}

export interface ScenarioRun {
  scenarioId: string;
  version: number;
  title: string;
  status: ScenarioRunStatus;
  /** True once the learner chose "Keep playing in sandbox" (HUD hidden, no restrictions). */
  sandbox: boolean;
  seed: number;
  /** Learner takeover time. */
  startedAt: ISODateTime;
  /** startedAt + timeLimitDays. */
  deadline: ISODateTime;
  endedAt: ISODateTime | null;
  /** Log seq of the scenario.start entry; learner commands have higher seqs. */
  startSeq: number;
  /** Log seq at the end (submit/expiry); null while active. */
  endSeq: number | null;
  /** Named ids from setup. */
  refs: Record<string, string>;
  hintsRevealed: Array<{ index: number; at: ISODateTime }>;
  tracking: ScenarioTracking;
  grade: ScenarioGrade | null;
  /** Counterfactual goal values (truth view) at the end of the run, computed once when the run ends. Null when the
   * scenario changed version since the run started (no comparable do-nothing world). */
  baseline?: ScenarioBaseline | null;
  /** Settings that shape the simulation, as they were at scenario.start; the baseline world is built with these.
   * Missing on runs saved before it existed (the baseline then uses the workspace's current settings). */
  startSettings?: ScenarioStartSettings;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Query shapes (scenario.catalog, scenario.get, scenario.status), exported for clients (web /learn, MCP, CLI)
// ---------------------------------------------------------------------------------------------

export type Difficulty = ScenarioDifficulty;
export type RunStatus = ScenarioRun["status"];

export interface GoalSummary {
  id: string;
  label: string;
  op: ">=" | "<=";
  target: number;
  format: ValueFormat;
  description?: string | null;
  minSpend?: number | null;
  minConversions?: number | null;
  /** What a count goal counts ("purchases", "orders"). */
  unit?: string | null;
}

/** One entry of scenario.catalog. */
export interface ScenarioSummary {
  id: string;
  version: number;
  title: string;
  summary: string;
  platforms: Platform[];
  difficulty: Difficulty;
  estMinutes: number;
  skills: string[];
  brandTemplateId: string;
  timeLimitDays: number;
  historyDays: number;
  goals: GoalSummary[];
  hintCount: number;
}

/** scenario.get: the summary plus the brief, rules and rubric (no hints or debrief). */
export interface ScenarioDetail extends ScenarioSummary {
  brief: ScenarioBrief;
  startAt: string;
  rules: { forbid: Array<{ pattern: string; reason: string }>; allow: string[] | null };
  rubric: Array<{ id: string; category: "outcome" | "process"; label: string; weight: number; /** The run can't pass without this check. */ required?: boolean }>;
  outcomeWeight: number;
  passScore: number;
}

/** scenario.status (null when the workspace has no scenario). */
export interface ScenarioStatus {
  scenarioId: string;
  title: string;
  status: RunStatus;
  sandbox: boolean;
  platforms: Platform[];
  difficulty: Difficulty | null;
  startedAt: string;
  deadline: string;
  endedAt: string | null;
  timeLimitDays: number | null;
  dayNumber: number;
  hoursLeft: number;
  daysLeft: number;
  goals: GoalProgress[];
  goalHistory: Array<{ date: string; values: Record<string, number | null> }>;
  hints: Array<{ index: number; at: string; title: string; body: string; cost: number }>;
  hintsTotal: number;
  nextHintCost: number | null;
  refs: Record<string, string>;
  rules: { forbid: Array<{ pattern: string; reason: string }> };
  grade: ScenarioGrade | null;
  startHere: { label: string; href: string } | null;
}
