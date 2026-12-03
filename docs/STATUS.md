# Paperbid status

Snapshot after the 2026-12-01 "fix everything still open" pass. This file is honest on purpose: it lists what
was actually checked, what is known to be missing or approximate, and what to do next. Update it when any of
that changes.

## Verification run (2026-12-01, final-verify pass)

Every gate was run on 2026-12-01 after the last code change of the pass, on the tree as it stood then.

| Check | Command | Result |
|---|---|---|
| Typecheck (engine, store, MCP, CLI, web, e2e) | `npm run typecheck` | Clean |
| Unit tests | `npm test` | 847 passing, 0 failing, 0 todo (engine 646, web 118, store 37, MCP 21, CLI 17, repo scripts 8) |
| Lint (web and `packages/`, engine included) | `npm run lint` | Clean, 0 warnings |
| Production build (hosted) | `npm run build` (inside `npm run test:e2e`) | Clean; 156 routes (27 API route handlers), every page dynamic (see CSP below) |
| Production build (local-mode UI) | `npm run build:local` (inside `npm run test:e2e`) | Clean |
| End-to-end, headless | `npm run test:e2e` (both builds, then Playwright) | 50 tests: 46 passing, 0 failing, 4 skipped (README screenshot capture, opt-in), retries 0 (4.8 min of Playwright, 5.5 min total) |
| Scenario seed sweep | `npm run test:sweep` | 480 passing, 0 failing (16 scenarios x 30 seeds, 2.1 min) |

README screenshots were not regenerated in this pass (the opt-in `E2E_README=1` run was last done 2026-11-30).

E2E is deterministic: `tests/e2e/browser/fixtures.ts` pins the workspace seed (per test title) and the
start date, so review outcomes and delivery are the same on every run, and the config runs with
`retries: 0`.

### CSP decision and measured cost

Pages get a strict CSP from `apps/web/src/proxy.ts`: a fresh 128-bit nonce per request with `'strict-dynamic'`, no
script `'unsafe-inline'`, and eval only under `next dev`. Next adds the nonce only during a request-time render, so the
root layout reads `headers()` inside `<Suspense>` and every page is dynamic. TTFB p50 with `next start`, 10 curl runs
per route after a warm-up:

| Route | Before (static, old CSP) | After (team measurement) | Re-check 2026-12-01 (this pass) |
|---|---|---|---|
| `/` | 2.7 ms | 4.4 ms | 2.8 ms |
| `/home` | 1.8 ms | 3.2 ms | 2.2 ms |
| `/meta` | 2.6 ms | 2.8 ms | 1.8 ms |
| `/google/aw/overview` | 1.7 ms | 3.0 ms | 1.9 ms |

The full document went from about 2 ms (static file) to 10-13 ms. That is far under the 300 ms budget, so dynamic
rendering stays. The trade-off on Vercel: each page view is a function invocation instead of a CDN hit. `style-src`
keeps `'self' 'unsafe-inline'` because React style attributes and the Ads Manager theme's inline `<style>` can't carry
a nonce (and browsers ignore `'unsafe-inline'` once a nonce is listed). Zod's one-time `Function("")` eval probe is
avoided at the root by loading zod in jitless mode in browser bundles (`lib/security/zod-browser.ts`). API routes,
`/.well-known` and public files get a fixed `default-src 'none'` CSP from `next.config.ts`; `/api/oauth/*` sets its
own. `tests/e2e/browser/csp.spec.ts` loads every static route with zero violations.

## Fixed in the 2026-12-01 pass (all with tests)

- **Scenario grading on any seed:** each run is also graded against the do-nothing world (same scenario, seed and
  settings, no learner commands; `scenarios/baseline.ts`). An idle run equals that world exactly and earns no goal
  credit; noisy goals can credit a clear improvement over it inside absolute floors. `npm test` sweeps 5 seeds,
  `npm run test:sweep` 30; 110 seeds (1-5, 11-55, 101-200) graded all 1,760 combinations correctly.
