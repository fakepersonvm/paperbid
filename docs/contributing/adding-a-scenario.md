# Adding a guided scenario

A scenario is a lesson built on the sandbox: a pre-built world with a problem in it, a goal, rules, a time limit, a grading rubric, hints and a debrief. The learner "takes over" an account from a previous manager, works in the normal simulated Ads Manager or Google Ads, fast-forwards time, and gets graded on both **outcomes** (what the account achieved) and **process** (how they got there: learning resets, budget jumps, wasted spend).

Scenarios are data. A scenario is one `ScenarioDef` object (`packages/engine/src/scenarios/types.ts`) and needs no new UI. The scenarios system builds the world, enforces the rules, tracks the run and grades it, and the `/learn` pages render the brief, the HUD and the grade report.

> The scenarios system is documented in full in [docs/scenarios.md](../scenarios.md), which also says where definitions are registered. If that doc and this guide disagree, that doc and `scenarios/types.ts` win.

## What makes a good scenario

- **One skill, under realistic pressure.** "Exit the learning phase without resetting it", "cut wasted search spend before Black Friday", "get a mortgage campaign approved under the Financial products and services category".
- **Based on how the platform really behaves.** The thing being taught has to be true on the live platform today. Put the official sources in the debrief.
- **Has a wrong answer that's tempting.** Doubling the budget, pausing everything, editing the ad set every day, broad match with no negatives. The process checks should catch it and the debrief should explain why it hurts.
- **Measurable.** Every goal is a metric the engine can compute (CPA, ROAS, spend, impression share, wasted spend share...) with minimum spend or conversions so luck can't pass it.
- **Fair.** The same seed gives every learner the same world. Make sure a good strategy actually passes on that seed and on any other seed, and a bad one doesn't (the seed sweep checks this).

Propose an idea first with the **Scenario proposal** issue form if you want feedback before building.

## Anatomy of a `ScenarioDef`

| Field | What it holds |
|---|---|
| `id`, `version` | Stable kebab-case id. Bump `version` whenever setup or rubric changes (stored on runs) |
| `title`, `platforms`, `difficulty`, `estMinutes`, `skills` | Library card. Difficulty is `beginner`, `intermediate` or `advanced` |
| `brandTemplateId` | One of the fictional brands (`northloop`, `brazoswick-plumbing`, `remitrove`...) |
| `brief` | `summary`, the learner's `role`, business `context`, the `problem` in the client's words, `constraints`, `facts` (break-even CPA, AOV), and a `startHere` deep link |
| `setup` | `seed`, `startAt` (the learner's day 1, on the hour), `historyDays` simulated before that, optional `chaosLevel` for the run, optional `quietMarket` (no random competitor events, for briefs that say the market didn't change), and `steps` |
| `timeLimitDays` | How long the learner has, in sim days |
| `goals` | Headline goals: a `metric` (`{metric, scope, window}`), `op` (`>=` / `<=`), `target`, `format`, optional `partialFrom`, `minSpend`, `minConversions`, and `baseline: { improve, floor }` to also credit beating the do-nothing world (see "Grading on any seed") |
| `rules` | `allow` (command patterns allowed while active) and `forbid` (patterns rejected with a reason). Patterns are exact types, `prefix.*` or `*` |
| `rubric` | Weighted checks, each `outcome` or `process`, with `pass` / `fail` / `partial` feedback |
| `hints` | Progressive hints; revealing one costs points (`cost`, default 3) |
| `debrief` | `diagnosis`, the right `steps`, common `pitfalls`, how it plays out in the `realWorld`, and `sources` |
| `outcomeWeight`, `passScore` | Overall = outcome × w + process × (1 - w), default w = 0.6; pass at 70 by default |

### Setup steps

