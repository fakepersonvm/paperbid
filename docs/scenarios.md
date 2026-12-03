# Guided scenarios

Scenarios turn the sandbox into lessons. The learner inherits a realistic account with weeks of simulated history and a real problem, works in the simulated Meta Ads and Google Ads UIs against a sim-day deadline, then gets a grade report: **outcome** checks on the results and **process** checks on how they got there (the command log and what the tracker saw), plus a debrief explaining the right approach.

Owner: scenarios team. Code: `packages/engine/src/scenarios/` (engine) and `apps/web/src/components/learn/`, `apps/web/src/app/(sim)/learn/` (UI).

## How a run works

1. **Start.** `scenario.start {scenarioId}` builds the scenario's world in the current workspace. The workspace must be empty (the web app creates a new workspace for each attempt, so the learner's sandbox is never touched); `force: true` replaces a non-empty one. The world is built by running real engine commands as the `scenario` actor, from `startAt - historyDays`, with delivery simulated hour by hour, then the clock runs to `startAt`. Setup commands sit in the log just before the `scenario.start` entry (zero or negative `seq`s), so Activity history shows "the previous manager's" edits.
2. **Play.** The learner uses the normal platform UIs, API, CLI or MCP. While the run is active, `injectFailure` rejects commands that match the scenario's forbidden patterns with `code: "scenario_forbidden"` (logged, and counted by the `forbiddenAttempts` check). `scenario.*`, `notifications.*`, `settings.update` and `workspace.rename` are always allowed.
3. **Track.** Every simulated hour the scenarios tick diffs live budgets and Smart Bidding targets (Meta campaign/ad set budgets and cost caps, Google budgets, tCPA/tROAS) and records each jump with its size, counts hours where every campaign was off, and snapshots goal values daily for the HUD. Meta learning resets come from each ad set's `learning.resetCount` versus the takeover baseline (edits before an ad set first delivers are free).
4. **End.** `scenario.submit` grades immediately. At the deadline the tick ends the run as `expired` and grades it. Either way the grade is stored in `state.scenario.grade` and frozen; the world keeps running. `scenario.abandon` ends without a grade. `scenario.continueAsSandbox` hides the HUD and lifts every restriction (an active run is abandoned first).

Grades use the **truth view**: all conversions that will eventually report for the window, ignoring reporting delay and stale-data incidents. The HUD shows the **reported view** (what the platform shows right now), which teaches attribution lag.

## Engine API

| Kind | Name | What it does |
|---|---|---|
| command | `scenario.start` | `{scenarioId, seed?, force?}`. Builds the world, starts the clock. Returns `{scenarioId, title, startedAt, deadline, refs, accounts}`. |
| command | `scenario.hint` | Reveals the next hint (each costs points, default 3). |
| command | `scenario.submit` | Ends and grades the run now; returns the `ScenarioGrade`. |
| command | `scenario.abandon` | Ends without a grade. |
| command | `scenario.continueAsSandbox` | Hides the HUD, lifts restrictions; keeps the grade report. |
| query | `scenario.catalog` | `{platform?, difficulty?, skill?, q?}` library summaries. |
| query | `scenario.get` | `{scenarioId}` brief, goals, rules, rubric outline (no hints or debrief). |
| query | `scenario.status` | Current run: status, day number, hours/days left, goal progress (reported view), revealed hints, refs, grade. `null` when no scenario. |
| query | `scenario.grade` | Final grade, or a provisional grade "as if submitted now" while active (useful for agents and tests). |

`state.scenario` is a `ScenarioRun` (see `scenarios/types.ts`): `scenarioId, version, status ("active" | "submitted" | "expired" | "abandoned"), sandbox, seed, startedAt, deadline, endedAt, startSeq, endSeq, refs, hintsRevealed, tracking, grade, baseline`.

## Grading

`overall = outcomeWeight × outcome + (1 − outcomeWeight) × process − hint penalty` (default weight 0.6, pass at 70). Each category is the weighted mean of its checks (0-1 each, with partial credit). Letters: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F below.

Goals use linear partial credit between `partialFrom` and `target` (defaults: 50% worse than target), and can require `minSpend` or `minConversions` before a cost metric counts.

### Grading against doing nothing