- **Event Match Quality:** no invented bands. The sim shows the 0-10 score and Meta's 6.0+ recommendation only
  (`EMQ_SCORE`, `emqMeetsRecommendation`), after checking Help Center 765081237991954 and 1541268312717919.
- **Meta minimum budgets:** a `minimum_budgets`-shaped table per currency and tier, labelled sim values, read by
  validation; query `meta.adAccount.minimumBudgets` and compat `GET /act_<id>/minimum_budgets`.
- **Legacy UTC workspaces:** schema 1 to 2 migration sets an explicit `Etc/UTC` zone on accounts saved before
  per-account zones (outside `apply()` / `advance()`, so the engine stays deterministic). Account settings, billing,
  Business settings, Google account, date range, ad schedule and wizard schedule pages now show the zone as
  "(GMT+00:00) UTC" / "(GMT-06:00) America/Chicago" (`accountZoneLabel`), not the raw `Etc/UTC` id. Test:
  "account time zone labels: migrated legacy Etc/UTC accounts read as UTC, offsets follow DST at the sim clock".
- **LAN header spoofing:** the web app stamps each request with its real socket address; forwarding headers can
  only refuse a request unless `PAPERBID_TRUST_PROXY` is set; without a token, non-loopback binds, Host names and
  clients are refused (`403 unsafe_bind` for the bind).
- **Strict CSP** (see above).
- **Google billing in Pacific time:** Google says "all items on your billing pages only show in Pacific Standard
  Time (PST)" whatever the account zone (Help Center 17006726, read 2026-12-01). Monthly cost documents now close at
  Pacific midnight, promotion expiry dates are Pacific dates, and Billing > Summary, Transactions and Documents show
  Pacific dates and times (`google/spec/account.ts` `BILLING_TIME_ZONE`). Reports, budgets and schedules keep the
  account zone. Tests: "billing pages use Pacific time whatever the account time zone: monthly cost documents close
  at Pacific midnight" (`billing.test.ts`), "Google billing pages use Pacific time whatever the account zone"
  (`display-zone.test.ts`), promotion dates in "billing: monthly invoicing not eligible...".
- **Leads "Download new leads"** no longer lives in one browser's localStorage. The form keeps `lastDownloadAt`
  in the workspace (new command `meta.leadForm.recordDownload`), so export / import, the CLI, other browsers and
  local mode all see it, as Meta keeps it on its servers. Test: "instant forms: the last leads download lives on
  the form in the workspace, not in one browser"; e2e "Meta: download leads from the forms library".

## Earlier passes

Fixed in the 2026-11-30 final-verify pass (all with tests):

