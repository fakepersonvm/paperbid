# Google Ads delivery & reporting (simulated)

Owner: **google-delivery**. Code: `packages/engine/src/google/delivery/**` (hourly simulation, `googleTick`) and
`packages/engine/src/google/reporting/**` (queries, `googleQueries`). Contract: `docs/platforms/google.md` §2, §4.2, §5.
Research verified **2026-11**; sources are cited in the file headers and `delivery/constants.ts`.

## Hourly pipeline (`delivery/index.ts`)

1. **Reviews** (`reviews.ts`): apply `policy.pendingOutcome` at `reviewCompletesAt` for ads, assets and keywords
   (fallback timing from `REVIEW_TIMING` × `reviewDelayMultiplier` when commands didn't pre-decide one), record the
   outcome in the shared policy ledger (`recordReviewOutcome`), notify + alert on disapprovals, resolve
   `policy.appeal` and `takeResolvedAppeals("google")`; approve PMax search themes; compute RSA Ad Strength when it was
   `PENDING`. Merchant Center processing/review, 30-day expiry, account review requests (`merchant.ts`).
2. **Midnight**: compact yesterday's batch rows, prune old detail grains (`stats.ts`), account jobs (`account.ts`:
   monthly cost documents, promotions, advertiser verification request after 14 spend days with a 30-day deadline,
   conversion tracking status, audience list sizes, Customer Match eligibility, budget-limited alerts),
   recommendations + optimization score (`recommendations.ts`), experiments (`experiments.ts`).
3. **Serving** per customer (`serve.ts`) using the cached daily **plan** (`plan.ts`).
4. **23:00**: end-of-day reports and statuses (`daily.ts`).

## Model

- **Demand** (`plan.ts`): queries come from the brand keyword universe and `queryVariantsFor` per keyword/match type;
  volumes from `dailySearchVolume` (Keyword Planner monthly volume × keyword seasonality × day factors incl. Q4/BFCM,
  competitor events and the market random walk), × location coverage (presence or interest adds ~6% low-intent
  traffic, 12% for local businesses; local businesses targeting a state, the country or all countries also get
  out-of-area searches that convert at ~5% of the local rate, `context.ts` OUTSIDE_TRAFFIC), language, device mix (63% mobile for search; local 74%; B2B 56% desktop), × `hourlyDemandShare`.
- **Matching**: exact = keyword + close variants; phrase = adds longer queries with the meaning; broad = related
  queries, competitor names and waste themes; `broadMatchForAllKeywords`; **AI Max** search term matching (broad
  extension of exact/phrase keywords, label "AI Max", source "Broad match (AI Max)") and keywordless matches (source
  "Keywordless (AI Max)"), AI Max brand exclusions; **DSA** ad groups; **PMax** via search themes plus relevant/brand
  queries (brand exclusions supported). Negatives (ad group, campaign, lists, account) match exact tokens only — no
  close variants (`matching.ts`). One ad per advertiser per query: identical keyword first (exact > phrase > broad),
  else highest estimated Ad Rank; PMax only loses to an identical exact keyword; campaigns with partial geo coverage
  pass the rest on; running experiments split traffic between base and trial.
- **Auction** (`auction.ts`): fictional competitors (brand competitors + seeded generic rivals with fictional `.com`
  domains), participation per competition tier, Monte Carlo ladders over relative Ad Rank → show / top / absolute top
  probability, price ratio (CPC = next Ad Rank or threshold / your quality + $0.01 ≤ max CPC), position CTR, and
  per-rival overlap for Auction insights. Ad Rank = bid × auction-time quality (expected CTR estimate × ad relevance ×
  landing page experience × asset impact). Bottom-of-page slots only render on `AUCTION.bottomShare` (40%) of result
  pages, so low-rank bids buy limited cheap inventory and most impressions are top of page.
- **Quality**: true CTR depends on Ad Strength × keyword coverage in headlines × assets; Google's expected-CTR estimate
  blends the Ad Strength prior with observed CTR vs an average ad (≈90-day decayed memory), so Quality Score evolves.
  QS (1–10, "—" below 100 impressions) from the three component ratings; bid estimates from the ladders; keyword
  serving statuses (Below first page bid, Low search volume, Rarely shown due to low Quality Score, low activity).