Grades have to hold on any seed (`scenario.start {seed}`), not only on the scenario's own world. A 7- or 10-day window with a few dozen conversions carries real noise, and the same strategy does better in some worlds than in others, so an absolute target alone can fail a good run in a harsh world or pass an idle one in a lucky world.

The engine is deterministic, so the grader also computes the **counterfactual baseline**: the same scenario world, same seed and settings, re-simulated from the learner's start to the end of the run with no learner commands (the previous manager's account left alone). `scenarios/baseline.ts` builds it (memoized and advanced forward on demand), reads every goal there over the same window, and stores the values on the run as `run.baseline` when it ends; each graded goal reports its `baseline` next to its `value`. `scenario.grade` computes one for provisional grades too. Then:

- **A run that changed nothing earns no goal credit.** Its results are the baseline exactly, whatever the seed did (the seed sweep asserts idle value = baseline for every goal).
- **A goal with `baseline: { improve, floor }` also counts a clear improvement.** Credit is the better of the absolute target and the relative path: full credit when the value beats the baseline by `improve` (0.2 = 20% better, linear from 0%), as long as it stays inside the absolute sanity `floor` (at most `floor` for `<=` goals, at least `floor` for `>=`). When doing nothing produces no value at all (no campaign, broken tracking: zero conversions, no CPA), any value inside the floor is an improvement, so the floor is the real bar.
- Process checks are deterministic and catch the tempting mistakes. Where a scenario's outcome is dominated by the auction rather than the decision (Advantage+ vs manual, Learning limited), its `outcomeWeight` is lower and says why in a comment.

The sweep (`packages/engine/src/scenarios/sweep/`) proves it: for every scenario and seed, the scripted good playthrough passes, the bad playthrough and an idle run fail, and good beats bad. `npm test` runs 5 seeds per scenario; `npm run test:sweep` runs 30 (seeds 101-130, sharded over 8 processes) and runs as its own CI job. On 2026-12-01 every scenario also graded correctly on seeds 1-5, 11-55 and 101-200 (110 seeds, 1,760 combinations).

## Writing a scenario

A scenario is a `ScenarioDef` object in `packages/engine/src/scenarios/catalog/<id>.ts`, added to `SCENARIOS` in `catalog/index.ts`. Everything except `run` steps and `custom` checks is plain data.

```ts
export const myScenario: ScenarioDef = {
  id: "google-my-scenario",          // stable, kebab-case
  version: 1,                        // bump when setup or rubric changes
  title: "Short, specific title",
  platforms: ["google"],
  difficulty: "beginner",            // beginner | intermediate | advanced
  estMinutes: 20,
  skills: ["Negative keywords"],
  brandTemplateId: "remitrove",       // one of the fictional brands (docs/market.md)
  brief: { summary, role, context, problem, constraints: [...], facts: [{label, value}], startHere: { label, href } },
  setup: {
    seed: 5999,                      // every learner gets the same world
    startAt: "2027-03-08T09:00:00.000Z",
    historyDays: 21,
    chaosLevel: 0,                   // during the learner's run (setup always runs at 0)
    steps: [
      googleAccount({ name: "Remitrove", funds: 20000, conversions: [{ key: "demo", name: "Demo request", category: "SUBMIT_LEAD_FORM", value: 260 }] }),
      { cmd: "google.campaign.create", payload: { customerId: "$google", /* ... */ }, save: { campaign: "id" } },
      approveSetupAds(),
      { advanceDays: 14 },
      { cmd: "google.campaign.setBidding", payload: { campaignId: "$campaign", bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: 60 } } },
    ],
  },
  timeLimitDays: 14,
  goals: [{ id: "cpa", label: "Cost / conv., last 7 days", metric: { metric: "cpa", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: "<=", target: 220, format: "money", minConversions: 3 }],
  rules: rules([{ pattern: "meta.*", reason: "This project is Google Ads only." }]),
  rubric: [
    { id: "cpa", category: "outcome", label: "...", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "...", fail: "..." },
    { id: "negs", category: "process", label: "...", weight: 2, check: { type: "negatives", words: ["jobs", "free"], min: 2 }, pass: "...", fail: "..." },
  ],
  hints: [{ title: "...", body: "...", cost: 3 }],
  debrief: { diagnosis, steps: [...], pitfalls: [...], realWorld, sources: [{ label, url }] },
};
```

### Setup steps