Setup builds the world the same way a learner or the API would, with real engine commands run as the `scenario` actor (they show up in the activity history as the previous manager's changes):

```ts
steps: [
  googleAccount({ name: "Brazoswick Plumbing", funds: 3000, conversions: [{ key: "call", name: "Calls from ads", category: "PHONE_CALL_LEAD" }] }),
  { cmd: "google.campaign.create", payload: { customerId: "$google", type: "SEARCH", name: "Search - Plumbing - Broad", budget: { amount: 40 } }, save: { campaign: "id" } },
  { advanceDays: 14 },          // two weeks of delivery happen before the learner arrives
]
```

- `{ cmd, payload, save }` runs a command. `"$name"` (the whole string) or `"${name}"` inside a string is replaced with a saved ref; `save` maps ref names to paths in the command's result.
- `{ advanceHours }` / `{ advanceDays }` let delivery run.
- `{ run(w) }` is the escape hatch for things commands can't express (forcing a review outcome, seeding creative fatigue). Use it sparingly.
- `scenarios/kit.ts` has reusable steps such as `metaAccount(...)` (ad account, Business portfolio, Page, Instagram, a pixel + Conversions API dataset and the brand's images) and `googleAccount(...)` (account, Google tag, conversion actions). Prefer the kit over hand-written setup.

Setup always runs with chaos off and must succeed: a failing setup command throws with the platform's error message, so you'll see it in tests.

### Rubric checks

Outcome checks: `goal`, `metric`, `adsApproved`, `learningPhase`, `wastedSpend`, `qualityScore`, `specialAdCategory`, `adReview`.
Process checks: `learningResets`, `budgetJumps`, `targetJumps`, `pausedEverything`, `commands` (count matching commands, optionally with payload fields), `negatives`, `forbiddenAttempts`.
`custom` takes an `evaluate(ctx)` function for anything else; it receives the state, the run, a `metric()` helper and the learner's command log.

Grading uses the **truth** view (all conversions, ignoring reporting delay), so learners aren't punished for attribution lag, while the HUD shows what the platform would report.

### Grading on any seed

Learners and agents can start any scenario on any seed, so a grade can't depend on the scenario's own world being kind. The grader re-simulates your world from the learner's start with no learner commands (the **do-nothing baseline**, [docs/scenarios.md](../scenarios.md#grading-against-doing-nothing)) and compares:

- A run that changed nothing gets no goal credit (it *is* the baseline).
- Give noisy goals `baseline: { improve: 0.2, floor: ... }`: beating the do-nothing world by 20% counts as met, as long as the value stays inside the floor. Pick the floor as the worst value you'd still call a working account (often `partialFrom`). For build-from-scratch scenarios the baseline is zero, so the floor is the bar.
- Prefer windows long enough to hold a few dozen conversions; a 3-day window of single-digit counts is mostly noise.
- If the outcome is mostly the auction rather than the decision, lower `outcomeWeight` and say why in a comment. Don't tune a rubric to one seed.

## Steps

1. **Write the brief and the debrief first.** If you can't explain the diagnosis and the right steps with official sources, the scenario isn't ready.
2. **Create the definition** in `packages/engine/src/scenarios/` and register it as described in [docs/scenarios.md](../scenarios.md).
3. **Build the setup** with kit steps and commands. Keep `historyDays` as short as the lesson allows (setup time adds up in tests and in the browser).
4. **Set goals with guards.** Always add `minSpend` or `minConversions` to cost metrics.
5. **Add process checks** for the tempting wrong moves.
6. **Write hints** from gentle ("Look at the Delivery column") to explicit ("Combine the three ad sets").
7. **Test it** with `node:test` next to the definition. At minimum:
   - setup builds without errors and is deterministic (build twice, compare);
   - a scripted "good" playthrough (commands + `advance`) passes;
   - a scripted "bad" playthrough (for example doubling budgets daily) fails or scores clearly lower;
   - forbidden commands are rejected while the run is active;
   - add the good and bad scripts to `scenarios/test-playthroughs.ts`, so the seed sweep covers the new scenario: the good run must pass, and the bad and idle runs fail, on every sweep seed. A good script should act like a careful buyer who reads the account (for example re-submitting an ad a reviewer wrongly rejected), not a fixed recipe.

   ```sh
   node --test "packages/engine/src/scenarios/**/*.test.ts"   # includes the 5-seed sweep
   npm run test:sweep                                          # 30 seeds per scenario (also a CI job)
   npm test
   npm run typecheck
   ```

8. **Play it** in the browser (`npm run dev`, then Learn) at least once, start to finish, with coaching on and off.
9. **Open a PR** with the brief, what it teaches, the sources, and the scores your good and bad playthroughs got.

## Changing an existing scenario

Bump `version` when you change setup, goals or rubric, so old runs are not compared with new ones. Fixing a typo in the brief doesn't need a bump.