- **Scenario grading now holds on custom seeds.** `seed-sweep.test.ts` runs every scenario on seeds 11, 22, 33,
  44 and 55 (80 combinations: good run passes, bad and idle runs fail, good beats bad) with an empty `KNOWN`
  list: 80 passing, 0 todo. Root causes fixed:
  - First Sales campaign: the objective check is `required`, so a Traffic campaign can't pass on a lucky
    world (seed 33 bad run went from 75 to capped under 70). Tests: "first Sales campaign: the objective check
    is required...", "required checks: a run that misses the lesson's core decision can't pass on a lucky world".
  - Engine: overlapping ad sets in one account (same locations, weighted by `pairOverlap`) now share one
    diminishing-returns curve, so splitting a budget five ways no longer buys five cheap "first $50s"
    (Meta's "About auction overlap"). Test: `overlap-scale.test.ts`.
  - Engine: a creative's hidden resonance is keyed on what people see (format, media, first primary text and
    headline), not the ad object id, so duplicating a winning ad keeps its performance. Test: "creative
    resonance follows the creative's content".
  - Stuck in Learning limited: the world runs at $500/day (five $100/day ad sets) so one consolidated ad set
    can really reach ~50 purchases a week, as the brief's math says; the good playthrough moves the 3 best
    ads by cost per purchase into it (the debrief's step). Brief, rubric and hints updated; version 2.
  - CPA spike after edits: `setup.quietMarket` (new) keeps random competitor events out, because the debrief
    says "Nothing was wrong with the market"; the target is $90 over the last 5 days (the ad set stays at
    $600/day with its best ad paused). Version 2.
  - Advantage+ vs manual: "Moved the budget to the winner" now follows the learner's A/B test winner (or the
    lower cost per purchase when the test has no winner) instead of always rewarding Advantage+; outcome goals
    use the last 10 days (about 50 purchases instead of 30, so one unlucky week doesn't decide the grade).
    Version 3. Test: "Advantage+ vs manual: 'Moved the budget to the winner' follows the A/B test, even when
    the manual setup wins".
- **Scale the budget no-edit baseline** (`meta-scaling.test.ts`, one seed was at $77-80). The scaling world
  uses `quietMarket` too, so stacked competitor events can't make the untouched campaign look broken; across
  60 seeds the 14-day no-edit cost per purchase now spans $31-62 (was up to $80). Test: "Scale the budget:
  with no edits, cost per purchase stays near the brief's $40-45 across seeds"; "quiet market: scenarios
  whose brief says the market didn't change have no competitor events on any seed".
- **"Allow limited spending to excluded placements"** is modeled: `placements.limitedSpend` on ad sets
  (Sales, Leads, Traffic, Engagement, App promotion), up to 5% of delivery in total, only on excluded
  placements that beat the ad set's blended results per dollar, visible in the placement breakdown. Ads
  Manager turns it on by default when you exclude a manual placement, with "Manage excluded placements" per
  placement; the API needs it explicitly, and the Graph compat layer reads and writes `placement_soft_opt_out`.
  Sources: Help Center 754604704121371 and 1462437878221374, Marketing API blog 2025-10-08. Tests:
  `limited-spend.test.ts` (3), e2e "Meta: excluding a manual placement turns on limited spending, managed per
  placement".
- **Docs:** `docs/platforms/meta.md` no longer lists the fixed discrepancies as open, says Awareness, Traffic
  and Engagement keep manual placements (Help Center 1546753450586085), documents limited spending and the
  Marketing API's $100 campaign `spend_cap` minimum.

Fixed during the earlier final pass:

- **Smart Bidding recovery after a too-low target CPA** (`smart-bidding.test.ts`, seed 71 failed at $84/day
  against $90). Root cause: a material target change reset the target CPA controller, but its 14-day
  window still counted the days bought under the old target, so the starved days (some spend, almost no
  conversions) read as a missed target and pulled bids down again. The controller now starts a new
  calibration window on the day the target changes (`CampaignRt.tkSince`). Across 30 seeds on a $120/day budget,
  the slowest recovery went from $84/day to $103/day (seed 71 now $113). Test: "a material target
  change starts a new calibration that ignores results bought under the old target".
- **OAuth consent page refused its own Allow click** (found by the new browser e2e test). The page sent
  `Referrer-Policy: no-referrer`, so the browser serialized the form POST's Origin as `null` (Fetch,
  "serializing a request origin") and the Origin check returned 403 `forbidden_origin`. The page now uses
  `same-origin` (still no Referer to the tool's site). Tests: `oauth.test.ts` "the consent page keeps the
  Origin header on its own form POST", e2e "OAuth authorization code flow in a browser".
- **`/learn` scrolled sideways by 69px at 375px**: a long goal label in a `truncate` span without
  `min-w-0` widened the card grid's implicit column. The grid now has an explicit one-column track and the
  label can shrink (full text in its tooltip). Covered by the e2e phone-width test.
- **Video budget suggestions said "weekly clicks"** for Target CPM campaigns. They now estimate weekly
  impressions (CPM bidding) or views (CPV / conversion bidding) from the brand's YouTube baselines. Test:
  `lib.test.ts` "Video budget options estimate impressions for Target CPM and views otherwise, never clicks".
- New e2e coverage: the leads download dialog, the review coaching tip, the OAuth code flow in a browser,
  catalog items and a scheduled data feed, and Advantage+ catalog ads (see below).

## Fixed in the 2026-11-30 gap pass, by area

All with tests; see each team's notes in the code headers and spec files for sources.

- **Meta delivery realism:** doubling or tripling a budget raises cost per result (diminishing returns,
  `scale.test.ts`); creative fatigue builds on broad audiences from days running, not only small ones; the
  "Scale the budget" scenario holds cost per purchase near the brief's $40-45 with no edits, across seeds
  (`meta-scaling.test.ts`).
- **Meta rules now modeled:** Sales, Leads and App promotion ad sets can't choose placements manually
  (exclusions only; Awareness, Traffic and Engagement keep manual placements, Help Center 1546753450586085); lookalikes use the ad set's locations and take up to
  3 days to populate; Learning limited has a "High auction overlap" reason; special ad category ad sets
  reject custom audience exclusions; the account spending limit has no $100 floor (none is documented) and
  allows 10 changes a day; Test events expire after 24 hours.
- **Google:** a mid-month budget increase keeps delivering through Cyber Monday (monthly charging limit =
  spent so far + new budget x remaining days); seasonality adjustments apply at real UTC instants; the
  Demand Gen 20x target CPA low-budget diagnosis; AI Max defaults differ by surface (on in the UI, off through
  the API, MCP and CLI); the December 2026 Demand Gen `target_content_network=false` error; clicks,
  impressions and cost visible within the hour (Help Center 2544985); valid ad customizer braces pass policy;
  Display stays creatable with a "Coming later" Demand Gen notice (Google gives no date).
- **State size:** packed format `@3` (keyset interning, delta-encoded contexts, entity tables with
  dictionary-coded strings, fictional-brand sections stored as template references). A busy 90-day
  workspace with 10 Meta and 10 Google campaigns packs to about 2.9 MB (was 4.4 MB) and round-trips exactly
  (`pack.test.ts`). `@1` and `@2` still load.
- **Brand economics:** Bayou City Plumbing and Tidy Nest Keyword Planner CPCs now sit within 1.75x of their
  vertical benchmark; the calibration test enforces 1.75x.
- **Fictional names:** PacePal and the competitor names that matched real businesses were renamed (PacePal
  is now Tempowyn); brand domains no longer belong to real businesses (`domains.test.ts`).
- **OAuth and security:** the consent page loads on a top-level navigation from another site (forms, fetch,
  iframes and images from other sites stay refused); RFC 8414 issuer is the bare origin; RFC 7591 dynamic
  client registration; authorization codes work once; every page gets a strict CSP from `src/proxy.ts`
  (a per-request nonce with `'strict-dynamic'`, no script `'unsafe-inline'`, no eval outside `next dev`).
  Nonces need a request-time render, so the root layout wraps the document in `<Suspense>` and reads
  `headers()`, and every page is now dynamic. Measured with `next start`, 10 curl runs per route: TTFB p50
  stayed about 2-4 ms on `/`, `/home`, `/meta` and `/google/aw/overview` (before: 2-3 ms), and the full
  document went from about 2 ms (static file) to 10-13 ms. That is far under the 300 ms budget; on Vercel
  the cost is a function invocation per page view in place of a CDN hit. `style-src` keeps `'unsafe-inline'`
  because React style attributes and the Ads Manager theme's inline `<style>` can't carry a nonce. Browser
  bundles get zod in jitless mode (`lib/security/zod-browser.ts`) so zod's `Function("")` eval probe doesn't
  raise a violation. API, `/.well-known` and public files get a fixed `default-src 'none'` CSP, and
  `/api/oauth/*` sets its own. `tests/e2e/browser/csp.spec.ts` loads every static route with zero CSP violations.
- **Compat APIs:** Graph engagement custom audiences (Page, Instagram, video, lead form); GAQL segments below
  the stored level and several segments per query (estimated cross cells, exact single-segment totals);
  `campaignBudgets:mutate` with `explicitly_shared=false` creates a standalone budget.
- **Local server:** REST routes take the store lock asynchronously (no event-loop blocking).
- **Web:** Google financial services verification card on the billing verification page; Settings shows the
  compat base URLs, export links and OAuth discovery; the Settings > Appearance override reaches the Meta and Google UIs (Google Ads also keeps its own Appearance setting);
  `paperbid scenario` CLI shortcuts; CI actions pinned to commit SHAs; the engine and every package are linted.

## What works

**Engine** (`packages/engine`): one JSON `SimState`, four pure functions (`createWorkspace`, `apply`,
`advance`, `query`), deterministic from a seed. The catalog exposes 396 commands and queries:

| Namespace | Commands | Queries |
|---|---|---|
| `meta.*` | 107 | 52 |
| `google.*` | 137 | 58 |
| workspace / account / settings / notifications | 6 | 2 |
| brand / market | 4 | 10 |
| policy / chaos | 4 | 7 |
| scenario | 5 | 4 |

- **Meta Ads (simulated):** campaigns / ad sets / ads with ODAX objectives, Advantage+ campaigns and
  audience, placements (with the 2026 placement-controls rules), special ad categories, CBO/ABO budgets,
  bid strategies, attribution settings, learning phase and significant-edit resets, diminishing returns on
  budget increases, creative fatigue, Events Manager (pixel + CAPI datasets, Test events), catalogs, product
  sets and data feeds, Advantage+ catalog ads, instant forms and Leads Center, audiences and lookalikes, A/B
  tests, automated rules, billing and spending limits, Business settings, Account Quality, Ad Library,
  reporting with breakdowns and saved reports.
- **Google Ads (simulated):** Search, Performance Max, Shopping, Demand Gen, Display, Video, App and Local
  Services campaigns; keywords and match types, negatives, Quality Score / Ad Rank, RSAs and assets, AI Max
  for Search, Smart Bidding with learning periods and target calibration, shared budgets and portfolio
  strategies, seasonality adjustments and data exclusions, audiences, conversions and goals, search terms,
  auction insights, recommendations and optimization score, experiments, Keyword Planner, change history,
  policy manager, billing with advertiser and financial services verification, and a simulated Merchant
  Center.
- **Market:** 10 fictional brands with economics, funnels, conversion lag, seasonality, keyword universes,
  audiences, catalogs and competitors; retail-calendar conditions (the sim starts on Cyber Monday 2026).
  Bring-your-own brand through DataForSEO (keys stay in the browser).
- **Time zones:** each ad account reads days and hours in its own IANA zone (budgets, pacing, schedules,
  stats dates and Meta billing days at local midnight, DST included). Google billing pages use Pacific time
  whatever the account zone, as Google's do (Help Center 17006726). Accounts saved before per-account zones load
  as explicit `Etc/UTC` accounts ("(GMT+00:00) UTC"; schema 2 migration), matching how their days were computed.
- **Policy and chaos:** ad review with real policy names, delays, false positives (with an optional coaching
  tip), appeals and account enforcement; chaos levels from Off to Chaos with transient API errors, delayed
  reporting, review backlogs, billing holds and UI glitches.
- **Scenarios:** 16 guided scenarios (8 Meta, 8 Google, beginner to advanced) with grading and a report
  page (`/learn`). Every learner gets the scenario's own seed, so everyone plays the same world.
- **Web app:** 156 routes in the production build, 27 of them API route handlers. Every static route
  is crawled headlessly in e2e with no errors; landing, onboarding, home, settings, `/learn`, Ads Manager
  and Google Ads overview have no horizontal scroll at 375px, 768px and 1024px.
- **Local server hardening:** without `PAPERBID_API_TOKEN` the local server refuses non-loopback Host names, peers
  and bind addresses (the web app stamps each request with its real socket via `node:diagnostics_channel`);
  `X-Forwarded-For` / `X-Real-IP` / `Forwarded` never admit a request unless `PAPERBID_TRUST_PROXY` is set;
  `npm start` / `npm run local` bind 127.0.0.1.
- **Local mode:** `~/.paperbid` shared by the web app (ServerClient), REST `/api/v1` with OpenAPI 3.1, the
  `paperbid` CLI, and the MCP server (stdio and Streamable HTTP at `/api/mcp`), all generated from the
  engine catalog. Compat endpoints in Marketing API style (`/act_<id>/...`, insights, batch, Conversions
  API) and Google Ads API style (`searchStream` / `search` with GAQL over 17 resources, mutates), daily
  exports, and a local OAuth 2.0 server (discovery, dynamic registration, PKCE, one-time codes).
- **Hosted mode:** engine in the browser, IndexedDB persistence with a localStorage journal for the last
  change, export / import, storage use per workspace in Settings; stateful API routes answer
  `404 {code:"local_only"}`.
- **Repo hygiene:** CI workflow (typecheck, tests, lint, both builds, headless e2e) with SHA-pinned actions,
  a monthly "Verify platform specs" workflow with a staleness script, issue templates and labels,
  CONTRIBUTING, a Code of Conduct with a private reporting route, and guides for adding brands, scenarios and
  spec updates.

## What e2e covers

Everything below runs headless in `npm run test:e2e` (`tests/e2e`):

- Landing and onboarding; workspace export / import; a CLI export imported into the browser build.
- Google: one creation flow per campaign type: Search (fast-forwarded, keyword and search term stats),
  Performance Max, Demand Gen, Display, Video, Shopping, App and Local Services. Merchant Center: account,
  account issues fixed, products imported from the website, link approved in Google Ads.
- Meta: Sales (manual, fast-forwarded and read in Ads Manager), Advantage+ sales, Leads with a published
  instant form, App promotion with a registered app; a reusable ad creative in the Media library.
- Meta leads download: a week of delivery, then the forms library "Download leads" dialog (date range CSV
  with the lead columns, then "Download new leads" counting from the last download).
- Meta review coaching: in the rejected-ads scenario, the "About this rejection" tip shows only on the ad
  the reviewer got wrong and goes away once a review is requested.
- Meta catalogs: items from the business's product list, a scheduled data feed that uploads items, a
  product set, then a Sales campaign with Advantage+ catalog ads published.
- Events Manager: dataset setup and Test events with a browser event and a Conversions API server event
  (plus a Graph-style error for a bad payload). Automated rules. A Meta A/B test and a Google custom
  experiment in scenario worlds. Billing on both platforms, Google advertiser and financial services
  verification.
- Every static route, then a dynamic route list built from real ids created during the test (datasets,
  catalogs, lead forms, experiments, saved reports, Google campaign and ad group scopes, every scenario),
  crawled with chaos at "Realistic" after a simulated week. A chaos "Chaos" run checks injected API errors
  render as readable messages. The error watcher also flags CSP violations.
- No horizontal scroll at 375px, 768px and 1024px on key pages.
- Local mode: REST, OpenAPI, CLI, MCP (stdio and HTTP), compat endpoints including Graph batch, the
  Conversions API, GAQL `geographic_view`, OAuth discovery at `/.well-known/*`, and the local-mode UI
  sharing a workspace with the CLI.
- OAuth authorization code flow in a real browser: a tool on another origin registers (RFC 7591) and links
  to the consent page, a cross-site form POST is refused (403), Allow redirects with the state and a code,
  the code is exchanged with PKCE, the access token works on the REST API, and a second exchange of the
  same code fails with `invalid_grant`.

README screenshots in `docs/images/` are produced by `tests/e2e/browser/readme.spec.ts`
(`E2E_README=1`).

Scenario grading holds on any seed (fixed 2026-12-01): each run is also graded against the do-nothing
counterfactual (the same world re-simulated from the learner's start with no learner commands), so an idle run earns
no goal credit and noisy goals credit a clear improvement over that world within absolute floors. `npm test` sweeps 5
seeds per scenario; `npm run test:sweep` (its own CI job) sweeps 30. Every scenario graded correctly on 110 seeds
(1-5, 11-55, 101-200). See docs/scenarios.md, "Grading against doing nothing".

## Known gaps and approximations

Nothing below can be closed from code without inventing numbers the platforms don't publish, licensing data, or
changing what the project is. Each item says why.

- **Platform research freshness.** The Meta Business Help Center blocks automated fetching. Citations were
  confirmed through Meta's own Help Center search on 2026-11-30 and 2026-12-01. Values Meta doesn't publish are no
  longer claimed: Event Match Quality shows the 0-10 score and Meta's 6.0+ recommendation only (no named bands), and
  Meta minimum budgets come from a `minimum_budgets`-style table per currency whose amounts are labelled sim values
  (`meta/spec/bidding.ts`, `meta.adAccount.minimumBudgets`, compat `GET /act_<id>/minimum_budgets`).
- **Sim models, not published numbers.** Quality Score and Ad Strength weights, Meta's account-restriction
  thresholds, audience sizes, auction dynamics, Smart Bidding's target controller and conversion-lag curves
  are teaching models. 36 of 165 Google API error codes are sim-coined (`enumVerified: false` in
  `google/spec/errors.ts`) because the API reference has no matching value.
- **Brand economics.** Remitrove (B2B AP automation) Keyword Planner CPCs run about 1.8-2.2x the vertical
  benchmark with `bidCalibration: 0.46`, a documented niche exception (`market/brands/remitrove.ts`).
- **Targeting data.** Meta detailed targeting is a curated subset; geo / language constants are US-centric
  (no licensed global taxonomy to ship).
- **Not simulated (by design):** Google Smart, Hotel, Things to do and call-only ads (they return Google's
  retirement errors). Local Services is simulated as the 2026 pay-per-lead campaign.
- **Compat APIs** are labelled "in progress" in the README: GAQL serves 17 resources, with cross-segment
  cells estimated from single-segment shares; the local OAuth server is single-user by design (one local
  user, not an identity provider).
- **Single-user, local-first.** No accounts, no sync between devices other than export / import; hosted
  mode has no API.
- **Meta minimum budget amounts and EMQ bands.** Meta returns minimum budgets only per ad account through the API
  and publishes no table, so the sim's amounts stay labelled sim values; Meta names no EMQ bands. Sim ad accounts
  are USD-only (`AdAccount.currency` is the literal `"USD"`), so the non-USD minimum budget rows appear only in the
  query and compat endpoint, not in validation.
- **Seed robustness is empirical.** 110 seeds x 16 scenarios grade correctly; a seed outside that set could still
  misgrade. The plan is in Next steps.

## Needs the owner

These can't be done from code:

1. Deploy to Vercel (`apps/web` root, no env vars) and add a Firewall rate-limit rule for
   `/api/market/dataforseo`. The route is bring-your-own-key: it forwards the visitor's own DataForSEO
   Authorization header (browsers normally call DataForSEO directly and only fall back to it) and the server
   holds no DataForSEO keys, so the rule guards function invocations and bandwidth, not anyone's DataForSEO
   balance.
2. Publish the npm CLI (`npm run build:npm`).
3. Turn on GitHub private vulnerability reporting once the repo is public (GitHub returns 404 for that
   setting on private repos; SECURITY.md and the Code of Conduct carry a fallback until then).

## Next steps

1. Owner items above (deploy and Firewall rule, npm publish, private vulnerability reporting), then the
   owner's local security review before the repo goes public.
2. Re-run the monthly "Verify platform specs" workflow and update spec files whose verified dates go stale; if Meta
   ever publishes Event Match Quality bands or fixed minimum budgets, add them with the citation.
3. If a learner reports a misgrade on a custom seed, add that seed to the sweep and fix the scenario at the root.