| Step | Meaning |
|---|---|
| `{cmd, payload, save}` | Run an engine command as the `scenario` actor. Strings `"$name"` are replaced by refs, `"${name}"` inside strings too. `save: {refName: "path.in.result"}` stores ids. |
| `{advanceHours}` / `{advanceDays}` | Simulate time (delivery, reviews, learning, market). |
| `{run(w)}` | Escape hatch with a `SetupWorld` (`cmd`, `tryCmd`, `q`, `advanceDays`, `refs`, `state`) for things commands can't express: forcing a review outcome, a site relaunch that drops the Google tag, a brand-level calibration. |

Kit helpers (`scenarios/kit.ts`): `metaAccount` (ad account + Business portfolio + Page + dataset with pixel and CAPI + the brand's images as `img_hero`, `img_lifestyle`, `img_story`, `img_banner`, `img_promo`), `googleAccount` (account + Google tag + conversion actions as `conv_<key>`), `metaAdBody`, `metaInterests` (Meta targeting catalog by name), `approveSetupAds` (the previous manager's ads are approved, independent of reviewer randomness), `forceMetaReview` (teach a genuine violation or a reviewer mistake: the policy module re-checks the copy, so a compliant ad forced to Rejected is appealable as a false positive).

Refs always available: `brand`, plus whatever steps save (`meta`, `metaDataset`, `metaBusiness`, `metaPage`, `google`, ...).

### Metrics

`{metric, scope: {platform, account?, campaigns?, adSets?, conversion?}, window?: {kind: "scenario" | "last", days}}`

Metrics: `spend, avg_daily_spend, impressions, clicks, ctr, cpc, cpm, conversions, cpa, conversion_value, roas, frequency, reach, search_impression_share, search_lost_is_budget, search_lost_is_rank, wasted_spend_share`. `campaigns: ["*new"]` means campaigns the learner created. Meta conversions use each ad set's attribution setting (`conversion: "purchases" | "leads" | "results" | "app_installs"`); Google uses primary conversions by click date. `wasted_spend_share` is the share of Search spend on terms the market model marks as irrelevant (`relevance < 0.3` or a waste reason).

### Checks

| Type | Category | Scores |
|---|---|---|
| `goal` | outcome | A goal, with partial credit |
| `metric` | either | Any metric threshold |
| `learningResets` | process | Meta significant edits the learner caused (≤ `max` full credit, 0 at `zeroAt`) |
| `budgetJumps` | process | Budget changes above `maxPct` on live entities (`direction` up/down/both) |
| `targetJumps` | process | tCPA/tROAS or cost-cap changes above `maxPct` |
| `pausedEverything` | process | Hours with every campaign off |
| `commands` | process | Count of learner commands matching patterns (`where` matches payload fields; `"$ref"` allowed) |
| `learningPhase` | outcome | Meta ad sets in given phases at the end |
| `adsApproved` | outcome | Approved, active ads (optionally penalize rejected ads left on) |
| `adReview` | process | A Meta ad's review state |
| `specialAdCategory` | process | Learner campaigns declare Meta special ad categories |
| `wastedSpend` | outcome | Google irrelevant-term spend share, last 7 days |
| `negatives` | process | Learner-added negative keywords containing given words |
| `qualityScore` | outcome | Average Quality Score of enabled keywords |
| `forbiddenAttempts` | process | Blocked attempts at forbidden actions |
| `custom` | either | `evaluate(ctx) => {score, detail}`; reusable ones live in `catalog/common.ts` |

### Quality bar

- Realism first: platform names, labels, limits and behaviors must match the real product today; cite sources in `debrief.sources` (Meta Business Help Center, Google Ads Help, developer docs) and keep facts current.
- Every scenario needs a scripted **good** and **bad** playthrough in `scenarios/test-playthroughs.ts`. `scenarios.test.ts` checks that setup is deterministic, that the good run passes, the bad run fails, and good beats bad by a clear margin.
- Calibrate targets against the engine, not intuition: run both playthroughs and set goals so the good approach clears them with margin.
- Keep process checks about decisions real practitioners would judge (edits that reset learning, budget shocks, appeals vs. fixes, negatives), not about clicking a specific button.

## The library (v1)