- **Bidding** (`serve.ts unitBid`): Manual CPC (keyword/ad group bids, device / ad schedule modifiers), Maximize
  clicks (pacing multiplier, max CPC limit), Maximize conversions / value (predicted conversion rate with prediction
  error that is larger while **Learning** (≤ 7 days, ends early after 50 conversions) or **Limited by data**; spends
  the full budget, and up to 2× on high-demand days, even when CPA suffers; when budget-limited it keeps bidding at
  least the top-of-page level, `SMART_BIDDING.convLambdaFloor`, calibrated in `calibration.test.ts`), tCPA / tROAS
  (bid = target-implied value × a daily controller `tk` from the last 14 days' CPA/ROAS vs target, shrunk toward 1 by
  a 5-conversion prior, reset on a > 20% target change, never raised while the budget is the limit; so a too-low
  target starves delivery and raising it brings delivery back within days, `smart-bidding.test.ts`), Target impression share (controller to the location/fraction, bid limit),
  Target CPM / CPV / CPC for media. Smart Bidding without primary conversion actions → `MISCONFIGURED_CONVERSION_TYPES`;
  Maximize* on a shared budget (non-portfolio) → `MISCONFIGURED_SHARED_BUDGET`; Limited by bid limits / budget /
  inventory; reactivation after > 7 days paused re-enters learning.
- **Budgets**: average daily budget with demand-led pacing (target = budget × demand factor 0.55–1.8; no underpacing
  when yesterday lost ≥ 20% of impressions to budget), hard cap 2× per day, monthly limit 30.4× (2× × scheduled days
  when ≤ 15 scheduled days; mid-month amount changes use spent-so-far + new budget × remaining days). The day target is
  also capped at what's left of the monthly limit × today's share of the month's remaining demand (market volume
  index), so a mid-month increase before BFCM still has money for Cyber Monday, campaign total budgets spread over the flight and never exceeded, shared budgets
  pace all their campaigns together, then the account limit (`spendableBudget`) — every cent is charged with
  `chargeAccount`. Lost impressions are split into lost to rank vs lost to budget.
- **Conversions**: true conversions from brand search CVR (brand terms use brand CVR) × keyword multiplier × query
  relevance × device × landing page × market CVR index; recorded per conversion action (primary in goals →
  Conversions, all → All conv.) with funnel ratios, value (AOV / default / lead value), counting, click-through window
  loss, tag coverage, cookie loss partly recovered by enhanced conversions, consent mode for EEA/UK traffic,
  data-driven fractional credit. Stored **by click date** (eventual total) — reports show the share that has arrived
  (`reporting/metrics.ts reportedConversionShare`, brand lag curve + 3h last-click / 15h DDA delay) — and **by
  conversion time** via a bounded pipeline (`conversions_by_conv_time`). New-customer share; view-through for media.
  Offline imports (`google.conversions.upload` inbox) are attributed to click dates.
- **Other inventory**: Shopping & PMax feed (`shopping.ts`: Merchant Center status/expiry, listing groups with
  per-unit bids, GTIN demotion, price competitiveness, PMax > Standard Shopping > priority > bid); Display, Video
  (formats, views, quartiles), Demand Gen (ad-group channel controls incl. Display from Dec 2026), App, PMax channels
  (YouTube needs videos or auto-generated video, Maps for local brands; lead-gen PMax leans on Display), Search
  Display Expansion (`media.ts`). Search partners add ~9% impressions at lower CTR/CPC.
- **Billing** (`account.ts`): the current month's costs are one COST transaction ("Google Ads 1234567890: Dec 1 - 12")
  that accrues every hour and moves to the end of the list when it changes; automatic payments at the threshold or
  30 days; every row's balance = previous balance + amount (`billing.test.ts`).
- **Reviews**: a simulated "Destination not working" reviewer mistake is an AdsBot crawl hiccup, so with chaos Off it
  is dropped before the review completes (`crawl.test.ts`); genuine broken pages still disapprove.
- **Recommendations**: CAMPAIGN_BUDGET, KEYWORD, USE_BROAD_MATCH_KEYWORD, RSA / Ad Strength, sitelinks / callouts /
  call, ad rotation, conflicting negatives, waste search terms → ADD_NEGATIVE_KEYWORDS, bidding opt-ins and targets,
  partners / Display Expansion / AI Max opt-ins, PMax opt-in, PMax Ad Strength, Shopping fixes, conversion tracking,
  enhanced conversions, tag coverage, Customer Match refresh. Refreshed daily, expired when conditions clear, dismissed
  ones reappear after 30 days. Auto-apply (for opted-in eligible types) applies KEYWORD, USE_BROAD_MATCH_KEYWORD,
  network opt-ins, ad rotation, SET_TARGET_CPA/ROAS, bid strategy opt-ins and conflicting-negative removal, logging
  Change history with clientType `GOOGLE_ADS_RECOMMENDATIONS`. Optimization score = 1 − uplifts (campaign) and
  spend-weighted (account).

