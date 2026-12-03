# Google Ads (simulated): platform research, contract and team split

Owner: **google-spec**. This document is the contract for the four Google teams that build in parallel:
**google-commands**, **google-delivery**, **google ui-manage** and **google ui-create**.
Code contract: `packages/engine/src/google/types.ts` (entity model), `packages/engine/src/google/spec/**`
(platform constants with sources), `packages/engine/src/google/model.ts` (shared helpers).

Research verified **2026-11** (today: 2026-11-29) against the Google Ads Help Center, the Google Ads API reference
(v26) and Google's own announcements. Every spec constant cites a key from `spec/sources.ts`. Where Google's sources
disagree or a fact could not be re-verified, the constant carries a `note` and the "Open questions" section lists it.
Surfaces are labelled **"Google Ads (simulated)"** and **"Merchant Center (simulated)"**. Never use Google logos or
brand marks; footer "Not affiliated with Meta or Google."

---

## 1. How Google Ads works today (late 2026)

### 1.1 Navigation and information architecture

Google finished moving every account to the "new Google Ads design" (left rail of top-level sections) in 2024–2025
([Completing the transition](https://support.google.com/google-ads/answer/14846754),
[Navigate your account](https://support.google.com/google-ads/answer/13359357)). The page menu has a **Create** button
(campaign, ad group, ad, asset, keyword, audience, conversion action, experiment) and five sections:

| Section | Contents (as simulated) |
|---|---|
| **Campaigns** | Overview, Recommendations, Insights and reports (Insights, Report editor, Search terms, Auction insights, Change history, Channel performance), Campaigns (Campaigns, Ad groups, Ads, Asset groups, Products, Product groups, Settings), Assets (Assets, Landing pages), Audiences, keywords, and content (Search keywords, Negative search keywords, Audiences, Demographics, Content, Locations, Ad schedule, Devices), Experiments |
| **Goals** | Summary, Conversions (Summary, Settings, Custom goals), Google tag |
| **Tools** | Planning (Keyword Planner), Shared library (Audience manager, Exclusion lists, Brand lists, Asset library, Labels), Budgets and bidding (Bid strategies, Shared budgets), Content suitability, Data manager, Troubleshooting (Ad Preview and Diagnosis), Policy manager |
| **Billing** | Summary, Transactions, Documents, Settings, Promotions, Advertiser verification |
| **Admin** | Account settings, Access and security, Linked accounts |

Every table page has the same chrome: a scope picker (account > campaign > ad group) on the left, a date range picker
top-right ("Last 30 days" default, compare toggle), filter bar ("Add filter", status filter "All enabled / All but
removed / All"), chart above the table (up to 4 metrics), table toolbar (Segment, Columns, Reports, Download, Expand,
More), inline-editable cells (status dot, budget, bids), and a totals row ("Total: Account"). Campaign-level pages show
a "Status" column with hover bubbles explaining why something is limited.

### 1.2 Creating a campaign

Flow ([About campaign objectives](https://support.google.com/google-ads/answer/7450050)):

1. **Choose your objective**: Sales, Leads, Website traffic, App promotion, **YouTube reach, views and engagements**
   (renamed from "Awareness and consideration"), Local store visits and promotions, or **Create a campaign without guidance**.
2. **Conversion goals** ("Use these conversion goals to improve…"): account-default goals pre-selected; add/remove goals.
3. **Select a campaign type** (filtered by objective): Performance Max, Search, Demand Gen, Video, Shopping, Display, App
   (`spec/campaign-types.ts` `OBJECTIVES` / `CAMPAIGN_TYPES`).
4. Type-specific steps (`CAMPAIGN_TYPES[type].creationSteps`), e.g. Search: name → **Bidding** ("What do you want to focus
   on?" Conversions / Conversion value / Clicks / Impression share, optional target) → **Campaign settings** (networks,
   locations + location options, languages, audience segments, broad match, more settings: start/end dates, ad schedule,
   campaign URL options) → **AI Max** → **Keywords and ads** (ad group name, keywords box with notation, RSA editor with
   Ad Strength meter) → **Assets** (sitelinks, callouts, images, business name/logo, call, lead form...) → **Budget**
   (average daily budget with recommended options, or campaign total budget) → **Review campaign** (warnings/errors list)
   → **Publish campaign**.
5. Billing must be set up before the first campaign publishes (sim: the default Paper-money payment method is
   pre-filled; if removed, `BILLING_NO_PAYMENT_METHOD`).

Unfinished flows are saved as **drafts** (limit 25 per account).

### 1.3 Campaign types

| Type | Key facts simulated |
|---|---|
| **Search** | Text ads (RSAs) on Google Search, optional search partners and Display Expansion. Keywords + match types. **AI Max for Search campaigns** is an optimization layer, *not* a type ([Help](https://support.google.com/google-ads/answer/15910187), [API](https://developers.google.com/google-ads/api/docs/campaigns/ai-max-for-search-campaigns/getting-started)): **Search term matching** (ad group level, broad + keywordless), **Text customization** (campaign, formerly automatically created assets), **Final URL expansion** (campaign, requires text customization, ignores RSA pins), **URL exclusions** (campaign, require FUE), **URL inclusions** and **locations of interest** (ad group), **brand inclusions** (campaign + ad group) and **brand exclusions** (campaign), **text guidelines** (term exclusions, messaging restrictions). Reporting: search terms get match type "AI Max" and a Source column (broad match vs keywordless); keywords table shows "AI Max" summary rows; landing pages report "Selected by". Limited-by-budget campaigns get little benefit (alert shown). Help Center says AI Max is on by default for new Search campaigns; the API defaults only search term matching on. Sim UI default: on (all three). |
| **Performance Max** | One campaign across Search, Shopping, YouTube, Display, Discover, Gmail, Maps ([About PMax](https://support.google.com/google-ads/answer/10724817)). Asset groups (≤100/campaign) with text/image/video/logo assets, final URL, display paths; optional Merchant Center feed (retail) with listing group filters; **search themes ≤50 per asset group** (raised from 25), one audience signal per asset group. Controls ([2025–26 controls](https://support.google.com/google-ads/answer/16451273)): campaign-level **negative keywords ≤10,000** (+ negative keyword lists) on Search & Shopping inventory, **brand exclusions**, device targeting (GA), age targeting (GA), gender (beta), Final URL expansion (on by default) with URL exclusions/inclusions, asset automation toggles, brand guidelines. Reporting: **channel performance report (beta)**, search terms (all campaigns + API), full asset stats, FUE asset reporting, new-customer reporting ("Unknown" no longer shown; Google estimates). Bidding: Maximize conversions (opt. tCPA) / Maximize conversion value (opt. tROAS); new customer acquisition goal. ≤100 PMax campaigns/account. Smart Bidding Exploration for feed PMax (beta, GML 2026). |
| **Demand Gen** | Image, carousel, video and product ads on YouTube (in-stream, in-feed, Shorts), Discover, Gmail, Display, Maps ([About](https://support.google.com/google-ads/answer/13695777)). **Channel controls per ad group** ([Help](https://support.google.com/google-ads/answer/15973205)). **From the week of Dec 1, 2026** Display can no longer be turned off at campaign level (`target_content_network` false → `OPERATION_NOT_PERMITTED_FOR_CONTEXT`); Display is managed in ad group channel controls ([Ads Dev blog](https://developers.google.com/ads/blog/posts/2026/11/display-targeting-changes-in-demand-gen)). Bidding: Max conversions (tCPA), Max conversion value (tROAS), Max clicks, Target CPC. Lookalike segments (narrow/balanced/broad). Budget guidance: ≥15x tCPA (API docs) vs 10x (Help Center); sim shows 15x. Video action campaigns were upgraded into Demand Gen. |
| **Shopping** (Standard) | Product ads from Merchant Center; product groups (listing group tree) per ad group with per-unit max CPC; campaign priority Low/Medium/High; inventory filter; local inventory. Bidding: Max conversion value (opt. tROAS), Target ROAS, Max clicks, Manual CPC. PMax takes priority over Standard Shopping for the same products. Smart Shopping no longer exists. |
| **Video** | Subtypes: **Video reach** (Efficient reach / Non-skippable reach / Target frequency, Target CPM), **Video views** (multi-format, Target CPV), Ad sequence ([Create a Video campaign](https://support.google.com/google-ads/answer/2375497)). In-stream-only efficient reach campaigns are being auto-upgraded to multi-format (Aug 2026). Conversions on YouTube → Demand Gen. |
| **Display** | Responsive display ads on GDN, optimized targeting, placements/topics/audiences. Display campaigns are being **moved into Demand Gen**; Google lists "new Display campaigns only in Demand Gen" as "Coming later" with no date, so the sim keeps Display creatable and shows a migration banner (the "January 2027" date in industry press isn't enforced). |
| **App** | App installs, App engagement, App pre-registration (Android). Asset-based ads (headlines, descriptions, images, videos, HTML5); bidding tCPA / Max conversions / tROAS; no ad scheduling; ≤100 ad groups. |

Not simulated: Smart campaigns, Hotel, Local Services, Call-only, Things to do.

### 1.4 Bidding

`spec/bidding.ts`. Search today offers **Maximize conversions** (optional target CPA), **Maximize conversion value**
(optional target ROAS), **Maximize clicks** (optional max CPC limit), **Target impression share** (anywhere / top /
absolute top, %, max CPC limit), **Manual CPC**. Standalone Target CPA / Target ROAS labels remain for portfolios, Display,
Shopping (tROAS) and App. **Enhanced CPC was removed** from Search and Display the week of March 31, 2025
([ECPC](https://support.google.com/google-ads/answer/2390590)); ECPC campaigns now behave as Manual CPC. Sim rejects
`enhancedCpcEnabled: true` with `ENHANCED_CPC_REMOVED`.

**Portfolio bid strategies** (Tools > Bid strategies) apply one strategy across campaigns, with bid limits for tCPA/tROAS.
**Bid strategy statuses** ([Help](https://support.google.com/google-ads/answer/6263057)): Eligible, **Learning**
(new/reactivated strategy, composition change, goal/conversion change; never more than 7 days; budget, target, creative
and targeting changes do NOT trigger it), **Limited** (bid limits, inventory, budget constrained, limited data),
**Misconfigured** (Maximize* strategy sharing a budget with other strategies; no usable conversion actions), Inactive.
Smart Bidding ignores bid adjustments except device −100%. GML 2026: journey-aware bidding (beta), Smart Bidding
Exploration for PMax/Shopping, demand-led pacing for Search & Shopping
([blog](https://blog.google/products/ads-commerce/bidding-budgeting-google-marketing-live-2026/)).

### 1.5 Budgets

`spec/budgets.ts` ([pacing & ad scheduling](https://support.google.com/google-ads/answer/16913225),
[total budgets](https://support.google.com/google-ads/answer/10486938)).

- **Average daily budget.** Can spend up to **2x** on a day; never charged more than **30.4x** in a calendar month. Since
  June 1, 2026 pacing targets 30.4x regardless of day-of-week schedules; with ≤15 scheduled days the monthly max is
  2x × active days. Mid-month changes: limit = spent so far + new budget × remaining days. Overdelivery above the
  monthly limit is credited (sim: never spends above it).
- **Campaign total budgets**: Search, Standard Shopping, PMax (since Jan 2026), Demand Gen, Video. 3–90 days
  (3 recommended minimum), new campaigns only, budget type can't change after creation, end date required.
- **Shared budgets** (≤11,000): Search, Shopping, Display; daily only. A non-portfolio Maximize* strategy on a shared
  budget → "Misconfigured".
- Budget column shows "$50.00/day" and a "Limited by budget" bubble with a recommended budget and estimated impact.
- **Account time zone.** Budget days, ad schedules, reports (including time segments) and "Today" follow the account
  time zone, which can't be changed in a serving account
  ([time zone setting](https://support.google.com/google-ads/answer/17006726),
  [account settings](https://support.google.com/google-ads/answer/9842104)). The sim runs each account on its own
  local midnight (DST included); seasonality adjustment and data exclusion times without an offset are account time.
  Billing pages are the exception: "all items on your billing pages only show in Pacific Standard Time (PST)"
  (same article, read 2026-12-01). The sim does the same (`spec/account.ts` `BILLING_TIME_ZONE`, America/Los_Angeles,
  DST included): monthly cost documents close at Pacific midnight, promotion expiry dates are Pacific dates, and
  Billing > Summary, Transactions and Documents show Pacific dates and times whatever the account zone.
- **Identical keywords and budget.** Identical keywords don't compete; the one with the highest Ad Rank serves, but "your
  campaign's daily budget can affect whether the preferences above are applied"
  ([prioritization](https://support.google.com/google-ads/answer/2756257)). The sim gives a budget-limited winner
  only the share of a query its budget can pay for; the rest goes to the next eligible keyword in another campaign.

### 1.6 Keywords, match types, Quality Score, Ad Rank

`spec/keywords.ts`. Broad (bare), "phrase", [exact]; BMM (+word) is gone (treated as broad). Positive keywords match
close variants (misspellings, plurals, stemming, abbreviations, reorder, function words, implied words, paraphrases,
same intent); **negatives never match close variants** ([negatives](https://support.google.com/google-ads/answer/2453972)).
Keyword text ≤80 chars, ≤10 words, invalid characters rejected. Keywords auto-pause after 13 months without impressions.
Negatives at ad group, campaign, **lists** (≤20 lists × 5,000; campaign level only) and **account level** (≤1,000;
Search, Shopping, PMax).

**Quality Score** 1–10 per keyword with Expected CTR, Ad relevance, Landing page experience (Above average / Average /
Below average), compared with advertisers on the same queries over 90 days; "—" with too little data; "(hist.)" columns
([QS](https://support.google.com/google-ads/answer/6167118)). QS is diagnostic; the auction uses auction-time quality.
**Ad Rank** uses bid, auction-time ad quality, Ad Rank thresholds, competitiveness, search context and expected impact of
assets; CPC = what you need to beat the next Ad Rank (or threshold) + $0.01, capped at max CPC.

Keyword statuses ([Help](https://support.google.com/google-ads/answer/2453978)): Eligible; Eligible (limited): Below first
page bid estimate, Low search volume, Rarely shown due to low Quality Score; Not eligible (campaign/ad group paused,
pending, removed, ended); Paused (incl. "Keyword paused due to low activity"); Removed; Disapproved.

### 1.7 Ads and assets

`spec/ads.ts`, `spec/assets.ts`.

- **RSA**: 3–15 headlines (≤30), 2–4 descriptions (≤90), 2 paths (≤15, path 2 requires path 1), pin positions H1–H3,
  D1–D2 (H1, H2, D1 always show), **≤3 enabled RSAs per ad group**, ≥2 Good/Excellent RSAs recommended
  ([RSA](https://support.google.com/google-ads/answer/7684791)). Double-width characters count 2. Keyword insertion
  `{KeyWord:Default}`, countdown, location insertion. **Ad Strength**: Incomplete, Poor, Average, Good, Excellent
  (+ Pending), with action items. Editing an ad creates a new ad and removes the old one (stats reset).
- **PMax asset group** ([text](https://support.google.com/google-ads/answer/14528373),
  [images](https://support.google.com/google-ads/answer/14530211)): 3–15 headlines ≤30 (one ≤15 recommended), 1–5 long
  headlines ≤90, 2–5 descriptions ≤90 (one ≤60), business name ≤25 (must match domain or verified name), CTA, final URL,
  ≤2 paths. Images ≤20 total: landscape 1.91:1 (min 600×314, rec 1200×628), square 1:1 (min 300×300), portrait 4:5
  (min 480×600); logos 1:1 (min 128×128, 1–5) + 4:1 landscape; videos ≤15 (≥10s; auto-generated if none). JPG/PNG ≤5,120 KB.
- **Responsive display**, **Demand Gen** (image/carousel 2–10 cards/video/product), **Video** (responsive, skippable
  in-stream, non-skippable ≤15s, bumper ≤6s, in-feed) and **App** ads: see `spec/ads.ts`.
- **Assets** (account/campaign/ad group level): sitelinks (text ≤25, descriptions ≤35 both-or-none, ≥2 to serve,
  ≤20 per level), callouts (≤25), structured snippets (13 predefined headers, 3–10 values ≤25), images, business name &
  logo, call, lead form (headline ≤30, description ≤200, privacy policy required), price (3–8 items), promotion
  (occasions list, item ≤20, code ≤15), location (Business Profile), app. Automatically created assets are on by default
  at account level. Asset performance labels: Pending, Learning, Low, Good, Best, Unrated.

### 1.8 Targeting

`spec/targeting.ts`. Locations (country/state/city/DMA/postal/radius ≤500 mi; ≤10,000 + 500 proximity per campaign) with
**Presence or interest** (default, recommended) vs **Presence**; exclusions always presence
([location options](https://support.google.com/google-ads/answer/1722038)). Languages (real language constant ids).
Devices with −100%..+900% modifiers. **Ad schedule**: ≤6 periods/day, 15-minute increments, account time zone; not for
App. Demographics (age, gender, parental status, household income). **Audience segments**: affinity, in-market, life
events, detailed demographics, custom segments, your data (website visitors, Customer Match, YouTube, app, lookalikes);
**Observation vs Targeting** setting ([Help](https://support.google.com/google-ads/answer/7365594)); Customer Match lists
need ≥1,000 active users for Search/YouTube, ≥100 for Display; membership ≤540 days.

### 1.9 Conversions & measurement

`spec/conversions.ts`. Goals page groups conversion actions into goals (category × origin, e.g. "Purchases (Website)");
**account-default goals** are used by campaigns unless a campaign sets campaign-specific goals or a custom goal
([goals](https://support.google.com/google-ads/answer/10995103)). Each action is **Primary** (bidding + "Conversions"
column) or **Secondary** ("All conv." only). Sources: website (Google tag), GA4 import, offline click import, calls, app,
store, lead forms. Counting **Every** vs **One**; click-through window 1–90 days (30 default), engaged-view 1–30 (3),
view-through 1–30 (1). Attribution: **Data-driven** (default) or **Last click** only. **Enhanced conversions** (web, leads)
via Google tag, GTM or API; **consent mode** basic vs advanced (conversion modeling). Statuses: Recording conversions,
No recent conversions, Unverified, Inactive, Needs attention. Conversions are reported on the **click date** (so recent
days keep rising: conversion lag) with "Conversions (by conv. time)" as the alternative column.

### 1.10 Reporting

`spec/reporting.ts`. Columns (Impr., Clicks, CTR, Avg. CPC, Cost, Interactions, Conversions, Cost / conv., Conv. rate,
Conv. value / cost, Search impr. share, lost IS (budget/rank), top/abs. top IS, Impr. (Top) %, video metrics, Quality
Score columns, attributes), default column sets per table, segments (time, network with search partners, device,
top vs. other, conversion action/category, new vs returning, ad format), date presets, compare.
**Search terms report** ([Help](https://support.google.com/google-ads/answer/2472708)): Search term, Match type (search
term match type incl. close variants / AI Max / PMax), Added/Excluded, Campaign, Ad group, Keyword, metrics; add as
keyword or negative from the row; low-volume terms hidden ("Other search terms"). **Auction insights**
([Help](https://support.google.com/google-ads/answer/2579754)): Impression share, Overlap rate, Position above rate, Top of
page rate, Abs. Top of page rate, Outranking share (Shopping: IS, overlap, outranking). **Change history**: who, when,
what (old → new), client type, filter by campaign/resource; up to 2 years.

### 1.11 Recommendations, optimization score, experiments

`spec/recommendations.ts`. Optimization score 0–100% for active Search, Display, Video, App, PMax, Demand Gen and Shopping
campaigns; each recommendation shows its score uplift; uplifts can sum >100; applying or **dismissing** raises the score
([Help](https://support.google.com/google-ads/answer/9061546)). Recommendation types follow the API
`RecommendationType` enum (+ a few sim-only ones flagged `apiEnum: false`), grouped Repairs / Bidding & budgets /
Keywords & targeting / Ads & assets / Automated campaigns / Measurement. Auto-apply per type.
**Experiments** ([Help](https://support.google.com/google-ads/answer/6261395)): custom experiments (Search/Display: trial
copy, traffic split %, search- or cookie-based, sync changes), ad variations, PMax uplift / PMax vs Shopping, video and
Demand Gen A/B, AI Max experiment; results with confidence intervals ("directional" vs significant); **Apply** to the
original or **Convert** to a new campaign. Trial campaigns count toward account limits; shared-budget campaigns can't be
experimented on.

### 1.12 Policy and review

`spec/policy.ts`, `spec/statuses.ts` ([review statuses](https://support.google.com/google-ads/answer/6327680)).
Ads: **Under review** → **Eligible**, **Eligible (limited)** (trademarks, restricted categories),
**Eligible (limited all locations)**, **Disapproved**, **Not eligible** (parent paused/removed/ended/pending/incomplete).
Assets use **Approved** / **Approved (limited)**. Most reviews finish within 1 business day; some 3–7 business days; edits
reset the review. Policy details column explains. **Policy manager** lists issues and appeals ("Dispute decision" /
"Made changes to comply"). Some policy findings are flagged at submit time (editorial: capitalization, punctuation,
exclamation in headlines, phone numbers) with `POLICY_FINDING_ERROR`; exemptible ones can be submitted for review.
**Advertiser verification** may be requested (30 days to complete before ads stop). In the sim it's requested after 14
days of spend; once overdue, campaigns show **Not eligible: Account paused (advertiser verification)**
(`ADVERTISER_VERIFICATION_OVERDUE` primary status reason, explained by `google.status.explain` and the Ad preview tool),
in addition to the critical alert. Scenario Google accounts (`scenarios/kit.ts googleAccount`) start verified unless a
scenario passes `verified: false` to teach the flow.

**Financial services verification** is required only in the 42 locations on Google's country selector (UK, EU/EEA,
Australia, New Zealand, India, Indonesia, Malaysia, Singapore, South Korea, Taiwan, Thailand, Brazil, Turkiye); not in
the US or Canada (https://support.google.com/adspolicy/answer/10770884, verified 2026-11-30).

### 1.13 Statuses

Campaign Status column = primary status + reason (API `CampaignPrimaryStatus` / `CampaignPrimaryStatusReason`):
**Eligible**, **Eligible (Limited)**, **Limited by budget**, **Learning / Bid strategy learning**, **Misconfigured**,
**Paused**, **Removed**, **Pending** (future start), **Ended**, **Not eligible** (no ad groups/ads/keywords, all paused,
billing problem...), **Under review**. Precedence lives in `CAMPAIGN_REASON_PRECEDENCE`; computed by
`campaignPrimaryStatus()` in `model.ts`.

### 1.14 Billing and access

`spec/account.ts`. Payment settings: **Automatic payments** (charged at the payment threshold, starting at $50 and rising,
or 30 days after the last payment), **Manual payments** (prepay; ads stop at $0), monthly invoicing (eligibility). Billing
pages: Summary, Transactions, Documents, Settings, Promotions. In the sim, paper money in `AdAccount.balance` is the
funding source; `chargeAccount()` draws it down as ads serve; automatic-payment transactions are recorded for display.
Access levels: Admin, Standard, Read only, Email only, Billing.

### 1.15 Keyword Planner

`spec/keyword-planner.ts` ([Help](https://support.google.com/google-ads/answer/7337243)). **Discover new keywords**
(start with keywords ≤10 seeds, or a website), **Get search volume and forecasts**. Columns: Avg. monthly searches
(ranges like "1K – 10K" for low-spend accounts), Three month change, YoY change, Competition (Low/Medium/High +
indexed value), Ad impression share, Top of page bid (low/high range). Refine keywords (brand/non-brand), filters,
add to plan, forecast (Conversions, Conv. value, Cost / conv., Clicks, Impressions, Cost, CTR, Avg. CPC) for next month.

### 1.16 Merchant Center

`spec/merchant.ts`. Merchant Center Next: Overview, Products (All products, Needs attention), Marketing, Performance,
Settings (Data sources, Business info, Shipping and returns, Apps and services). Product statuses **Approved, Limited,
Not approved, Under review** (+ Processing) ([status](https://support.google.com/merchants/answer/160491)); item issues
with severity (Not approved / Limited performance / info), e.g. Missing value [gtin], Mismatched value (page crawl)
[price], Image too small; account issues (verify & claim website, misrepresentation suspension, shipping, returns).
Linking to Google Ads requires a request + acceptance. Products expire after 30 days without update.

---

## 2. Entity model (types.ts) and writer rules

All Google state lives in `state.google: GoogleState` (`types.ts`). Highlights:

- Records keyed by numeric string ids from `googleId(ctx, kind)`; every record has `customerId` (= `AdAccount.id`).
- `customers` are created lazily by `ensureCustomer(draft, accountId)` the first time a Google command touches an
  account (the core `account.create` command creates the `AdAccount`).
- Money in dollars (`toMicros`/`fromMicros` at API edges). Removed entities stay with `status: "REMOVED"`.
- Fields annotated `[cmd]`, `[delivery]`, `[both]`, `[derived]`. **Commands never write `[delivery]` fields except to
  initialise them** (use `defaultCampaignServing()`, `pendingPolicy()`…). **Delivery never edits user settings** (status,
  bids, budgets) except when Google itself does: keyword auto-pause for low activity (`servingStatus` only), auto-applied
  recommendations (via the same mutation helpers + `recordChange` with clientType `GOOGLE_ADS_RECOMMENDATIONS`),
  Merchant Center processing results, policy review completion (apply `policy.pendingOutcome` at `reviewCompletesAt`).
- `runtime` is delivery-private scratch space.
- Policy reviews are pre-decided at submit time by the commands team (via the shared `src/policy` library →
  `pendingOutcome` + `reviewCompletesAt`) so results are deterministic and the delivery team only applies them.
  Flow with the policy library (`packages/engine/src/policy/index.ts` contract):
  1. **commands**: `outcome = reviewAd({platform: "google", entity, adFormat, headlines, longHeadlines, descriptions,
     displayPaths, sitelinks, callouts, structuredSnippets, businessName, landingPage, brand, verification,
     accountHistory: accountPolicyHistory(draft, customerId), subjectId}, ctx.rng, {now: ctx.now, backlogMultiplier:
     reviewDelayMultiplier(draft, "google"), mode})`; store it in `policy.review`, map it to `pendingOutcome`
     (decision → approval status, findings → topics) and set `reviewCompletesAt = outcome.reviewCompleteAt`. Per-asset
     verdicts (`outcome.assetResults`) go to the matching assets / asset links (RSA text assets, PMax assets, sitelinks).
     Editorial findings that Google reports at submit (capitalization, punctuation…) may instead reject immediately
     with `POLICY_FINDING_ERROR` unless `exemptPolicyTopics` is passed.
  2. **delivery**: at `reviewCompletesAt` apply `pendingOutcome`, call `recordReviewOutcome(draft, {accountId, outcome,
     ref}, ctx)`, notify on disapproval; skip serving when `policyDeliveryBlocked(state, accountId)` is non-null.
  3. **commands** `google.policy.appeal`: `submitAppeal(draft, {accountId, outcome, ref, backlogMultiplier}, ctx)` and set
     `policy.appeal`; **delivery** applies `takeResolvedAppeals(draft, "google")` results to the entity.

### StatRow conventions (platform `"google"`)

Delivery writes `StatRow`s; ui-manage and reporting queries read them (`GoogleStatGrain` in types.ts):

- `keys.grain` is mandatory: `base | keyword | searchTerm | product | asset | placement | audience | demographic |
  landingPage | auctionInsight | channel`. Rows of `base` grain partition totals; never sum across grains.
- `groupId` = ad group id or asset group id; `adId` optional.
- One segment dimension per row (`GoogleStatSegment`); a segmented set must partition its unsegmented base rows.
- Metric keys: `GOOGLE_METRIC_KEYS` (`spend` is "Cost"; conversions are fractional, by click date).
- `availableAt`: stats ~3h after the hour, conversions spread per `CONVERSION_LAG`.
- Caps to keep state small: `SIM_LIMITS` (search terms ≤40 per ad group/day with roll-up row, products ≤200, placements
  ≤25, auction insight competitors ≤8).
- **Retention without deletion** (`RETENTION` in `delivery/constants.ts`). Google keeps report data for years, so old
  detail is never silently dropped: in the weekly compaction pass, daily rows of the `searchTerm`, `keyword`, `placement`,
  `landingPage`, `asset`, `product` and `channel` grains and `device` segments older than 35 days, and `hour` segments
  older than 8 days, are rolled into **one row per entity per Monday-to-Sunday week** (`keys.rollup = "week"`,
  `keys.through = last day`, `date` = the Monday). `selectRows()` (every engine report) expands rollups that overlap the
  range into per-day rows, spreading each metric evenly (whole numbers stay whole), so any date range sums correctly;
  only the day-by-day shape inside an old week is smoothed. Code that reads `state.stats` directly must call the exported
  `google.expandRollups(rows, from, to)` too. Auction insights keep 32 days of daily rows.
- **Spend reconciles to the cent.** Each hour's spend increments are scaled to the charged amount and distributed in
  whole cents per grain family (`allocateCents`), so `sum(base ad rows.spend) == account.amountSpent` exactly, and the
  last batch is clamped so reported spend never exceeds an account spending limit.

---

## 3. Command catalog (google-commands team)

Conventions: types are `google.<entity>.<verb>`. Payloads validated with zod 4 schemas; handlers add Google-rule
validation and reject with `googleFail(KEY, {field, params})` (`spec/errors.ts`, platformCode
`CATEGORY.ENUM`). Every successful mutation calls `recordChange()` with a one-line summary like the real Change history
("Budget changed from $50.00/day to $75.00/day"). Every command that touches a customer first calls
`ensureCustomer()` + `assertCustomerWritable()`. Bulk verbs take `ids: string[]` like the table bulk actions.
`ctx.ref(id)` every created/affected id. Return `{id}` / `{ids}` plus anything the UI needs (e.g. new ad id after an edit).
Field names in `field` use the payload path (e.g. `ad.headlines.3.text`) so editors can show inline errors.

### 3.1 Account

| Command | Payload | Validation / errors |
|---|---|---|
| `google.customer.setup` | `{customerId, businessName?, website?, skipGuidedFlow?}` | ensures customer; sets brand settings; marks onboarding |
| `google.customer.update` | `{customerId, descriptiveName?, autoTaggingEnabled?, trackingTemplate?, finalUrlSuffix?, callReportingEnabled?, automatedAssets?, adSuggestionsEnabled?, contentSuitability?}` | `timeZone` immutable → `TIME_ZONE_IMMUTABLE`; tracking template must contain `{lpurl}` → `INVALID_VALUE` |
| `google.customer.acceptCustomerDataTerms` | `{customerId}` | |
| `google.access.invite` / `.update` / `.remove` | `{customerId, email, accessLevel}` | duplicate → `ACCESS_DUPLICATE_USER`; last admin → `LAST_ADMIN` |
| `google.billing.setup` | `{customerId, setup: AUTOMATIC/MANUAL, paymentMethodLabel?}` | MONTHLY_INVOICING → `OPERATION_NOT_PERMITTED_FOR_CONTEXT` (not eligible) |
| `google.billing.makePayment` | `{customerId, amount}` (manual payments: moves paper money into the prepay balance view) | `< $10` → `BILLING_PREPAY_TOO_SMALL` |
| `google.billing.addPromotion` | `{customerId, code}` | sim codes, e.g. `SPEND500GET500` |
| `google.verification.submit` | `{customerId, legalName}` | sets `UNDER_REVIEW`, delivery resolves |
| `google.tag.install` | `{customerId, method, coverage?}` | sets `googleTag.installed` (detected by delivery within hours) |
| `google.measurement.update` | `{customerId, consentMode?, enhancedConversions?}` | enhanced conversions requires customer data terms → `CUSTOMER_DATA_TERMS` |

### 3.2 Budgets & bid strategies

| Command | Payload | Validation / errors |
|---|---|---|
| `google.budget.create` | `{customerId, name, amount, shared: true}` (shared budgets; campaign budgets are created inline) | amount ≥ $0.01, 2 decimals (`BUDGET_TOO_SMALL`, `BUDGET_NOT_MULTIPLE`, `BUDGET_TOO_LARGE`); duplicate shared name → `BUDGET_DUPLICATE_NAME`; >11,000 → `ACCOUNT_LIMIT` |
| `google.budget.update` | `{budgetId, amount?, totalAmount?, name?}` | period immutable (`TOTAL_BUDGET_TYPE_IMMUTABLE`); total < spent → `TOTAL_BUDGET_BELOW_SPEND`. Delivery recalculates monthly limit (mid-month rule) |
| `google.budget.remove` | `{budgetId}` | in use → `BUDGET_IN_USE` |
| `google.bidStrategy.create` | `{customerId, name, settings}` | type must be portfolio-capable; targets in `BID_LIMITS`; duplicate → `BID_STRATEGY_DUPLICATE_NAME` |
| `google.bidStrategy.update` | `{strategyId, name?, targetCpa?, targetRoas?, maxCpcBidLimit?, minCpcBidLimit?, targetImpressionShare?}` | type immutable → `BID_STRATEGY_TYPE_IMMUTABLE` |
| `google.bidStrategy.remove` | `{strategyId}` | in use → `BID_STRATEGY_IN_USE` |
| `google.campaign.setBidding` | `{campaignId, bidding: {type, targetCpa?, targetRoas?, ..., portfolioId?}}` | allowed per `allowedBidStrategies(type, subtype)` → `BID_STRATEGY_NOT_SUPPORTED`; ECPC → `ENHANCED_CPC_REMOVED`; total budget restrictions (`TOTAL_BUDGET.bidStrategies`); triggers learning (`LEARNING_NEW`) when strategy type changes |

### 3.3 Campaigns

`google.campaign.create` mirrors "Publish campaign": one atomic command with nested children.

```ts
{
  customerId, type, subtype?, objective, name, status?: "ENABLED"|"PAUSED" (default ENABLED), draft?: boolean,
  conversionGoals?: {useAccountDefault, goals?, customGoalId?, customerAcquisition?},
  budget: {amount} | {totalAmount, /* requires endDate */} | {budgetId /* shared */},
  bidding: {type, targetCpa?, targetRoas?, targetImpressionShare?, maxCpcBidLimit?, targetCpm?, targetCpv?, targetCpc?, portfolioId?},
  startDate?, endDate?,
  networkSettings?, geoTargetTypeSetting?,
  locations?: Array<{geoTargetConstantId} | {proximity}>, excludedLocations?, languages?: number[],
  adSchedule?: Array<{dayOfWeek, startHour, startMinute, endHour, endMinute, bidModifier?}>, deviceModifiers?,
  trackingTemplate?, finalUrlSuffix?, customParameters?,
  search?: Partial<GoogleSearchSettings>, performanceMax?: Partial<...>, demandGen?, shopping?, video?, app?,
  adGroups?: Array<AdGroupCreate & {keywords?, negativeKeywords?, ads?, audiences?, demographics?}>,
  assetGroups?: AssetGroupCreate[],
  assets?: Array<{assetId} | {data}> // campaign-level assets (sitelinks, callouts, ...)
  negativeKeywords?, negativeKeywordListIds?, brandExclusionListIds?
}
```

Validation (in this order, first error wins, `field` set):
1. Customer writable; type `creatable` (`CAMPAIGN_TYPE_NOT_CREATABLE`); objective allows type.
2. Name 1–256, unique among non-removed campaigns (`CAMPAIGN_DUPLICATE_NAME`); limits (10,000; PMax 100; drafts 25).
3. Dates: start ≥ today (`DATE_IN_PAST`), end > start (`END_BEFORE_START`).
4. Budget: amounts; total budget only for `TOTAL_BUDGET.campaignTypes`, 3–90 days, end date required; shared budget only
   for `SHARED_BUDGETS.campaignTypes`.
5. Bidding as `google.campaign.setBidding`; Smart Bidding without any primary conversion action is **allowed** (Google
   lets you) but delivery marks it `MISCONFIGURED_CONVERSION_TYPES`.
6. Type rules: Shopping requires linked Merchant Center (`MISSING_SHOPPING_SETTING`, `MERCHANT_NOT_LINKED`); Demand Gen
   `networkSettings.targetContentNetwork=false` → `DEMAND_GEN_DISPLAY_CAMPAIGN_LEVEL`; App rejects adSchedule
   (`APP_SCHEDULE_NOT_ALLOWED`); AI Max FUE without text customization (`AI_MAX_REQUIRES_TEXT_CUSTOMIZATION`), URL
   exclusions without FUE (`AI_MAX_URL_EXCLUSIONS_REQUIRE_EXPANSION`); PMax ad groups → `AD_GROUPS_NOT_ALLOWED`.
7. Children validated with the same rules as their own commands; any error rejects the whole publish with the child path
   in `field` (e.g. `adGroups.0.ads.0.headlines.2.text`).

Effects: creates budget (implicit unless shared), campaign with `defaultTypeSettings()` merged with payload,
`serving = defaultCampaignServing()` with `bidStrategy.status = "LEARNING_NEW"` for automated strategies, criteria,
children, assets; ads/assets get `pendingPolicy(now)` + pre-decided outcome; Ad Strength computed via `rsaAdStrength()` /
`pmaxAdStrength()`; notifications only for failures. Returns `{id, budgetId, adGroupIds, adIds, assetGroupIds}`.

| Command | Payload | Notes |
|---|---|---|
| `google.campaign.update` | `{campaignId, name?, startDate?, endDate?, networkSettings?, geoTargetTypeSetting?, trackingTemplate?, finalUrlSuffix?, customParameters?, frequencyCaps?, inventoryType?, adRotation?, conversionGoals?, search?, performanceMax?, demandGen?, shopping?, video?, app?}` | `type`/`subtype` immutable (`CAMPAIGN_TYPE_IMMUTABLE`); start date immutable once started; removed → `CAMPAIGN_REMOVED_IMMUTABLE`; experiment trial locked; goal change → learning `LEARNING_CONVERSION_TYPE_CHANGE` |
| `google.campaign.setStatus` | `{ids, status: ENABLED/PAUSED}` | re-enable after a pause triggers learning if paused >7 days (sim) |
| `google.campaign.remove` | `{ids}` | irreversible (Google has no un-remove) |
| `google.campaign.copy` | `{campaignId, name?, status?: PAUSED}` | deep copy incl. children ("Copy" + "Paste"); new ids; stats not copied |
| `google.campaign.setTargeting` | `{campaignId, locations?, excludedLocations?, languages?, deviceModifiers?, adSchedule?, audiences?, demographics?, placements?, topics?}` | replace-set semantics per provided key; schedule overlap / >6 per day errors; bid modifier ranges (`BID_ADJUSTMENTS`) |
| `google.campaign.setSharedSets` | `{campaignId, add?: ids, remove?: ids}` | list type must fit campaign (`SHARED_SET_TYPE_MISMATCH`) |
| `google.label.create` / `.update` / `.remove` / `.apply` | `{customerId, name, backgroundColor, description}` / `{entity, ids, labelId, remove?}` | ≤50 labels per entity |

### 3.4 Ad groups, keywords, negatives

| Command | Payload | Notes |
|---|---|---|
| `google.adGroup.create` | `{campaignId, name, type?, cpcBid?, cpmBid?, cpvBid?, targetCpa?, targetRoas?, adRotation?, audienceTargetingMode?, optimizedTargeting?, aiMax?, demandGen?, keywords?, ads?}` | PMax → `AD_GROUPS_NOT_ALLOWED`; type must match campaign (`AD_GROUP_TYPE_NOT_ALLOWED`); unique name per campaign; ad-group targets need Smart Bidding; Demand Gen requires ≥1 channel (`DEMAND_GEN_NO_CHANNEL`); composition change → learning |
| `google.adGroup.update` / `.setStatus` / `.remove` | | |
| `google.keyword.add` | `{adGroupId, keywords: Array<{text, matchType?, cpcBid?, finalUrl?}> }` or `{adGroupId, text: "multi-line notation"}` + `partialFailure?` | `validateKeywordText()`; duplicate text+match in ad group → `KEYWORD_DUPLICATE`; not for Shopping/PMax/DG/App (`KEYWORDS_NOT_ALLOWED`); keyword policy (trademark, prohibited) → `KEYWORD_POLICY` (exemptible: pass `exemptPolicyTopics`); conflict with negatives returns a warning in data |
| `google.keyword.update` | `{criterionId, cpcBid?, finalUrls?, trackingTemplate?}` | text & match type immutable (`IMMUTABLE_FIELD`) — the UI edits match type by removing + adding |
| `google.keyword.setStatus` / `.remove` | `{ids, status}` | |
| `google.negativeKeyword.add` | `{level: AD_GROUP/CAMPAIGN/ACCOUNT, ownerId, keywords: [{text, matchType}]}` | limits: 10,000/campaign (1,000 Display/Video), 1,000 account; PMax campaign-level allowed |
| `google.negativeKeyword.remove` | `{ids}` | |
| `google.negativeKeywordList.create` | `{customerId, name, keywords}` | ≤20 lists, ≤5,000 each; unique name |
| `google.negativeKeywordList.update` | `{listId, name?, add?, remove?}` | |
| `google.negativeKeywordList.remove` | `{listId}` | detaches from campaigns |
| `google.searchTerm.addAsKeyword` | `{adGroupId, searchTerm, matchType}` | source `SEARCH_TERMS_REPORT` |
| `google.searchTerm.addAsNegative` | `{level, ownerId, searchTerm, matchType}` | |
| `google.brandList.create` / `.update` / `.remove` | `{customerId, name, brands: [{brandName, entityId?}]}` | shared set `BRAND_LIST` |
| `google.placementExclusionList.create` / `.update` / `.remove` | `{customerId, name, placements}` | ≤20 lists, ≤65,000 each |

### 3.5 Ads

| Command | Payload | Notes |
|---|---|---|
| `google.ad.create` | `{adGroupId, ad: {type, ...type fields, finalUrls, finalMobileUrls?, trackingTemplate?, finalUrlSuffix?}, exemptPolicyTopics?}` | per-type limits from `spec/ads.ts` (counts, char limits with `textLength`/`displayTextLength`, path rules, pins, image ratios/sizes); RSA >3 enabled → `RSA_LIMIT`; ETA → `EXPANDED_TEXT_AD_DEPRECATED`; type allowed by subtype (`AD_TYPE_NOT_ALLOWED`); editorial pre-checks (`EDITORIAL_RULES`) → `EXCESSIVE_CAPITALIZATION`, `EXCLAMATION_IN_HEADLINE`, `EXCESSIVE_PUNCTUATION`, `POLICY_FINDING` (exemptible ones pass with `exemptPolicyTopics`); URL must be http(s) (`MISSING_PROTOCOL`). Policy outcome pre-decided via `src/policy` `reviewAd`. Ad Strength computed. |
| `google.ad.update` | `{adId, ad: partial}` | creates a **new** ad (new id, `replacedAdId`), old ad → REMOVED; returns `{id}`; re-review |
| `google.ad.setStatus` / `.remove` | `{ids, status}` | |

### 3.6 Assets & Performance Max

| Command | Payload | Notes |
|---|---|---|
| `google.asset.create` | `{customerId, name?, data: GoogleAssetData, link?: {level, ownerId, fieldType}}` | per-type limits (`SITELINK_LIMITS`…); image checks (`IMAGE_SPECS`, `IMAGE_FILE_RULES`); dedupe text assets (reuse existing id) |
| `google.asset.update` | `{assetId, data}` | text of text assets immutable (create new); sitelinks/callouts editable → re-review |
| `google.asset.link` / `.unlink` / `.setLinkStatus` | `{assetId, level, ownerId, fieldType}` | type allowed for campaign type (`ASSET_TYPE_NOT_ALLOWED`); per-level max (`ASSET_TYPES[t].maxPerLevel`); one lead form per campaign |
| `google.asset.remove` | `{ids}` | removes links |
| `google.assetGroup.create` | `{campaignId, name, finalUrls, finalMobileUrls?, path1?, path2?, assets: {headlines[], longHeadlines[], descriptions[], businessName, callToAction?, images: [{assetId? , image?, fieldType}], logos, videos}, searchThemes?, audienceId?, listingGroups?}` | `ASSET_GROUP_*` errors in the order Google reports them (headlines, long headlines, descriptions, business name, landscape image, square image, logo); feed-only allowed if merchant linked; ≤100 per campaign; unique name |
| `google.assetGroup.update` | `{assetGroupId, name?, finalUrls?, paths?, addAssets?, removeAssetLinkIds?}` | recompute Ad Strength; re-review changed assets |
| `google.assetGroup.setStatus` / `.remove` | | |
| `google.assetGroup.setSearchThemes` | `{assetGroupId, themes: string[]}` | ≤50, ≤80 chars (`SEARCH_THEME_LIMIT`) |
| `google.assetGroup.setAudienceSignal` | `{assetGroupId, audienceId: string | null}` | |
| `google.listingGroup.setTree` | `{ownerKind, ownerId, tree: {dimension?, type, cpcBid?, children?}}` | "Everything else" required per subdivision, same dimension per level, depth ≤7 (`LISTING_GROUP_*`) |

### 3.7 Audiences

| Command | Payload | Notes |
|---|---|---|
| `google.audience.create` / `.update` / `.remove` | `{customerId, name, description?, userListIds?, customSegmentIds?, googleSegmentIds?, demographics?, excludedUserListIds?}` | segment ids from `AUDIENCE_SEGMENTS` |
| `google.userList.create` | `{customerId, name, type, rule?, lookalike?, membershipLifeSpanDays?}` | ≤540 days (`MEMBERSHIP_DURATION`); unique name; CRM needs terms + eligibility (`CUSTOMER_DATA_TERMS`, `CUSTOMER_MATCH_NOT_ELIGIBLE`) |
| `google.userList.upload` | `{userListId, records, keyType}` | match rate drawn from `USER_LIST_RULES.matchRateRange` via ctx.rng; sizes populate over ~6–48h (delivery) |
| `google.customSegment.create` / `.update` / `.remove` | `{customerId, name, type, members}` | |
| `google.adGroup.setAudiences` | `{adGroupId | campaignId, segments: [{segmentType, segmentId, bidModifier?}], excluded?, mode: OBSERVATION/TARGETING}` | |
| `google.adGroup.setDemographics` | `{adGroupId, ageRanges?, genders?, parentalStatuses?, incomeRanges?, excluded?}` | |
| `google.adGroup.setContent` | `{adGroupId, placements?, topics?, contentKeywords?, youtubeChannels?, youtubeVideos?}` | Display / Video |

### 3.8 Conversions & goals

| Command | Payload | Notes |
|---|---|---|
| `google.conversionAction.create` | `{customerId, name, category, source, primaryForGoal?, countingType?, value?, clickThroughLookbackWindowDays?, viewThroughLookbackWindowDays?, engagedViewLookbackWindowDays?, attributionModel?, enhancedConversions?, phoneCallDurationSeconds?}` | windows per `CONVERSION_DEFAULTS` (`CONVERSION_WINDOW`); unique name; website sources need the tag (allowed but status Unverified until tag installed); generates `tagSnippetLabel`; adds goal to account defaults if first in category (Google does) |
| `google.conversionAction.update` / `.remove` | | goal/primary change → learning `LEARNING_CONVERSION_TYPE_CHANGE` for affected Smart Bidding campaigns |
| `google.conversionGoal.setAccountDefault` | `{customerId, goals: [{category, origin, biddable}]}` | |
| `google.customGoal.create` / `.update` / `.remove` | `{customerId, name, conversionActionIds}` | |
| `google.conversions.upload` | `{customerId, conversionActionId, rows: [{date, campaignId?, conversions, value}]}` | offline import: delivery attributes to clicks within window |

### 3.9 Merchant Center (simulated)

| Command | Payload | Notes |
|---|---|---|
| `google.merchant.account.create` | `{name, businessName, website, countries?}` | returns merchant id |
| `google.merchant.website.verifyAndClaim` | `{merchantId}` | |
| `google.merchant.businessInfo.update` | `{merchantId, shippingConfigured?, returnPolicyConfigured?, phoneVerified?}` | resolves account issues |
| `google.merchant.link.request` | `{merchantId, customerId}` | adds `pendingLinkCustomerIds` + Google Ads alert |
| `google.merchant.link.accept` / `.remove` | `{customerId, merchantId}` | updates `customer.links.merchantCenterIds` |
| `google.merchant.dataSource.create` / `.update` / `.remove` / `.fetchNow` | `{merchantId, name, type, input, feedLabel, contentLanguage, countries, fetchSchedule?}` | |
| `google.merchant.product.insert` | `{merchantId, dataSourceId, products: Product[]}` | attribute validation (`PRODUCT_ATTRIBUTES`) → insert as PROCESSING with issues pre-computed from data (missing gtin, image too small...) |
| `google.merchant.product.update` / `.delete` | | refreshes expiry |
| `google.merchant.product.importFromBrand` | `{merchantId, dataSourceId}` | builds products from the brand's catalog (market team) for quick starts |
| `google.merchant.requestReview` | `{merchantId}` | cooldown → `MC_REVIEW_COOLDOWN` |

### 3.10 Experiments, recommendations, policy, Keyword Planner

| Command | Payload | Notes |
|---|---|---|
| `google.experiment.create` | `{customerId, type, name, description?, baseCampaignId, trafficSplitPercent?, splitType?, syncEnabled?, startDate, endDate?, goals?, adVariation?, arms?}` | base can't use shared budget (`EXPERIMENT_CAMPAIGN_IN_USE`); creates trial campaign copy (`experiment.role="TRIAL"`), status SETUP → SCHEDULED |
| `google.experiment.updateTrial` | `{experimentId, campaignUpdate}` | edit trial settings (bidding, AI Max, landing pages…) |
| `google.experiment.schedule` / `.end` | | |
| `google.experiment.apply` | `{experimentId, mode: "APPLY_TO_ORIGINAL" | "CONVERT_TO_NEW"}` | PROMOTED / GRADUATED |
| `google.experiment.remove` | | |
| `google.recommendation.apply` | `{ids, overrides?}` | must be ACTIVE (`RECOMMENDATION_NOT_ACTIVE`); performs the underlying mutation through the same internal helpers, `recordChange` clientType `GOOGLE_ADS_RECOMMENDATIONS` |
| `google.recommendation.dismiss` | `{ids}` or `{customerId, type}` ("Dismiss all") | |
| `google.recommendation.setAutoApply` | `{customerId, types}` | only `autoApplyEligible` types |
| `google.policy.appeal` | `{entity: "ad"|"asset"|"keyword"|"assetGroup", ids, reason}` | pre-decides outcome with `POLICY_MANAGER` probabilities |
| `google.keywordPlan.create` / `.update` / `.remove` | `{customerId, name, keywords, negatives, locations, languages, network, bidStrategy, forecastStart/End}` | |
| `google.keywordPlan.createCampaign` | `{planId, budget, ...}` | creates a Search campaign from the plan (same validation as campaign.create) |
| `google.changeHistory.undo` *(optional)* | `{changeEventId}` | only for simple field updates; records a new event |

---

## 4. Query catalog

All queries are pure (`(state, params) => data`), take `customerId`, and respect `state.settings.reportingDelay`
via `filterStats(..., {respectDelay})`.

### 4.1 Commands team (entity reads, `googleCommandQueries`)

`google.customer.get`, `google.customers.list`, `google.campaigns.list` (attributes + derived status, filters: status
filter, type, label, name contains), `google.campaign.get` (full detail incl. criteria, assets, shared sets),
`google.adGroups.list`, `google.ads.list`, `google.ad.get`, `google.keywords.list` (attributes: text, match type, status,
max CPC, final URL, QS fields as stored), `google.negativeKeywords.list`, `google.sharedSets.list`
(lists with members + applied campaigns), `google.budgets.list`, `google.bidStrategies.list`, `google.assets.list`
(library + links), `google.assetGroups.list`, `google.assetGroup.get` (assets, signals, listing tree),
`google.audiences.list`, `google.userLists.list`, `google.customSegments.list`, `google.audienceSegments.browse`
(spec taxonomy search), `google.conversionActions.list`, `google.goals.summary`, `google.labels.list`,
`google.experiments.list`, `google.billing.summary`, `google.billing.transactions`, `google.access.list`,
`google.changeHistory` (filters: date range, campaign, resource type, client type; newest first),
`google.policy.issues` (Policy manager), `google.status.explain` (`{entity, id}` → status label, reasons, explanations
from `spec/statuses.ts`), `google.adStrength.preview` (`{ad | assetGroupCounts, keywords}` → rating + action items; lets
editors show the live meter), `google.ad.preview` (rendered text combinations), `google.alerts.list`,
`google.merchant.account.get`, `google.merchant.products.list` (status filters, needs-attention grouping by issue),
`google.merchant.product.get`, `google.merchant.dataSources.list`, `google.keywordPlans.list`.

### 4.2 Delivery team (reporting, `googleQueries` in `google/reporting/`)

| Query | Params | Returns |
|---|---|---|
| `google.report` | `{customerId, level: account/campaign/adGroup/ad/assetGroup/keyword/product/asset/placement/audience/demographic/landingPage/location/adSchedule/device, ids?, campaignIds?, adGroupIds?, dateRange: {preset} | {from,to}, compare?, segments?: string[] (≤2), columns?: string[], filters?, sort?, limit?}` | rows `{entity attrs, metrics, derived columns}` + totals row + `dataFreshness` |
| `google.timeseries` | same + `metrics: string[]` (≤4), `granularity` | chart points (Overview & table charts) |
| `google.overview` | `{customerId, dateRange}` | Overview cards: summary metrics, biggest changes, top campaigns, search terms, devices, recommendations teaser, optimization score |
| `google.searchTerms` | `{customerId, campaignId?, adGroupId?, dateRange, includeOther?}` | search term rows with match type, added/excluded, source, keyword |
| `google.auctionInsights` | `{customerId, campaignId?, adGroupId?, keywordIds?, dateRange, segment?}` | competitor rows (`GOOGLE_AUCTION_INSIGHT_METRICS`) incl. "You" |
| `google.channelPerformance` | `{campaignId, dateRange}` | PMax channel rows |
| `google.keywordPlanner.ideas` | `{customerId, seeds?: string[], url?, geoTargetConstantIds?, languageConstantIds?, network?, filters?}` | idea rows (`KEYWORD_PLANNER.ideaColumns`), volumes rounded / ranged by account spend |
| `google.keywordPlanner.historicalMetrics` | `{keywords: [{text, matchType}], …}` | monthly volumes (12–24 months) |
| `google.keywordPlanner.forecast` | `{planId}` or inline plan | forecast metrics per keyword/ad group + bid curve points |
| `google.recommendations.list` | `{customerId, campaignId?, category?}` | active recs with spec copy, impact, uplift |
| `google.optimizationScore` | `{customerId, campaignId?}` | score + per-category uplift breakdown |
| `google.experiment.results` | `{experimentId}` | per-goal relative change, CI, significance |
| `google.budget.pacing` | `{customerId, budgetIds?}` | spent today/month vs daily/monthly limits, projected month spend, limited days |
| `google.adPreview` | `{customerId, query, geoTargetConstantId?, device?, language?}` | Ad Preview and Diagnosis: whether your ad shows for the query and why not (no keyword match, negative, low Ad Rank, budget, schedule, location, disapproved) |
| `google.landingPages` | `{customerId, dateRange}` | landing page rows incl. AI Max/PMax "Selected by" |

---

## 5. Delivery & auction model (google-delivery team)

`googleTick(draft, ctx, window)` runs every simulated hour. Keep it cheap (aggregate by query cluster, not per search).
Deterministic: only `ctx.rng` (fork by stable keys like `campaignId:date:hour`) and `window.from`.

1. **Gating.** For each ENABLED, non-draft campaign in flight with a writable customer: skip if `spendableBudget(account)`
   is 0, outside ad schedule, budget/monthly/total limit reached, chaos incidents, Merchant Center suspension, all ads
   disapproved/under review. Write `serving.blockers`.
2. **Demand.** Hourly query volume per brand keyword cluster from the market team's brand/keyword data (seasonality,
   day-of-week, hour-of-day curves, device mix ~65% mobile for search, geo weights from `GEO_TARGETS.populationWeight`,
   language). Respect location option (presence vs interest), languages, devices (−100%).
3. **Matching.** Map queries to keywords: exact (same meaning / close variants), phrase (contains meaning), broad
   (related, incl. queries without the terms); negatives exact-token rules without close variants (ad group, campaign,
   lists, account). AI Max search term matching adds keywordless matches from landing pages/assets; PMax covers queries
   not won by an identical exact-match Search keyword (`PMAX_CONTROLS.auctionPriority`). Write `searchTerm` grain rows
   with search term match type and source.
4. **Auction.** Per query cluster: competitors (seeded per vertical; ≤8 named domains for auction insights) with bids and
   quality. Auction-time quality from expected CTR (ad text vs query, Ad Strength, assets), ad relevance (keyword ↔ ad
   text/headline coverage) and landing page experience (brand site quality). Ad Rank = bid × quality × context, vs
   thresholds (`AD_RANK`). Smart Bidding sets auction bids from predicted conversion rate × target (tCPA/tROAS) or
   to maximise within budget; Maximize clicks maximises clicks within budget; tIS aims for the location share; Manual CPC
   uses keyword/ad group bids with bid modifiers. CPC = next Ad Rank / your quality + $0.01 ≤ max CPC.
   Positions → top / abs. top impressions; lost IS (budget vs rank) accounting into the `search_*` metric keys.
5. **Pacing.** Daily target from budget with demand-led pacing (spend more on high-demand days), never > 2x daily,
   never above the monthly limit (`monthlyChargeLimit`, mid-month rule), total budgets spread over flight. Spend via
   `chargeAccount(account, amount)` only after checking `spendableBudget`. Update `budget.serving`,
   `campaign.serving.limitedByBudget`, `searchLostIsBudget`, budget recommendations.
6. **Clicks → conversions.** CTR by position/quality/device; CVR from brand AOV/vertical, landing page, audience;
   conversion value from AOV with variance; attribute to click date with lag (`CONVERSION_LAG`, `availableAt`),
   primary vs secondary actions (Conversions vs All conv.), counting one/every, windows, enhanced conversions & consent
   mode recovery shares, view-through for video/display/DG, new vs returning customers (NCA).
7. **Learning & bid strategy status.** On triggers (`LEARNING.triggers`) set `LEARNING_*` with `learningEndsAt` ≤ 7 days;
   during learning add volatility (CPA ±30%). Limited by data when < 15 conv/30d, Misconfigured with no primary
   conversion action or Maximize* on shared budget, Limited by bid limits/inventory/budget.
8. **Other channels.** PMax: split spend across channels by asset coverage (videos → YouTube, feed → Shopping), write
   `channel` grain rows. Display/DG/Video: CPM/CPV auctions on audience reach, frequency caps, views & quartiles,
   placements rows. Shopping: per-product auctions from Merchant Center products (approved only; price
   competitiveness, GTIN demotion), product grain rows, campaign priority.
9. **Quality Score.** Daily per keyword with ≥ `QUALITY_SCORE.minImpressionsForScore` exact-match impressions: component
   ratings vs competitor baseline → `qualityScoreFromComponents()`; bid estimates (first page, top of page, first position);
   keyword `servingStatus` (below first page bid, low search volume, rarely shown, low-activity pause after 13 months).
10. **Reviews & processing.** Apply `policy.pendingOutcome` at `reviewCompletesAt` (notify on disapproval:
    "Your ad was disapproved" with policy name); resolve appeals; Merchant Center processing/review (`MERCHANT_TIMING`),
    product expiry, account issues/suspensions; tag detection; user list sizes; advertiser verification requests.
11. **Daily jobs (dayStart).** Recommendations generation/expiry (`RECOMMENDATION_TYPES`, uplifts, auto-apply),
    optimization score (campaign + spend-weighted account), billing (automatic payments at threshold: record
    `GoogleBillingTransaction`, raise threshold ladder; manual payments stop at 0; `billing.issue` from chaos
    `billing_hold`), alerts + `ctx.notify` (budget limited, learning, disapprovals, payment declined, conversion tracking
    inactive, Merchant Center issues), experiment results (CI on daily arm metrics).
12. **Stats writing.** Per `StatRow conventions` above: today's rows updated incrementally per hour (find & add), caps
    from `SIM_LIMITS`, roll-ups for long tails. Target < 3 MB JSON for a busy 90-day account **at rest**: persist with
    `packState()` / `unpackState()` (core/pack.ts, lossless dictionary encoding of `stats`, ~2.7x smaller). A busy
    90-day account (6 Meta campaigns x 5 ads, 6 Search campaigns x 3 ad groups x 20 keywords) is ~2.9 MB packed vs
    ~7.8 MB plain (regression test in `core/pack.test.ts`). Meta ad/day rows are the biggest remaining slice. Resolved recommendations are capped (expired after 7 days,
    applied/dismissed after 60, at most 60 per customer).
13. **Search CTR calibration (open).** At typical budgets Max conversions shades bids down to
    `SMART_BIDDING.convLambdaFloor` (0.4), so budget-limited campaigns sit mostly in bottom-of-page slots: Impr. (Top) %
    ~10-30% and CTR ~1.5-2% against 5-7% benchmarks. Measured 2026-11-30 at $150/day: a floor of 1.2 gives top 67-75% and
    CTR 3.0-4.2%, with ecommerce CPC on benchmark (local services and B2B CPCs follow their Keyword Planner bids, which
    are well above cross-vertical averages). Raising it requires re-tuning the `google-limited-by-budget-vs-bids` and
    `google-tcpa-too-aggressive` scenarios.

---

## 6. UI route map & ownership (google ui-manage vs google ui-create)

All routes live under `apps/web/src/app/(sim)/google/**` (URL `/google/...`), following the section structure of `ads.google.com/aw/...`.
Query params mirror Google's: `?ocid=<customerId>&campaignId=…&adGroupId=…` (scope), `&range=LAST_30_DAYS`.
The authoritative list with owners is `GOOGLE_ROUTES` in `packages/engine/src/google/spec/navigation.ts`
(unit-tested for uniqueness). **No route or folder has two owners.**

### google ui-manage owns

- `apps/web/src/app/(sim)/google/layout.tsx` (thin wrapper only: "simulated" label, footer "Not affiliated with Meta or
  Google.", no nav, because Merchant Center renders under it too), `apps/web/src/app/(sim)/google/page.tsx` (`/google`
  redirects to `/google/aw/overview` or account picker) and `apps/web/src/app/(sim)/google/aw/layout.tsx`: the Google
  Ads (simulated) **navigation shell**:
  top bar (account picker, search, help, notifications bell, "Google Ads (simulated)" label), left nav from `NAV_SECTIONS`
  / `navTree()` / `CREATE_MENU` (Create menu links into ui-create routes), scope picker, date range picker, chaos `ui_*`
  glitches inside Google surfaces.
- Routes: `/google/aw/overview`, `/recommendations`, `/insights`, `/reporteditor`, `/auctioninsights`, `/changehistory`,
  `/campaigns`, `/adgroups`, `/ads`, `/assetgroups`, `/products`, `/productgroups`, `/assets`, `/landingpages`,
  `/keywords`, `/keywords/negative`, `/searchterms`, `/audiences`, `/demographics`, `/placements`, `/locations`,
  `/adschedule`, `/devices`, `/channels`, `/notifications`, `/adpreview`.
- All **reporting tables** (columns picker with `COLUMNS`/`COLUMN_PRESETS`, segments, filters, status filters, totals,
  inline status/budget/bid edits dispatching commands, bulk actions, download CSV), **charts**, search terms (add as
  keyword/negative), auction insights, recommendations (apply/dismiss/auto-apply), change history, notifications/alerts.
- Opens `<GoogleEditPanel entity id onClose/>` (from ui-create) for row edits; links to ui-create pages for creation.
- Component folders: `apps/web/src/components/google/manage/**`, `components/google/shell/**`,
  `components/google/tables/**`, `components/google/charts/**`.

### google ui-create owns

- `apps/web/src/components/google/create/edit-panel.tsx` — **props contract is fixed**:
  `GoogleEditPanelProps { entity: "campaign" | "adGroup" | "ad" | "keyword" | "assetGroup"; id: string; onClose(): void }`.
- Routes: `/google/aw/campaigns/new` (wizard for **every** campaign type and subtype, driven by
  `CAMPAIGN_TYPES[type].creationSteps`, drafts), `/google/aw/settings` (campaign settings editor), `/adgroups/new`,
  `/ads/new`, `/ads/edit` (RSA editor with live Ad Strength via `google.adStrength.preview`, pins, preview; RDA, Demand Gen,
  video, app editors), `/assetgroups/new`, `/assetgroups/edit` (PMax asset group editor: assets, search themes,
  audience signal, listing groups), `/assets/new` (all asset type editors), `/keywords/new`, `/experiments`,
  `/experiments/new`, `/goals`, `/conversions`, `/conversions/new`, `/conversions/detail`, `/conversions/settings`,
  `/conversions/customgoals`, `/googletag`, `/keywordplanner` (+ `/ideas`, `/forecast`, `/plans`), `/audiencemanager`,
  `/bidstrategies`, `/sharedbudgets`, `/exclusionlists`, `/brandlists`, `/assetlibrary`, `/labels`,
  `/contentsuitability`, `/policymanager`, `/datamanager`, `/billing/*` (summary, transactions, documents, settings,
  promotions, verification), `/accountsettings`, `/accountaccess`, `/linkedaccounts`, `/onboarding`, and all of
  `/google/merchant/**` (Merchant Center (simulated): overview, products, needs attention, product detail, promotions,
  performance, data sources, business info, shipping and returns, apps and services; Merchant Center has its own shell
  `apps/web/src/app/(sim)/google/merchant/layout.tsx`, owned by ui-create).
- Component folders: `components/google/create/**`, `components/google/editors/**`, `components/google/merchant/**`,
  `components/google/planner/**`.

Shared primitives (`components/ui/**`) belong to the shell team; if both Google teams need a Google-styled primitive
(e.g. status dot, money input), ui-manage puts it in `components/google/shell/` and ui-create imports it (read-only).

---

## 7. Open questions / verify list

Resolved 2026-11-30 (verified 2026-11-30 against the pages linked). Each item says what the sim should do; values live in `packages/engine/src/google/spec/`, owned by google-spec.

- **AI Max default for new Search campaigns. Resolved: on in the UI, off-ish in the API.** The Help Center says "New Search campaigns have the AI Max feature turned on by default", with "Text customization" and "Final URL expansion" enabled by default ([Optimize Google Ads with AI Max for Search campaigns](https://support.google.com/google-ads/answer/15909989)). The API guide says enabling AI Max through the API turns on search term matching only, with `TEXT_ASSET_AUTOMATION` and `FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION` defaulting to `OPTED_OUT` ([AI Max for Search campaigns, Google Ads API](https://developers.google.com/google-ads/api/docs/campaigns/ai-max-for-search-campaigns)). Sim rule: the UI wizard starts with AI Max, text customization and final URL expansion on; the REST/MCP command defaults match the API (search term matching only).
- **Demand Gen budget guidance. Resolved: Google's pages disagree; 20x is the newest troubleshooting figure.** The API guide says at least 15x the expected target CPA ([Create a Demand Gen campaign, API](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)); the SA360 guide also says 15x ([SA360](https://support.google.com/sa360/answer/14338021)); the Google Ads low-budget troubleshooter says at least 20x the average target CPA for conversion bidding and 20x for value bidding ([Fix Demand Gen campaigns not running or low traffic: Low budget](https://support.google.com/google-ads/answer/14718973)); the YouTube "Performance Four" guide says 10x ([support 14693848](https://support.google.com/google-ads/answer/14693848)). Sim rule: keep the creation-time recommendation at 15x (the API and creation guidance) and use 20x for the "Limited by budget" / low-budget diagnosis, citing the troubleshooter.
- **Demand Gen Target CPC. Resolved: not available.** Supported strategies are Maximize clicks, Target CPA, Maximize conversions and Target ROAS (plus value variants); Target CPC is not listed ([API guide](https://developers.google.com/google-ads/api/docs/demand-gen/create-campaign)).
- **Demand Gen asset counts. Resolved, and the sim already matches.** Multi-asset ads: 1-5 headlines (40 characters in the Help Center; display width 30 in the API), 1-5 descriptions (display width 90), up to 20 marketing images combined, 1-5 square logos ([DemandGenMultiAssetAdInfo](https://developers.google.com/google-ads/api/reference/rpc/v22/DemandGenMultiAssetAdInfo), [image asset specs](https://support.google.com/google-ads/answer/17140672)). File specs: logo 1:1, at least 144x144, 150 KB max; images 1:1, 1.91:1, 4:5, 9:16, 5 MB max; videos at least 5 seconds ([asset specs](https://support.google.com/google-ads/answer/13704860)).
- **Display to Demand Gen. Resolved: no official cut-off date.** Google's page lists "New Google Display Ads campaigns can only be created within Demand Gen" and automatic migration of remaining campaigns as "Coming later" with no date; the only dated step is the phased migration tool from June 2026 ([Google Display Ads campaigns have a new home in Demand Gen](https://support.google.com/google-ads/answer/17051545)). "Early 2027" comes from industry press (Search Engine Land), not Google. Upgrades can't be reverted. From the week of December 1, 2026, Demand Gen's campaign-level Display opt-out goes away: `target_content_network` defaults to true, setting it to false fails with `OPERATION_NOT_PERMITTED_FOR_CONTEXT`, and Display is controlled only per ad group ([Ads Developer Blog, 2026-11-09](https://developers.google.com/ads/blog/posts/2026/11/display-targeting-changes-in-demand-gen)). Sim rule: keep Display creatable with the migration notice, and don't enforce any cut-off until Google announces a date.
- **Sim-coined API error enums. Stays open by design.** Codes marked `enumVerified: false` in `spec/errors.ts` are kept because Google's error reference lists categories, not every message; check them against the [API error reference](https://developers.google.com/google-ads/api/reference/rpc/latest/ErrorCode) when touching that file. New confirmed code from this pass: `OPERATION_NOT_PERMITTED_FOR_CONTEXT` for a Demand Gen `target_content_network=false`.
- **Ad Strength and Quality Score weights. Unverifiable by design.** Google publishes the inputs (expected CTR, ad relevance, landing page experience; asset count, uniqueness and keyword use for Ad Strength) but not the weights, so these stay documented sim models.
- **Geo and language constants. Stays a documented subset.** The sim carries a US-centric subset; extend it from the Google Ads API geotargets CSV ([geotargets](https://developers.google.com/google-ads/api/data/geotargets)) when new markets are added.
