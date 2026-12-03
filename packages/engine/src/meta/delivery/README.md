# Meta delivery and reporting (simulated)

Owner: meta delivery team. Code: `packages/engine/src/meta/delivery/**` (the hourly simulation,
`metaTick`) and `packages/engine/src/meta/reporting/**` (queries, `metaQueries`). Platform constants
come from `meta/spec/*` (frozen), entity types from `meta/types.ts` (frozen). Research sources are cited
in each file header; everything was checked against the Meta Business Help Center and Marketing API docs
in 2026-11 (see also `docs/platforms/meta.md`).

## Hourly tick (`delivery/index.ts`)

| Step | File | What happens |
|---|---|---|
| Housekeeping | `housekeeping.ts` | Videos finish processing; custom/lookalike audiences populate (size from datasets, Pages, IG, lead forms, customer lists; `too_small` under 100 people); catalog items are reviewed; scheduled feeds fetch; business verification (24h) and political ads authorization (48h) complete. |
| Ad review | `review.ts` | `PENDING_REVIEW` ads flip to the pre-computed decision at `completesAt` (stretched if a `review_backlog` incident started after submission). Rejections add an `AD_REJECTED` issue with a "Request review" fix and notify; first approvals notify "Your ad is now active". Appeals (`review.appeal` or the policy ledger's `takeResolvedAppeals`) are applied. Every completed review is recorded in the policy ledger (`recordReviewOutcome`, reviewId `meta-ad-<adId>-r<reviewCount>`). |
| Daily (00:00) | `daily.ts`, `housekeeping.ts`, `datasets.ts`, `billing.ts` | Creative fatigue (`fatigueTarget`: 7-day frequency over the brand threshold plus wear-out from the ad's lifetime frequency in its ad set's reach, so a lone broad ad shows "Creative fatigue" after ~4-5 weeks and small audiences tire in days; rest recovers it), ad relevance rankings (>= 500 impressions), ad set audience size refresh, Advantage+ campaign budget allocation snapshot, Ad Library competitor entries, highest monthly spend, audience refresh/expiry, saved audience sizes, catalog issues, EMQ and Events Manager diagnostics, monthly bill. |
| Rules | `rules.ts` | Automated rules on their schedule (continuously = hourly, daily = 00:00, custom dayparts) or after "Run rule now". Live changes (status, budgets, bids), learning reset on significant budget changes, history, notifications. |
| Experiments | `experiments.ts` | Scheduled tests start; daily results (Gamma-Poisson win probability, lift with confidence); tests end on time or early when a winner is found. |
| Delivery | `deliver.ts`, `pacing.ts`, `profile.ts`, `audience.ts`, `reach.ts`, `attribution.ts` | See below. |
| Events Manager | `datasets.ts` | Organic site traffic per dataset, test events while the Test events tool is open. |
| Learning | `learning.ts`, `daily.ts` | Exit after 50 optimization events in 7 days; Learning limited (with reason and a one-click fix) after 7 days, or after 3 days when projected below half the threshold. The reason is the most binding limit (`limitedReason`): no tracked event or no volume = infrequent event; otherwise budget, small audience (under ~200K people or too little inventory) and bid/cost control each get a ratio to the 50-event need and the smallest one under 1 wins; then many ad sets; else infrequent event. |
| Billing | `billing.ts` | Threshold charges (ladder 25/50/100/250/500/750), payment failures (account unsettled, delivery stops, retries every 24h), spending limit notices at 90% and 100%. Prepaid funds (the default paper-money method) have no threshold charges; the opening balance and every `account.addFunds` are recorded as `prepaid_funding` ("Funds added") transactions (`recordPrepaidFunding` in model.ts, via `ensureMetaAccount` and `metaSystem.onFundsAdded`; `meta.isPrepaid` is exported). `billing_hold` incidents defer charges but never stop delivery. Spend is trimmed to the cent so an account spending limit is reached exactly. |
| Recommendations | `recommendations.ts` | Daily recommendations with points and apply commands; opportunity score = 100 - active points. |
| Statuses | `status.ts` | `delivery.status` from `model.computeDeliveryStatus`, delivery issues (`NO_DATASET_EVENTS`, `AUDIENCE_TOO_NARROW`, `BID_TOO_LOW`, `LEARNING_LIMITED`, `CREATIVE_FATIGUE`, account `PAYMENT_FAILED` / `ACCOUNT_RESTRICTED`), "Campaign completed" notifications. |

## Delivery model

1. **Gate.** Account `active`, a payment method, no failed payment, not policy-restricted
   (`policyDeliveryBlocked`), `spendableBudget(account) > 0`. Ads must pass `model.adCanDeliver`; ad
   sets must be inside their schedule and (lifetime budgets) their ad schedule.
2. **Pacing** (`pacing.ts`). Each day gets a target: daily budget (with budget schedules) x a
   deterministic opportunity shock (lognormal, Q4 demand nudges it up), balanced against what was spent
   earlier in the Sunday-Saturday week, capped at 1.75x the daily budget and 7x per week. Lifetime
   budgets use the even share of the remaining budget over the remaining active hours (dayparting
   respected), capped at 1.75x the even share and the remaining budget. The target is released by the
   brand's hourly demand curve (72%) blended with a flat curve (28%), catching up later in the day.
3. **Advantage+ campaign budget.** The campaign's hour allowance is split across ad sets by
   predicted results per dollar (value per dollar for value goals), raised to the power 2.2 with a 4%
   exploration floor, honoring ad set spend limits; money an ad set can't use is re-offered once to the
   others. `campaign.budgetAllocation` is the realized share of yesterday's spend.
4. **Auction** (`profile.ts`, `deliver.ts`). CPM = brand placement baseline (market benchmarks) mixed
   over the placement mix x objective and goal factors x market cost index (BFCM, competitor events,
   random walk) x location CPM index x audience narrowness x manual-placement liquidity x Advantage+
   levers (-3% each) x saturation (7-day frequency) x quality^-0.35 x learning (+14%) x daily/hourly
   lognormal noise (learning sigma 0.45 vs 0.18 stable) x **diminishing returns** (`scale.ts`): the
   ad set's planned daily spend (budget, or its share of the campaign budget) against an anchor of
   ~560 x pool^(1/6) impressions a day (~14K for broad US) gives a cost-per-result multiplier
   ratio^0.2 (doubling spend ~+15%, tripling ~+25%, floor 0.82), split 40% into CPM and 60% into a
   lower conversion rate. Bid controls see it too, and `meta.estimate.dailyResults` uses it. Total value ~ bid x estimated action rate x ad
   quality: quality lowers price and raises CTR; cost per result goals, bid caps and ROAS goals below
   what the market needs shrink the share of auctions entered (under-delivery, `BID_TOO_LOW`). The
   pool sees ~0.55 eligible impressions per person per day; going beyond pays escalating CPMs.
5. **Ads in an ad set.** Delivery concentrates on the predicted best ad (quality^3.2 x fatigue x
   past share, new ads get a 48h exploration boost), like Meta favoring one ad.
6. **Placements.** Advantage+ placements weight the brand's delivery shares by efficiency (CTR/CPM);
   manual placements use the selected positions. Stories/Reels lose share and CTR without 9:16 media;
   video-only positions need video. Account placement exclusions apply.
7. **Funnel.** Link CTR from the placement mix x objective/goal x audience affinity x quality x
   fatigue x saturation. Audience affinity is relative to broad delivery (`deliveryAffinity` in
   `audience.ts`): the delivery system already concentrates a broad audience on likely converters,
   so age/gender/interest targeting only helps when it's more selective than that (a small edge at
   best) and hurts when it excludes the brand's buyers; custom audiences multiply on top. Landing page views use the brand's LPV rate and page speed. Funnel events
   use the brand funnel (rates per link click), the optimization event (deeper events fall off when
   optimizing higher in the funnel), market CVR index and Advantage+ audience. Instant forms
   (completion by form type, leads created in Leads Center, conversion leads with a CRM), messaging,
   calls, profile visits, Page likes, video metrics (plays, 2s/3s, quartiles, ThruPlay), engagement.