## StatRows written (platform "google")

| Grain / segment | Level | Written | Visible |
|---|---|---|---|
| `base` (no segment) | groupId (+ adId for ads) | hourly batches (`keys.batch`), merged next day | batch end + 1h (conversions: + 3h last click / 15h data-driven, plus the lag curve) |
| `base` + `segment.device` | groupId | batches; daily 14 days, then weekly | idem |
| `base` + `segment.network` | campaign: SEARCH_PARTNERS and media networks only | batches | idem |
| `base` + `segment.hour` | campaign | batches; daily 8 days, then one row per hour per month | idem |
| `base` + `segment.conversionActionId` | campaign (conversion metrics only) | batches | idem |
| `base` + `segment.adFormat` | campaign (video) | batches | idem |
| `keyword` (`criterionId`, `"AI_MAX"`) | groupId | batches | idem |
| `product` (`merchantId`, `offerId`) | groupId | batches | idem |
| `channel` + `segment.network` | asset group (PMax) | batches | idem |
| `searchTerm` | groupId; `searchTerm`, `matchType`, `criterionId`, `source`; "(other search terms)" roll-up. Terms incl. Other partition the keyword rows exactly (cost allocated in whole cents per unit; keyword rows take the sum of their units' cents, `reporting/reconcile.test.ts`) | daily 35 days, then weekly | next day 09:00 |
| `landingPage` (`url`, `selectedBy`) | campaign | daily, 35 days | next day 09:00 |
| `placement` (`placement`, `channel`) | groupId | daily, 35 days | next day 09:00 |
| `asset` (`assetId`, `fieldType`, `linkId`) | campaign/group | daily, 35 days | next day 09:00 |
| `auctionInsight` (`domain`, "You") | campaign; shares weighted by `eligible` | daily, 32 days | +2 days 15:00 |

**Read-time rules** (implemented by `reporting/metrics.ts visibleMetrics`; UI teams should read through the queries):
implied metrics are omitted when equal — `interactions` = clicks + video_views, `all_conversions(_value)` =
`conversions(_value)`; `search_top/abs_top_eligible_impressions` = `search_eligible_impressions`; the "Google search"
(Search/Shopping) or "Cross-network" (PMax) network row = base − other network rows; conversions scale by the
reported share; impression share keys are hidden until ~2 days after the day. Demographics, locations, audiences and
ad schedule reports are derived at read time from base rows (keeps state small).

## Queries (`reporting/index.ts`)

`google.report`, `google.timeseries`, `google.overview`, `google.searchTerms`, `google.auctionInsights`,
`google.channelPerformance`, `google.landingPages`, `google.keywordPlanner.ideas`,
`google.keywordPlanner.historicalMetrics`, `google.keywordPlanner.forecast`, `google.recommendations.list`,
`google.optimizationScore`, `google.experiment.results`, `google.budget.pacing`, `google.adPreview`.

## Runtime (`state.google.runtime`, delivery-private)

`campaigns[id]`: pacing (`spentToday`, `targetToday`, demand EMA, bid multiplier `lambda`), today totals, 35-day
history `hist`, learning conversions, conversion-time pipeline, batch/day accumulators (vectors, see `vec.ts`).
`entities["budget:<id>"]`: month, monthly limit, spend, limited days. `entities["q:<key>"]`: quality memory.
`customers[id]`: epoch (plan cache invalidation), billing, verification, alert de-duplication.

## Determinism & performance

All randomness comes from `streamFor(state, ...keys)` (seeded by workspace seed + purpose + entity + time) and pure
hash noise; the daily plan, auction ladders and market lookups are pure and cached in memory (plans keyed by the state
object, so states never share caches). Tests (`delivery.test.ts`, `integration.test.ts`, `reporting/reporting.test.ts`)
cover determinism (incl. stepwise advance), budget invariants, account balance/spend cap, ladder/CPC sanity, match
types and negatives, learning, misconfiguration, conversion lag, reporting delay, query purity, reviews, Merchant
Center, Quality Score, recommendations, auto-apply, experiments, Keyword Planner and performance (10 campaigns × 90
days ≈ 3 s CPU, < 3 MB packed and < 6.5 MB plain JSON).

## Sim models (tune here)

Numbers Google doesn't publish live in `constants.ts` (auction samples, reserve, slot CTRs, rival counts, partners,
invalid clicks, quality weights, Smart Bidding error, pacing, media) and are marked as sim models.