| Id | Platform | Level | Teaches |
|---|---|---|---|
| `meta-first-sales-campaign` | Meta | Beginner | Sales objective, Purchase event, consolidation, Advantage+ audience/placements, leaving learning alone |
| `meta-rejected-ad-appeal` | Meta | Beginner | Reading rejection reasons; edit a genuine personal-attributes violation, Request review on a reviewer mistake |
| `meta-special-ad-category` | Meta | Beginner | Financial products and services + Housing categories, restricted targeting, new campaign required |
| `meta-learning-limited` | Meta | Intermediate | Learning limited (low budget / many ad sets), consolidation under a spend cap |
| `meta-cpa-spike-after-edits` | Meta | Intermediate | Activity history, significant edits, one corrective edit then patience |
| `meta-creative-fatigue` | Meta | Intermediate | Frequency and fatigue in a small local audience, new creatives, 21+ age control for alcohol |
| `meta-scaling-without-reset` | Meta | Intermediate | Scaling in ≤ 20% steps |
| `meta-advantage-plus-vs-manual` | Meta | Advanced | Advantage+ sales campaign, A/B test, acting on results |
| `google-first-search-campaign` | Google | Beginner | Search campaign build: locations with Presence, no Display, themed ad groups, RSAs, negatives |
| `google-wasted-search-terms` | Google | Intermediate | Search terms report, theme negatives |
| `google-conversion-tracking-broken` | Google | Intermediate | Diagnosing a tag outage after a site relaunch; fix measurement, not bidding |
| `google-limited-by-budget-vs-bids` | Google | Intermediate | Lost IS (budget) vs (rank), reallocating a fixed budget |
| `google-quality-score-fixes` | Google | Intermediate | Quality Score components, themed ad groups, keyword-rich RSAs, landing pages |
| `google-tcpa-too-aggressive` | Google | Advanced | Target CPA far below history, Limited by data, rebuilding volume |
| `google-pmax-feed-disapprovals` | Google | Advanced | Merchant Center item issues (GTIN, price mismatch, image), Performance Max |
| `google-bfcm-pacing` | Google | Advanced | BFCM 2026 pacing, 2x daily overdelivery, monthly limit, running out of money |

## Web UI

- `/learn`: library with platform, level, skill and text filters; the current workspace's run; best results per scenario in this browser (`localStorage["paperbid:learn:results"]`). `/learn?scenario=<id>` (notification deep links) opens that scenario.
- `/learn/[scenarioId]`: the brief, mission (goals, time limit), how grading works, forbidden actions, Start / Continue / Try again. Starting creates a new workspace named "Scenario: <title>" unless the current one is empty.
- HUD (`components/learn/scenario-hud.tsx`, mounted by the sim bar): a corner panel on every Meta/Google page while a run is active: day N of M, time bar, goals with live values and progress, hints (with a cost confirmation), Brief, Submit (confirm dialog). Collapses to a pill (remembered per workspace). After the end it shows the score and links to the report.
- `/learn/[scenarioId]/report`: score ring and letter, outcome vs process bars, hint penalty, goals table, every check with its measured detail and feedback, stats, the debrief (diagnosis, steps, pitfalls, real-world notes, sources), and Keep playing in sandbox / Try again.

## Sources (verified 2026-11)

- Meta learning phase and significant edits: https://www.facebook.com/business/help/112167992830700, https://www.facebook.com/business/help/1584211605088015
- Meta Learning limited: https://www.facebook.com/business/help/2140838139559765
- Meta ad review and Request review: https://www.facebook.com/business/help/204798856225114, https://www.facebook.com/business/help/313752069181919
- Meta special ad categories: https://www.facebook.com/business/help/298000447747885
- Meta Advantage+ campaigns: https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns.md
- Meta A/B testing: https://www.facebook.com/business/help/1738164643098669
- Google search terms and negatives: https://support.google.com/google-ads/answer/2472708, https://support.google.com/google-ads/answer/2453972
- Google Quality Score: https://support.google.com/google-ads/answer/6167118
- Google Limited by budget and impression share: https://support.google.com/google-ads/answer/2375420, https://support.google.com/google-ads/answer/2497703
- Google Target CPA and bid strategy statuses: https://support.google.com/google-ads/answer/6268632, https://support.google.com/google-ads/answer/6263057
- Google budgets and pacing: https://support.google.com/google-ads/answer/16913225
- Performance Max and Merchant Center statuses: https://support.google.com/google-ads/answer/10724817, https://support.google.com/merchants/answer/160491
- Google conversion tracking: https://support.google.com/google-ads/answer/1722022