8. **Tracking.** Only events the dataset receives are reported: browser only 80% (ad blockers),
   server only 93%, both with deduplication 97%, both without an event_id 170% (double counting, the
   classic CAPI mistake). Without a tracked optimization event the ad set shows "No recent activity for
   this conversion event" and reports 0 results. App events need the SDK.
9. **Attribution.** Eventual conversions are drawn at impression time: 78% click-through, of the rest
   14% engage-through and 86% view-through. Click conversions get a lag from the brand's lag curve:
   `@1d_click` (< 24h) ⊂ `@7d_click` ⊂ `@28d_click` (cumulative). Rows are dated by impression date.
10. **Stats.** One ad-level total row per ad per day (`StatRow`, updated every hour), nonzero metrics
    only. To stay small: `@28d_click` is stored only when it differs from `@7d_click`, unique link
    clicks are derived at read time, and upper-funnel value metrics aren't stored. Breakdowns are not
    stored either (see Reporting). `availableAt` is the end of the hour (+ extra hours during
    `reporting_delay` incidents).
11. **Spend.** Per account per hour the planned spend is scaled to `spendableBudget` (balance and
    account spending limit) and campaign spending limits, then charged once with `chargeAccount`.
    Stats spend always equals the amount charged.

### Incremental attribution model (decision)

Ad sets with `attribution.model = "INCREMENTAL"` report standard 7-day click + 1-day engage + 1-day view
conversions multiplied by a stable per-ad-set incrementality factor (`profile.incrementalityOf`,
0.35-0.85: retail brands in Q4 are less incremental). No `inc_` keys are stored; reporting computes it.
Lift studies use the same factor.

## Reporting (`reporting/**`)

- **Reporting delay and lag.** `visible.ts` reveals each row's conversions over time with the lag
  curve plus processing delays (click ~1h, view-through ~6h), so recent days keep filling in.
  `settings.reportingDelay = false` shows final numbers immediately.
- **Breakdowns** (`breakdowns.ts`) are computed at read time from the same model delivery used (age and
  gender from targeting and the brand's best customers, country/region from locations, platform/
  position/device from the placement mix, time of day from the pacing curve). Splits are deterministic,
  sum exactly to the totals and keep click windows nested.
- **Reach** is deduplicated with the saturating curve in `delivery/reach.ts` (never summed over days).
- **Results** follow each ad set's goal and attribution setting; mixed result types roll up as
  "Multiple" with null results/cost per result, like Ads Manager.

## Exports other teams use

- `estimateAudienceSize(state, accountId, targeting, {specialAdCategories?, placements?})` from
  `delivery/index.ts`: `{lower, upper, estimate, breadth, tooNarrow, label, warnings, affinity, deliveryPool}`.
- `metaQueries` from `reporting/index.ts`; `runInsights`, `visibleMetrics`, `aggregate`, `columnValue`.

## Tests

`delivery/delivery.test.ts` and `reporting/reporting.test.ts` use `delivery/testkit.ts`, which builds
published entities directly in state and runs workspace + market + chaos + Meta ticks, so they don't
depend on the commands team.
