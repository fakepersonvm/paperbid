# Meta Ads (simulated): platform spec and team contract

Owner: **meta-spec** (stage 1). Last researched and verified: **2026-11-29**.

This document has two jobs:

1. **Research.** What Meta Ads Manager looks like and how it behaves today (late 2026), with sources.
2. **Contract.** It tells the four stage-2 teams what to build: the commands team, the delivery team, ui-manage and ui-create. It covers the command and query catalogs, the delivery model, the route map and an exact ownership split.

The engine side of the contract is code, and code wins over this doc if they disagree:

| File | What it is |
|---|---|
| `packages/engine/src/meta/types.ts` | Full `MetaState` entity model, with writer tags `[C]` commands, `[D]` delivery and `[S]` shared helpers. **Frozen for stage 2.** |
| `packages/engine/src/meta/spec/*.ts` | Platform constants, each with a source URL and verified date. |
| `packages/engine/src/meta/model.ts` | Shared helpers: ids, errors, getters, drafts, defaults, account bootstrap, budget resolution, Advantage+ state, significant edits, Delivery-column status, attribution sums, targeting search, formatting. |
| `packages/engine/src/meta/index.ts` | `metaSystem` wiring. It also re-exports `model.ts`, all types and `metaSpec` (the spec namespace). |
| `packages/engine/src/meta/commands/index.ts` | Stub. Exports `metaCommands: CommandDef[]` and `metaCommandQueries: QueryDef[]`. Commands team. |
| `packages/engine/src/meta/delivery/index.ts` | Stub. Exports `metaTick(draft, ctx, window)`. Delivery team. |
| `packages/engine/src/meta/reporting/index.ts` | Stub. Exports `metaQueries: QueryDef[]`. Delivery team. |

> If a stage-2 team needs a field that isn't in `types.ts`, don't add it. Ask meta-spec / the integrator, or keep the data inside your own runtime object. Types were deliberately written generously so this shouldn't be needed.

---

## Part 1: Research (Meta Ads as of late 2026)

### 1.1 Structure and Ads Manager UI

- **Hierarchy.** Campaign (objective, special ad categories, Advantage+ campaign budget) > Ad set (conversion location, performance goal, budget/schedule if not at campaign level, audience, placements, attribution) > Ad (identity, format, media, text, destination, tracking).
- **Main view.** The main table view has three tabs (Campaigns / Ad sets / Ads), a date-range picker, the **Columns** preset menu, **Breakdown**, **Reports** (export) and **View charts**. Filters and search sit above the table. Rows have an on/off toggle, the name with hover actions (View charts, Edit, Duplicate, Pin), a **Delivery** column with a dot and status, plus **Actions/recommendations**. Selecting a campaign filters the Ad sets tab ("1 selected" chip).
- **Create flow.** The green **+ Create** button opens "Create new campaign" with a list of the 6 objectives. From 2025 the dialog includes the **Advantage+ campaign setup** toggle for Sales/App/Leads. The 2026 "Automation Unification" made the Advantage+ (automation-first) setup the default, with a toggle to switch to manual. Then come the full-page **edit view** and **side-panel editing**. The edit view has a left tree (campaign > ad set > ad), the form in the middle and the ad preview on the right.
- **Drafts.** Edits made in Ads Manager are saved as **drafts** automatically. Unpublished items show "In draft" / "Draft". A bottom bar shows "You have N unpublished edits" with **Discard drafts** and **Review and publish**, and a review dialog lists every change before publishing. The on/off toggle applies immediately. The Marketing API has no drafts: writes are live. (Ads Manager in-product behavior; Meta Business Help Center, "About drafts in Ads Manager".)
- **Delivery column statuses.** Active, Learning, Learning limited, Scheduled, Off, Campaign off, Ad set off, Ads off, No ads, In review, Processing, Rejected, With issues, Not delivering, Completed, Recently completed, Archived, Deleted, Error, plus account-level blocks (Account disabled, Account unsettled / payment failed, Account spending limit reached, Pending billing info). See `spec/statuses.ts`. (https://www.facebook.com/business/help/2224914561162373)
- **API effective_status.** ACTIVE, PAUSED, DELETED, ARCHIVED, PENDING_REVIEW, DISAPPROVED, PREAPPROVED, PENDING_BILLING_INFO, CAMPAIGN_PAUSED, ADSET_PAUSED, IN_PROCESS, WITH_ISSUES. (https://developers.facebook.com/docs/marketing-api/reference/adgroup)

### 1.2 Objectives (ODAX) and conversion locations

There are six objectives: Awareness, Traffic, Engagement, Leads, App promotion and Sales (`OUTCOME_*`). Each objective offers a set of conversion locations, and each location offers performance goals (`optimization_goal`). The full table, with UI labels and defaults (the first goal listed is the default), is in `spec/objectives.ts` `GOALS_BY_OBJECTIVE`. Highlights:

| Objective | Conversion locations | Example goals |
|---|---|---|
| Awareness | (none) | Maximize reach of ads, Maximize number of impressions, Maximize ad recall lift, ThruPlay, 2-second continuous video plays |
| Traffic | Website, App, Message destinations, Instagram or Facebook, Calls | Landing page views (default), Link clicks, Daily unique reach, Impressions, Instagram profile visits, Calls |
| Engagement | Message destinations, On your ad, Calls, Website, App, Facebook Page | Conversations, ThruPlay / Post engagement, Calls, Conversions, App events, Page likes |
| Leads | Website, Instant forms, Message destinations, Instant forms and Messenger, Website and instant forms, Calls, App | Conversions, Leads, Conversion leads, Calls |
| App promotion | App | App installs, App events, Value |
| Sales | Website, App, Website and app, Message destinations, Calls, Website and in-store | Conversions (default), Value, LPV, Link clicks, Reach, Impressions |

Sources: https://www.facebook.com/business/help/1438417719786914, https://www.facebook.com/business/help/416997652473726

### 1.3 Advantage+ (Sales / App / Leads)

- Legacy Advantage+ shopping (ASC) and Advantage+ app (AAC) campaigns were replaced by the unified **Advantage+ campaign experience**. Marketing API v25.0 blocked creating ASC/AAC, and v26.0 blocked editing them. Migration is "copy and migrate" or "migrate only", and migrated campaigns re-enter learning.
- **advantage_state** is read-only: `ADVANTAGE_PLUS_SALES` / `ADVANTAGE_PLUS_APP` / `ADVANTAGE_PLUS_LEADS` when all three levers are ENABLED, otherwise `DISABLED`. The levers:
  - **Budget:** Advantage+ campaign budget (formerly CBO) with a supported bid strategy.
  - **Audience:** Advantage+ audience on at least one ad set, or geo-only targeting, or relaxation enabled.
  - **Placements:** Advantage+ placements on every ad set (account-level exclusions are allowed).
- Implemented in `model.computeAdvantageState()`.
- Source: https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns.md and https://developers.facebook.com/blog/post/2026/02/13/asc-and-aac-deprecation-mapi-v25/

### 1.4 Budgets, scheduling and bidding

- **Advantage+ campaign budget vs ad set budgets.** When the campaign budget is on, budget and bid strategy live on the campaign and ad sets can have **ad set spend limits** (min/max). Otherwise each ad set has its own budget.
- **Daily vs lifetime.**
  - Daily budgets can spend **up to 75% more** on a given day, but no more than **7x the daily budget** in a calendar week (Sun-Sat).
  - Lifetime budgets need an end date and pace across the schedule.
  - Ad scheduling (dayparting) is available **only with lifetime budgets**.
  - You can't switch between daily and lifetime after publish.
- **Minimum daily budgets:** Meta publishes no fixed amounts: minimums vary by country, objective, bid strategy and currency ([203183363050448](https://www.facebook.com/business/help/203183363050448)), and the Marketing API returns them per ad account from `GET /act_<id>/minimum_budgets`, one row per currency with `min_daily_budget_imp`, `min_daily_budget_video_views`, `min_daily_budget_high_freq` and `min_daily_budget_low_freq` in minor units. The sim models that endpoint: `MINIMUM_BUDGETS` in `meta/spec/bidding.ts` has Meta's shape with **sim values** per currency (USD: 100 / 500 / 500 / 4000 cents), served by the `meta.adAccount.minimumBudgets` query and the compat `GET /act_<id>/minimum_budgets`, and budget validation reads the account currency's row by the tier the ad set's billing event falls in. A lifetime budget needs that minimum for each scheduled day ([1870791083202806](https://www.facebook.com/business/help/1870791083202806)).
- **Budget scheduling** ("Schedule budget increases") raises a daily budget by a % or an amount during a time window. Periods can't overlap.
- **Bid strategies** (UI labels): **Highest volume** (`LOWEST_COST_WITHOUT_CAP`; labeled **Highest value** for value goals), **Cost per result goal** (`COST_CAP`), **ROAS goal** (`LOWEST_COST_WITH_MIN_ROAS`, value goals only), **Bid cap** (`LOWEST_COST_WITH_BID_CAP`).
- **Account spending limit:** change, reset or remove (min $100). The sim stores the learner-facing limit in `MetaAdAccountSettings.spendingLimit` plus `spendingLimitBaseline`, and the absolute cap in core `AdAccount.spendCap`. There is one source of truth: core `account.update {spendCap}` on a Meta account is routed through `meta.adAccount.setSpendingLimit` (change/remove, same $100 minimum and errors), and the Meta tick reconciles `spendingLimit` from `spendCap` if they ever disagree. "You're close to your account spending limit" (90%) and "Account spending limit reached" fire even when delivery stops a cent short of the cap.
- **Ad account time zone.** Daily budgets reset and daily reporting cuts off at midnight in the ad account's time zone; changing the zone closes the ad account and creates a new one ([Change the time zone for your ad account](https://www.facebook.com/business/help/754049591334898), verified 2026-11-30 via Meta's Help Center search API). The sim runs each account on its own local day (DST included), ad schedules and automated rule schedules use account time, and Graph objects report times with the account's UTC offset.
- Sources: see the `spec/bidding.ts` header.

### 1.5 Attribution (2025-2026 changes)

- **Ad set attribution setting** (2026 UI):
  - Attribution model: **Standard** (default) or **Incremental** (launched April 2025; with Incremental, the windows can't be edited).
  - Click-through: **1 or 7 days** (default 7).
  - Engage-through: **1 day or None** (default 1).
  - View-through: **1 day or None** (default 1).
- **January 12, 2026.** The `7d_view` and `28d_view` windows were removed from the Insights API, and requests for them silently return nothing. The remaining windows are 1d_click, 7d_click, 28d_click, 1d_ev and 1d_view. 28-day click is visible only through **Compare attribution settings**. https://developers.facebook.com/blog/post/2025/10/16/ads-insights-api-metric-availability-updates/
- **March 2026.** For website and in-store conversion goals, **click-through counts only link clicks**. Likes, shares, saves and other social interactions moved to **engage-through** (renamed from engaged-view). The video engaged-view threshold dropped from 10 s to **5 s**. https://ppc.land/meta-rewrites-click-attribution-rules-finally-aligning-with-google-analytics/ and https://www.jonloomer.com/meta-ads-attribution-2026/
- **Retention:** totals are kept 37 months, unique and hourly breakdowns 13 months, and the frequency breakdown 6 months.
- **Reporting time:** Ads Manager reports conversions on the **impression date** by default (`action_report_time=impression`).

### 1.6 Special ad categories

- **Categories:** Financial products and services (`FINANCIAL_PRODUCTS_SERVICES`, which replaced CREDIT on 2025-01-14), Employment, Housing, and Social issues, elections or politics. `special_ad_category_country` is required.
- **Restrictions for housing, employment and financial:**
  - Age is locked to 18-65+ and gender can't be changed.
  - Locations need a radius of at least 15 mi / 25 km (15 km in Europe), with no ZIP or other small location types.
  - No lookalikes, no saved audiences, no behaviors or demographics, and interests only from an approved list.
  - No location, interest or detailed-targeting exclusions.
  - Advantage+ audience and custom audience inclusion/exclusion are still allowed.
- **Political ads** require authorization and a "Paid for by" disclaimer. They have been **blocked in the EU since 2025-10-06** (TTPA).
- **Special Ad Audiences** were removed (2022).
- Sources: https://developers.facebook.com/docs/marketing-api/audiences/special-ad-category, https://about.fb.com/news/2025/07/ending-political-electoral-and-social-issue-advertising-in-the-eu/

### 1.7 Audiences

- **Advantage+ audience** is on by default.
  - **Audience controls** are hard limits: locations, minimum age (up to 25), excluded custom audiences and languages.
  - **Audience suggestions** are soft signals: custom audiences, age range, gender and detailed targeting.
  - "Switch to original audience options" reveals the classic controls. Those have relaxation toggles: Advantage detailed targeting, which is forced on for conversion goals, plus Advantage lookalike and Advantage custom audience.
- **Detailed targeting exclusions were removed** (2025), and more options were consolidated in 2025-2026. Narrowing ("Define further") remains.
- **Custom audience sources:**
  - Your sources: Website (<=180 d), Customer list, App activity, Offline activity, Catalog.
  - Meta sources: Video, Lead form, Instant Experience, Shopping, Instagram account, Facebook Page, Events, Facebook listings, Messaging (<=365 d).
  - An audience needs >=100 people to deliver, and an account can have up to 500 custom audiences.
- **Lookalikes:** 1-10% of a country, a source of >=100 people in one country, up to 6 per create, and 6-24 h to populate.
- **Locations:** Ads Manager now shows only "People living in or recently in this location" for most advertisers. Radius is 1-50 mi, with up to 250 locations per ad set.
- Taxonomy and locations in the sim: `spec/targeting.ts` (curated subset, simulated sizes).
- Sources: see the `spec/audiences.ts` header.

### 1.8 Placements

- **Advantage+ placements** is the default and recommended setting. **Manual placements** are grouped as Feeds; Stories, Status, Reels; In-stream ads for videos and reels; Search results; Messages; Apps and sites.
- Platforms: Facebook, Instagram, Audience Network, Messenger, **Threads** (open to all advertisers in 2025) and **WhatsApp Status** (2025).
- Account-level placement exclusions and brand safety inventory filters (Expanded/Moderate/Limited) and block lists are available.
- The full list is in `spec/placements.ts`.

### 1.9 Ad formats and creative

- **Formats:** single image or video, carousel (2-10 cards), collection (needs an Instant Experience and a catalog), **flexible** (up to 10 media; Meta picks the format per person; replaces dynamic creative), existing post, and Advantage+ catalog ads.
- **Text:** up to 5 options each for primary text, headline and description. Recommended lengths are 125 / 40 / 30 characters; longer text is truncated ("See more").
- **Advantage+ creative enhancements** are opted into **individually** (the "standard enhancements" bundle was deprecated in Marketing API v22). The list is in `spec/creative.ts`, including the generative-AI ones (text generation, expand image, backgrounds, image to video).
- **Media specs:** JPG/PNG up to 30 MB, at least 600 px; video up to 4 GB. Ratios are 1:1 and 4:5 for feeds and 9:16 for Stories/Reels. The sim stores data URLs of at most 200 KB.
- **CTAs** by destination: `spec/creative.ts`.
- **Limits:** 50 ads per ad set. Ad limits per Page depend on the Page's spend tier (250 / 1,000 / 5,000 / 10,000).

### 1.10 Catalogs and Advantage+ catalog ads

- Commerce Manager catalogs come in several verticals (online products, hotels, flights, destinations, home listings, vehicles).
- Products need these fields: id, title, description, availability, condition, price, link, image_link and brand.
- **Product sets** are defined by filters (brand, product_type, price, custom_label_0-4, ...).
- A catalog has data sources (manual, scheduled feed, partner) and is connected to datasets for `content_ids` matching.
- In a Sales campaign, the **Catalog** toggle turns ads into Advantage+ catalog ads.

### 1.11 Instant forms (lead ads)

- **Form types:** More volume, Higher intent (adds a review step) and Rich creative.
- **Sections:** intro, questions (prefill: email, full name, phone, ...; custom: multiple choice, short answer, conditional, appointment request, store locator), privacy policy (required) and completion screen (CTA: view website, call business, download).
- **Published forms are immutable;** you duplicate a form to change it.
- **Leads** appear in Leads Center with stages.
- **Conversion leads** optimization requires CRM events.

### 1.12 Events Manager

- **Datasets** unify the Meta Pixel, the Conversions API (manual, CAPI Gateway or partner), app events and offline uploads.
- **Standard events:** PageView, ViewContent, Search, AddToCart, AddToWishlist, InitiateCheckout, AddPaymentInfo, Purchase, Lead, CompleteRegistration, Contact, CustomizeProduct, Donate, FindLocation, Schedule, StartTrial, SubmitApplication, Subscribe.
- **Deduplication** uses event_name + event_id across browser and server events.
- **Event match quality** is a 0-10 score; Meta recommends 6.0 or higher and publishes no named bands, so the sim shows only the score (green at 6.0+).
- **Other features:**
  - Test events tool (test_event_code).
  - Diagnostics.
  - Automatic advanced matching.
  - **Custom conversions:** URL/parameter rules on a base event, up to 100 per ad account.
- **AEM** (Aggregated Event Measurement): the 8-event prioritization was removed (2023); domain verification is recommended.
- Sources: see the `spec/events.ts` header.

### 1.13 Learning phase

- An ad set exits learning after about **50 optimization events within 7 days** of its last significant edit. Meta still documents 50; practitioners report lower thresholds in some 2025-26 tests.
- **Significant edits:**
  - Any targeting change.
  - Any creative change.
  - Adding a new ad.
  - Changing the optimization event or bid strategy.
  - Large budget or bid changes (the sim uses >20%).
  - Pausing for 7+ days.
- **Learning limited** reasons: small audience, low budget, low bid or cost control, many ad sets, infrequent event.
- Under-50/week ad sets cost about 28% more per purchase (Meta, via PPC Land).
- Rules live in `spec/learning.ts`; the check is `model.significantEdits()`.

### 1.14 Ad review

- Most ads are reviewed within 24 h. Edits to the creative, targeting or destination trigger re-review.
- **Outcomes:** Approved, Approved (limited) (some placements), or **Rejected** with a policy reason. You can then **Request review** (appeal).
- The Account quality page shows restrictions.
- Source: https://www.facebook.com/business/help/204798856225114

### 1.15 Experiments, rules, recommendations

- **A/B tests:** 2-5 versions, 1-30 days. Variables are creative, audience, placement, custom or campaign comparison. Key metrics are cost per result and similar. The result is a winner chance, with an option to end early when a winner is found.
- **Conversion lift / brand lift** studies use holdouts.
- **Automated rules:**
  - Apply to all active objects or selected ones.
  - Actions: turn on/off, notify, adjust daily/lifetime budget, adjust bid.
  - Conditions on metrics over a time range.
  - Schedule: continuously, daily or custom.
- **Opportunity score** (0-100) comes with recommendations worth points, such as Advantage+ audience/placements/campaign budget, fixing learning limited, Conversions API, consolidating ad sets, and 9:16 assets.

### 1.16 Billing and Business portfolio

- **Billing:** automatic payments (billing threshold charges plus a monthly bill) or manual (prepaid funds).
  - Payment methods: card, PayPal, bank and ad credit.
  - Payment activity lists transactions.
  - A payment failure makes the account unsettled and delivery stops.
  - The sim funds everything with paper money (one "Paperbid paper money" prepaid method by default).
- **Business portfolio** (formerly Business Manager) covers people, ad accounts, Pages, Instagram accounts, datasets, catalogs, apps, domains, brand safety block lists and political-ads authorization.
- **Ad Library** shows all active ads per advertiser. Ads delivered in the EU/UK and political ads show spend, impressions and demographic ranges.

### 1.17 Visual identity

Follow Ads Manager's workflows, structure and terminology, with Paperbid's own visual design. Never use Meta's or Facebook's logos or brand marks. Surface headers read **"Meta Ads (simulated)"**, and the footer says "Not affiliated with Meta or Google." The UI uses neutral icons from lucide-react: `OBJECTIVES[x].icon` gives an icon name, never a Meta asset.

---

## Part 2: Engine conventions for Meta

- **Ids.** Use `newMetaId(draft, ctx, kind)`. Campaigns, ad sets, ads and creatives get 18 digits (`1202...`, one shared counter, increasing). Pages are 15 digits, IG accounts `17841...` (17), audiences `238...` (17), and everything else 16. Images use `newImageHash()` (32 hex).
- **Account bootstrap.** `ensureMetaAccount(draft, ctx, accountId)` creates the Business portfolio, Facebook Page, Instagram account and `MetaAdAccountSettings`, one set per brand. Every command that takes an `accountId` calls it first. `metaSystem.tick` also calls it for accounts created since the last tick.
- **Errors.** `metaFail(ctx, key, vars, field)` uses the templates in `spec/errors.ts`. API actors (`api`/`mcp`/`cli`) automatically get the `(#100) ` Graph-style prefix. Always pass `field` for inline form errors (dot path into the payload, e.g. `adSet.budget.amount`).
- **Drafts.** Every mutating campaign/ad set/ad command accepts `asDraft?: boolean`. It defaults to `true` when `ctx.actor === "user"` and to `false` otherwise (the Marketing API is live). See the header of `types.ts`.
  - A draft (or unpublished entity) is validated **leniently** while saving: only type/shape and hard limits are checked.
  - The **full** validation runs on `meta.drafts.publish`, or immediately when `asDraft` is false.
  - The publish dialog shows publish validation as a list of errors with `field`s.
- **Writer tags.** Respect the `[C]`/`[D]` tags in `types.ts`.
- **Money.** Delivery spends only through `spendableBudget(account)` / `chargeAccount(account, amount)` from core.
- **Stats.** `StatRow` with `platform: "meta"`, `campaignId`, `groupId` = ad set id, `adId`. Metric keys come from `spec/reporting.ts`:
  - Conversion metrics use `"<metric>@<window>"` keys (`model.attrKey`).
  - Segments use one family per row (`META_SEGMENT_FAMILIES`).
  - Write only nonzero metrics.
- **Shared imports.** Teams may import each other's exported functions read-only. Example: the commands team uses the delivery team's audience estimator to fill `adSet.audienceSize` at create time. No team edits another team's files.

---

## Part 3: Command catalog (commands team)

The commands team owns `packages/engine/src/meta/commands/**`, registered through `metaCommands` in `commands/index.ts`. Every command needs a good `description`, because the API, CLI and MCP are generated from it.

Conventions for every command below:

- The payload is a zod object, and every id is a string.
- Creating commands return `{ id }` (plus child ids when applicable).
- Every command calls `ensureMetaAccount` and `getMetaAdAccount` (which rejects non-Meta accounts).
- Reject with `metaFail`. The error key is in brackets, e.g. **[budgetTooLow]**.
- Call `ctx.ref(id)` for every created or affected entity (activity history).
- Call `ctx.notify` only when real Meta would notify; most notifications come from delivery.

### 3.1 Campaign structure

| Type | Payload | Validation and behavior |
|---|---|---|
| `meta.campaign.create` | `accountId, name, objective, buyingType?="AUCTION", specialAdCategories?=[], specialAdCategoryCountries?=[], advantagePlusSetup?=(true for Sales/App/Leads), advantageCampaignBudget?=advantagePlusSetup, budget?: {type, amount}, bidStrategy?, bidAmount?, roasGoal?, spendCap?, schedule?, budgetSchedules?, catalogId?, abTestEnabled?, status?="ACTIVE", asDraft?` | See note C1. |
| `meta.campaign.createWithChildren` | `accountId, campaign: <create payload minus accountId>, adSet?: <adset.create payload minus ids>, ad?: <ad.create payload minus ids>, asDraft?` | Quick creation: the objective dialog's "Continue" creates all three as drafts with defaults (`defaultAudience(brand country)`, `defaultPlacements()`, `defaultAttribution()`, `defaultGoalFor`, page/IG from account settings, the account default dataset). Returns `{campaignId, adSetId, adId}`. |
| `meta.campaign.update` | `campaignId, changes: Partial<MetaCampaignEditable>, asDraft?` | **[objectiveImmutable]** and **[specialAdCategoryImmutable]** after publish. **[budgetTypeMismatch]** daily<->lifetime after publish. **[budgetBelowSpent]**. Toggling `advantageCampaignBudget` moves the budget between the campaign and its ad sets (on: sum ad set budgets into the campaign; off: split evenly). Toggling `advantagePlusSetup` on enforces the levers (switch ad sets to Advantage+ audience/placements in the same draft). Recompute `advantageState`. If published and not a draft: significant edits (`model.significantEdits("campaign", ...)`) reset learning on all CBO ad sets. |
| `meta.adset.create` | `campaignId, name?, conversionLocation?, performanceGoal?, conversionEvent?, pageId?, appId?, messagingApps?, budget?, bidStrategy?, bidAmount?, roasGoal?, billingEvent?="IMPRESSIONS", spendLimits?, schedule?: {startTime?, endTime?}, dayparting?, attribution?, audience?, placements?, frequencyCap?, productSetId?, dsaBeneficiary?, dsaPayor?, status?, asDraft?` | See note C2. |
| `meta.adset.update` | `adSetId, changes: Partial<MetaAdSetEditable>, asDraft?` | Same rules as create. When published: compute `significantEdits("adset", before, changes)`. If any, set `learning.startedAt=now, lastSignificantEditAt=now, eventsSinceStart=0, phase="learning", resetCount++`. Audience/placement changes trigger re-review of the ad set's ads (`reReviewFields`). Re-enabling after >=7 days paused resets learning (`pauseResetsLearning`). |
| `meta.ad.create` | `adSetId, name?, identity?: {pageId?, instagramAccountId?, useFacebookPageForInstagram?}, creative: Partial<MetaCreativeSpec>, tracking?, status?, asDraft?` | See note C3. |
| `meta.ad.update` | `adId, changes: Partial<MetaAdEditable>, asDraft?` | Creative/identity changes are significant for the ad set (reset learning) and trigger re-review. Name/tracking changes trigger neither. A new creative snapshot is created on publish. |
| `meta.entities.setStatus` | `level, ids: string[], status: "ACTIVE" \| "PAUSED"` | The on/off toggle: **always immediate**, never a draft. Works on published entities only (on a draft entity it updates the draft's status field). Pausing sets `adSet.pausedAt`; activating checks the 7-day pause rule. Deleted -> **[deleted]**, archived -> **[archived]**. |
| `meta.entities.archive` | `level, ids` | Status becomes ARCHIVED, `archivedAt=now`, cascading to children. Archived entities can only be renamed or deleted. |
| `meta.entities.delete` | `level, ids` | Status becomes DELETED, `deletedAt=now`, cascading. A never-published entity is removed from state entirely. Stats are kept (Ads Manager still reports deleted items under "Include deleted"). |
| `meta.entities.duplicate` | `level, id, targetCampaignId?` (ad set), `targetAdSetId?` (ad), `copies?=1 (<=50)`, `includeChildren?=true`, `statusOption?: "PAUSED" \| "INHERITED"="PAUSED"`, `asDraft?` | The copy is named `"<name> - Copy"` (then `"- Copy 2"`, ...). New ids, `duplicatedFrom` set, learning/delivery/review reset, published copies go through review. Returns `{ids}`. |
| `meta.entities.rename` | `level, id, name` | Allowed on archived entities. |
| `meta.drafts.publish` | `accountId, ids?: string[]` (default: all drafts in the account) | See note C4. |
| `meta.drafts.discard` | `accountId, ids?: string[]` | Drops `draft` from published entities and deletes never-published entities (with their unpublished children). |
| `meta.ad.requestReview` | `adId, reason?` | Only for `review.status === "REJECTED"` **[appealNotAllowed]**. Sets `review.appeal = {status:"in_review", requestedAt, completesAt}` and `review.status = "APPEAL_IN_REVIEW"`. Decide the outcome at request time with `ctx.rng` (store in `appeal.decision`; delivery reveals it). |
| `meta.campaign.migrateToAdvantagePlus` | `campaignId, mode: "migrate" \| "copy_and_migrate"` | Turns on the three levers. Migrated campaigns re-enter learning. Returns `{campaignId}`. |
| `meta.budgetSchedule.set` | `level: "campaign" \| "adset", id, schedules: MetaBudgetSchedule[] without id` | Daily budget only. Periods can't overlap **[budgetScheduleOverlap]**; `maxPeriods`. |

**Note C1. `meta.campaign.create`.**

- Checks **[nameRequired]** and **[nameTooLong]** (400 characters).
- The objective must be in the enum. `advantagePlusSetup` is allowed only when `OBJECTIVES[o].advantagePlusEligible`.
- A special ad category requires a country **[specialAdCountryRequired]**. `ISSUES_ELECTIONS_POLITICS` targeting any EU country fails **[invalid_parameter: countryBlocked message]**, and without business political authorization it fails with the `authorizationRequired` message.
- If `advantageCampaignBudget` is on, a budget is required **[cboBudgetRequired]**. A daily budget must be >= `minDailyBudget` **[budgetTooLow]**, formatted with `formatMoney`. A lifetime budget needs `schedule.endTime` **[lifetimeNeedsEndDate]** and must be >= `minLifetimeBudget` **[lifetimeBudgetTooLow]**.
- `bidStrategy` COST_CAP or BID_CAP needs `bidAmount` **[bidAmountRequired]**. ROAS needs `roasGoal` within `ROAS_GOAL_LIMITS` **[roasOutOfRange]**.
- `spendCap` must be >= `CAMPAIGN_SPENDING_LIMIT_MIN_USD`.
- Sets `advantageState = computeAdvantageState(campaign, [])`.
- With `asDraft`, sets `publishedAt=null`. Otherwise it publishes immediately and runs the full validation (it may need children: a campaign alone can be published with no ad sets, and shows "Not delivering").

**Note C2. `meta.adset.create`.**

- Fill defaults from the objective: `defaultConversionLocation`, `defaultGoalFor`, account default page/IG/dataset, `defaultAudience`, `defaultPlacements`, `defaultAttribution`.
- The location must be in `OBJECTIVES[obj].conversionLocations` **[conversionLocationNotAllowed]**. The goal must be in `goalsFor()` **[goalNotAllowed]**. `requiresConversionEvent` needs a dataset **[datasetRequired]** connected to the account **[datasetNotConnected]** and an event **[conversionEventRequired]**.
- `LOCATIONS_REQUIRING_PAGE` need `pageId` **[pageRequired]**, and `LOCATIONS_REQUIRING_APP` need `appId` **[appRequired]**.
- Budget:
  - If the campaign has CBO, a budget is forbidden **[adSetBudgetWithCbo]** and spend limits are allowed (the sum of minimums must stay <= the campaign budget **[spendLimitsExceedBudget]**).
  - Otherwise a budget is required **[adSetBudgetRequired]**, with the same minimum and lifetime rules as the campaign.
  - Dayparting only with a lifetime budget **[daypartingNeedsLifetime]**.
  - The bid strategy must be in `PERFORMANCE_GOALS[goal].bidStrategies` **[bidStrategyNotAllowed]**, and ROAS goal only with VALUE **[roasNeedsValue]**.
- Schedule: `endTime > startTime` **[endBeforeStart]**, and not in the past for new ad sets **[endInPast]**.
- Audience:
  - At least one location **[locationRequired]**, and ages 18-65 with min <= max **[ageRange]**.
  - With Advantage+ audience, `minAgeControl` <= 25 **[advantageAgeMin]**.
  - `detailedTargetingExclusions` must be empty **[detailedExclusionsRemoved]**.
  - Custom audiences must exist in the account and have status `ready` **[customAudienceNotReady]**, except `populating`, which saving a draft allows.
  - In a special ad category, apply `RESTRICTED_CATEGORY_RULES` (force age 18-65 and gender all; reject lookalikes, saved audiences, ZIP, radius below the minimum, exclusions and disallowed interests) using `SPECIAL_AD_CATEGORY_MESSAGES`.
- Placements: manual placements need >=1 position **[placementsRequired]**. Positions with `excludedObjectives` that include the campaign objective are removed silently, like Ads Manager greys them out.
- Ad sets targeting any EU country need `dsaBeneficiary`/`dsaPayor` **[beneficiaryRequired]** (Meta auto-fills the Page name; commands may default to the Page name).
- If `advantagePlusSetup` is on, force Advantage+ placements and keep Advantage+ audience on.
- Initialize `learning = emptyLearningState(goal)`, `delivery = emptyDeliveryRuntime()` and `audienceSize`.

**Note C3. `meta.ad.create`.**

- `identity.pageId` is required **[identityRequired]**; default to the account default page/IG.
- Format rules:
  - SINGLE_IMAGE/SINGLE_VIDEO need exactly 1 media item **[mediaRequired]** that exists in the account **[mediaNotFound]**. Videos must be `ready` **[videoProcessing]**.
  - CAROUSEL needs 2-10 cards **[carouselCards]**.
  - FLEXIBLE allows up to 10 media **[flexibleMedia]**.
  - COLLECTION needs cover media and a catalog/product set.
  - CATALOG needs the campaign catalog and an ad set product set **[catalogRequired]/[productSetRequired]**.
  - EXISTING_POST needs an eligible post **[postNotFound]**.
- Text options: up to 5 each **[tooManyTextOptions]** and within `TEXT_LIMITS.max` **[textTooLong]**. Going over the recommended length is NOT an error; the UI shows a warning.
- Destination:
  - WEBSITE requires a valid http(s) URL **[urlRequired]/[urlInvalid]**.
  - INSTANT_FORM requires a published form on the same Page **[leadFormRequired]**.
  - The CTA must be in `CTAS_BY_DESTINATION[destination]` **[ctaNotAllowed]**.
- At most 50 non-archived ads per ad set **[tooManyAds]**.
- Tracking: website events need a dataset when the ad set optimizes for website conversions.
- Adding an ad to a published ad set is a **significant edit** for the ad set.
- On publish: create a `MetaAdCreative` snapshot (`creativeId`) and an ad post (`MetaPost`, kind "ad"), and submit for review (note C4).

**Note C4. `meta.drafts.publish` ("Review and publish").**

- Validate every entity in the set with full validation. Collect errors per entity; if any fail, **nothing is published** and the command fails with **[publishBlocked]** and `{count, noun:"items"}`. Put the per-item errors in the message after a newline, or in `field` for the first one, plus `data` in the error title. The UI query `meta.drafts.validate` (below) returns the structured list.
- Order: campaigns, then ad sets, then ads. A child can't publish if its parent is still unpublished and not in the set **[parentNotPublished]**.
- Merge `draft.changes`, set `publishedAt` (first time), clear `draft`, and apply significant-edit logic.
- **Review submission** for each new ad or ad with a re-review field change:
  - Call the policy module's `reviewAd(input, ctx.rng, opts)` (`packages/engine/src/policy`; see its doc comment) to get the decision and duration.
  - Fall back to a deterministic approve with `REVIEW_TIMING` if the policy module isn't available yet.
  - Set `review = {status:"PENDING_REVIEW", submittedAt: now, completesAt, decision, reviewCount+1}`.
  - Chaos `review_backlog` incidents multiply the duration.
- Recompute `advantageState` for affected campaigns.
- Requires a payment method **[noPaymentMethod]**, and the account must not be disabled **[accountDisabled]**. An unsettled account can still publish (ads just won't deliver).
- Returns `{published: [{level,id}], reviewSubmitted: adIds}`.

### 3.2 Account, business, billing, assets

| Type | Payload | Notes |
|---|---|---|
| `meta.adAccount.updateSettings` | `accountId, defaultPageId?, defaultInstagramAccountId?, defaultDatasetId?, defaultAttribution?, placementExclusions?, brandSafety?, tablePrefs?` | Validate that ids belong to the account's business. |
| `meta.adAccount.setSpendingLimit` | `accountId, action: "change" \| "reset" \| "remove", amount?` | Change: `amount >= max(100, spentSinceReset)` **[spendingLimitTooLow]**. Reset: baseline = `amountSpent`. Remove: `null`. Write core `account.spendCap = baseline + limit` (or null) and the Meta settings. |
| `meta.billing.addPaymentMethod` | `accountId, type, label?, last4?, expires?, makePrimary?, simulateFailure?` | Generates a simulated label like "Visa ···· 4242". Never accept real card numbers: reject anything longer than 4 digits in `last4`. |
| `meta.billing.removePaymentMethod` | `accountId, paymentMethodId` | Can't remove the only method while campaigns are active (a "Payment method required" error). |
| `meta.billing.setPrimary` | `accountId, paymentMethodId` | |
| `meta.billing.payNow` | `accountId, amount?` (default: the full unsettled amount) | Clears `failedPayment` and appends a `manual_payment` transaction. If the core account is `unsettled` and the balance is > 0, restores `active`. The paper money itself is added with core `account.addFunds`. |
| `meta.billing.setPaymentModel` | `accountId, model: "automatic" \| "manual"` | |
| `meta.business.update` | `businessId, name?, verificationStatus?` (sim: "Start verification" -> pending -> verified after 24 h by delivery) | |
| `meta.business.addDomain` / `meta.business.verifyDomain` | `businessId, domain` | Checks **[domainInvalid]**. Verify completes immediately in the sim ("meta-tag method"). |
| `meta.business.createBlockList` / `deleteBlockList` | `businessId, name, domains[]` | |
| `meta.business.requestPoliticalAuthorization` / `addDisclaimer` | `businessId, paidForBy?` | Authorization goes pending, then authorized after 48 h (delivery). |
| `meta.page.create` / `meta.page.update` | `businessId, name, category, username?, website?, phone?, whatsappNumber?` | |
| `meta.instagram.connect` / `meta.instagram.update` | `businessId, pageId?, username, name?` | |
| `meta.app.create` / `meta.app.update` | `businessId, name, stores: [{store, storeUrl}], sdkInstalled?` | |
| `meta.post.create` | `pageId? \| instagramAccountId?, message, media[], link?` | Organic posts for "Use existing post". |
| `meta.media.uploadImage` | `accountId, name, src (data URL or bundled path), width, height, bytes` | Max 200 KB for data URLs **[mediaTooLarge]**, width >= 600 **[imageTooSmall]**. The hash comes from `newImageHash`. `appeal` is seeded from `hash(seed, name)`. |
| `meta.media.uploadVideo` | `accountId, title, src, thumbnailSrc?, width, height, durationSec, bytes` | `status: "processing"`, `readyAt = now + 1-5 min`, rounded to the next hour tick. |
| `meta.media.rename` / `meta.media.delete` | `accountId, kind, id, name?` | Delete is blocked while used by an active ad. |

### 3.3 Audiences

| Type | Payload | Notes |
|---|---|---|
| `meta.audience.createCustom` | `accountId, name, description?, source, rule: MetaAudienceRule, acceptTerms: boolean` | Checks **[termsRequired]** (customer list), **[retentionTooLong]** (source max), and the 500 limit **[audienceLimit]**. Sources must exist (dataset, page, IG, form, app, catalog, videos). Customer lists get `rule.customerList = {rows, identifiers}` (counts only). Sets `status:"populating"` and `populateCompletesAt` from `AUDIENCE_LIMITS`. Delivery computes the size and readiness. |
| `meta.audience.createLookalike` | `accountId, sourceAudienceId, countries: string[], percentRanges: [start,end][]` (1-10, <=6 ranges) or `percents: number[]` | Source >=100 people in one country **[lookalikeSourceTooSmall]**. Creates one audience per range, named like "Lookalike (US, 1%) - <source>". Populates in 6-24 h. |
| `meta.audience.update` | `audienceId, name?, description?, rule?` | Changing the rule re-populates. |
| `meta.audience.delete` | `audienceIds[]` | Blocked if used by active ad sets **[audienceInUse]**. |
| `meta.audience.addCustomerList` | `audienceId, rows, mode: "add" \| "replace"` | |
| `meta.savedAudience.create` / `update` / `delete` | `accountId, name, targeting` | Saved audiences store original options (`advantageAudience:false`). |

### 3.4 Events Manager

| Type | Payload | Notes |
|---|---|---|
| `meta.dataset.create` | `businessId, name, websiteUrl?, accountIds?` | Connects to the given accounts and becomes the default dataset if the account has none. |
| `meta.dataset.connectAccount` / `disconnectAccount` | `datasetId, accountId` | |
| `meta.dataset.setupConnection` | `datasetId, method, detail?` | Pixel (manual code or partner), conversions_api (manual, generates a simulated token), conversions_api_gateway, partner_integration (one of `PARTNER_INTEGRATIONS`), offline_upload, app_sdk. Sets the connection status `active`. |
| `meta.dataset.setTrackedEvents` | `datasetId, events: [{eventName, browser, server, deduplication, sendsValue, matchKeys[]}]` | The "event setup tool" equivalent. Drives which events delivery generates and the EMQ. |
| `meta.dataset.updateSettings` | `datasetId, automaticAdvancedMatching?, automaticAdvancedMatchingKeys?, firstPartyCookies?, trafficPermissions?` | |
| `meta.dataset.testEvents.start` / `stop` | `datasetId` | Start generates `testEventCode` ("TEST" + 5 digits). |
| `meta.dataset.testEvents.send` | `datasetId, eventName, source, url?, parameters?` | Records a `MetaTestEvent` (only while active). Teaches browser vs server and dedup. |
| `meta.dataset.dismissDiagnostic` | `datasetId, code` | |
| `meta.dataset.uploadOfflineEvents` | `datasetId, eventName, rows, totalValue` | Offline conversions. Delivery attributes them over the following days. |
| `meta.customConversion.create` / `update` / `delete` | `accountId, datasetId, name, description?, baseEvent, rules[], category, defaultValue?` | 100 per account limit **[customConversionLimit]**. `matchShare` is seeded deterministically from the rules. |

### 3.5 Catalogs

| Type | Payload | Notes |
|---|---|---|
| `meta.catalog.create` | `businessId, name, vertical, accountIds?` | |
| `meta.catalog.addProducts` | `catalogId, products: Partial<MetaProduct>[]` or `generateFromBrand: {count}` | Required fields are checked per item **[productInvalid]**. `generateFromBrand` creates realistic items from the brand (market data) deterministically. Capped at `CATALOG_LIMITS.productsPerCatalogSim`. `reviewStatus:"pending"`. |
| `meta.catalog.updateProduct` / `deleteProducts` | `productId, changes` / `productIds[]` | |
| `meta.catalog.addFeed` / `updateFeed` / `deleteFeed` | `catalogId, name, type, url?, schedule?` | A scheduled feed "fetches" on schedule (delivery tick bumps `lastUploadAt`). |
| `meta.catalog.connectDataset` | `catalogId, datasetId` | |
| `meta.productSet.create` / `update` / `delete` | `catalogId, name, filters[] \| productIds[]` | |

### 3.6 Instant forms and leads

| Type | Payload | Notes |
|---|---|---|
| `meta.leadForm.create` | `pageId, accountId?, name, formType, language?, intro, questions[], privacyPolicy, completion, publish?: boolean` | >=1 question **[formQuestionsRequired]**, a privacy policy URL **[privacyPolicyRequired]**, `LEAD_FORM_LIMITS`. Saved as `draft` unless `publish`. |
| `meta.leadForm.update` | `formId, changes` | Only drafts **[formPublishedImmutable]**. |
| `meta.leadForm.publish` / `archive` / `duplicate` | `formId` | Duplicate creates a draft copy, "<name> (copy)". |
| `meta.lead.updateStage` | `leadIds[], stage` | Leads Center. |
| `meta.lead.addNote` | `leadId, note` | |
| `meta.leadForm.connectCrm` | `formId, connected: boolean` | Needed for Conversion leads. |
| `meta.leadForm.recordDownload` | `formId` | Forms library "Download leads": saves `lastDownloadAt` on the form, so "Download new leads" counts from it in every client (Meta keeps it server-side). |

### 3.7 Experiments, rules, recommendations, reporting prefs

| Type | Payload | Notes |
|---|---|---|
| `meta.experiment.create` | `accountId, name, type, variable?, cells: [{name, campaignIds?, adSetIds?}], keyMetric, secondaryMetrics?, startTime, endTime, endEarlyOnWinner?, holdoutPercent?` | 2-5 cells **[experimentNeedsCells]**, 1-30 days **[experimentDuration]**. Entities can't already be in a test **[experimentEntityInUse]**. Sets `experimentId` on entities. A/B creative/audience/placement tests may duplicate an ad set into cells (the "duplicate ad set" path in Ads Manager). |
| `meta.experiment.update` / `end` / `delete` / `duplicate` | `experimentId, ...` | `end` sets the status to completed and clears `experimentId` links (cell entities keep running). |
| `meta.rule.create` / `update` / `setStatus` / `delete` | `accountId, name, applyTo, action, conditions[], timeRange, attributionWindow?, schedule, notify` | >=1 condition **[ruleConditionsRequired]**, `RULE_LIMITS`. |
| `meta.rule.runNow` | `ruleId` | Sets `runRequestedAt`. Delivery evaluates it at the next tick. |
| `meta.recommendation.apply` | `recommendationId` | Runs `rec.apply.command` with `rec.apply.payload` by calling the corresponding handler in-process (not via `apply()`), sets status `applied`, `ctx.ref`s. |
| `meta.recommendation.dismiss` | `recommendationId, reason?` | |
| `meta.columns.savePreset` / `deletePreset` | `accountId, name, columns[]` | Column ids from `spec/reporting.ts COLUMNS`. |
| `meta.report.save` / `update` / `delete` | `accountId, name, level, datePreset \| dateRange, breakdowns[], columns[], filters[], view, schedule?` | Ads Reporting. |

---

## Part 4: Query catalog

Queries are pure reads (`QueryDef`). Default params match Ads Manager defaults (`last_7d`, the account's attribution setting, `action_report_time=impression`).

### 4.1 Commands team (registered through `metaCommandQueries` in `commands/index.ts`)

| Name | Params | Returns |
|---|---|---|
| `meta.account.get` | `accountId` | Core account + `MetaAdAccountSettings` + business + pages + IG accounts + datasets connected + apps (works before bootstrap by returning `settings: null`). |
| `meta.entities.list` | `accountId, level, campaignIds?, adSetIds?, statuses?: MetaDeliveryStatus[], search?, includeDeleted?=false, includeArchived?=false, withDrafts?=true, sort?` | Rows: entity with `withDraft()` applied if requested, `deliveryStatus` (`computeDeliveryStatus`), `hasDraft`, parent names, budget display via `resolveBudget`, bid strategy label, attribution label. **No metrics**; the UI joins with `meta.insights`. |
| `meta.entity.get` | `level, id` | Full entity + parents + children ids + draft + status. |
| `meta.drafts.list` | `accountId` | `draftsOf()` with a human list of changed fields per entity (for the "Review and publish" dialog: "Budget: $20.00 -> $40.00"). |
| `meta.drafts.validate` | `accountId, ids?` | `{ok, items: [{level, id, name, errors: SimError[], warnings: {message, field}[]}]}`. It runs the publish validation without mutating. Warnings include over-recommended text length, "This edit will cause your ad set to re-enter the learning phase", small budget vs cost goal, and missing 9:16 media. |
| `meta.adPreview` | `adId? \| creative + identity, placement: MetaPlacementPosition` | Resolved preview model: page name/avatar, text truncation per placement (`TEXT_LIMITS.recommended`), media for the aspect ratio, CTA label. Used by both UI teams. |
| `meta.audiences.list` / `meta.audience.get` | `accountId, type?` | Custom and lookalike audiences with size display (`formatAudienceRange`), availability and "used in" ad sets. |
| `meta.savedAudiences.list` | `accountId` | |
| `meta.targeting.search` | `q, type?: "interests" \| "behaviors" \| "demographics", specialAdCategory?` | `searchDetailedTargeting`, plus a browse tree when `q` is empty. |
| `meta.targeting.suggestions` | `accountId, selected: ids[]` | Related options (same path / vertical). |
| `meta.locations.search` | `q` | `searchLocations`. |
| `meta.media.list` | `accountId, kind?, search?` | Images and videos with "used in N ads". |
| `meta.posts.list` | `pageId? \| instagramAccountId?` | Eligible posts for "Use existing post". |
| `meta.datasets.list` / `meta.dataset.get` | `businessId? \| accountId?` | Settings, connections, tracked events. |
| `meta.customConversions.list` | `accountId` | |
| `meta.catalogs.list` / `meta.catalog.get` / `meta.products.list` / `meta.productSet.preview` | ... | `productSet.preview` evaluates filters: `{count, sample: products[]}`. |
| `meta.leadForms.list` / `meta.leadForm.get` | `pageId? \| accountId?` | |
| `meta.leads.list` | `formId? \| accountId, stage?, from?, to?, limit?` | Leads Center + "Download leads" (CSV built by the UI). |
| `meta.experiments.list` / `meta.experiment.get` | `accountId` | Setup only; results are delivery's `meta.experiment.results`. |
| `meta.rules.list` / `meta.rule.get` | `accountId` | Includes `history`. |
| `meta.billing.summary` | `accountId` | Payment methods, threshold, unbilled spend, next bill date, transactions, spending limit (spent / remaining since reset). |
| `meta.business.get` | `businessId` | Business settings: people, assets, domains, block lists, political authorization. |
| `meta.columnPresets.list` / `meta.reports.list` | `accountId` | Built-in `COLUMN_PRESETS` + saved ones. |
| `meta.adLibrary.search` | `q?, country?, category?, activeStatus?, platforms?, mediaType?, pageId?` | Searches `state.meta.adLibrary` (competitors, seeded by delivery) **plus** the workspace's own published ads (as advertisers would see them). Transparency fields only for EU/UK-delivered or political ads. |
| `meta.activity` | `accountId, level?, id?, limit?` | Activity history built from `state.log` entries of type `meta.*` touching the account/ids: "Changed budget from $20.00 to $40.00" style descriptions. |

### 4.2 Delivery team (registered through `metaQueries` in `reporting/index.ts`)

| Name | Params | Returns |
|---|---|---|
| `meta.insights` | `accountId, level: "account" \| "campaign" \| "adset" \| "ad", ids?, datePreset? \| timeRange {since, until}, timeIncrement?: 1 \| 7 \| "monthly" \| "all_days", breakdowns?: string[]` (from `BREAKDOWNS`), `fields?: string[]` (column ids or metric keys), `attributionWindows?: MetaAttributionWindow[]` (Compare attribution settings), `useAccountAttributionSetting?`, `actionReportTime?`, `includeDeleted?`, `filtering?` | Rows keyed by entity (+ breakdown values + date bucket), with column values computed from `COLUMNS` formulas. `results` / `cost_per_result` use each ad set's performance goal and attribution setting (`attributedValue`). Reach is deduplicated over multi-day ranges by an estimate (not summed). Respects `availableAt` reporting delay and chaos `reporting_delay` / `ui_stale_data`. Deprecated windows (`7d_view`, `28d_view`) return zeros silently. Totals row included (`summary`). |
| `meta.insights.timeseries` | Same as insights, plus `metric` | For "View charts" and Account overview charts. |
| `meta.account.overview` | `accountId, datePreset?` | Account overview page: spend, results, top campaigns, opportunity score, recommendations count, issues, learning status counts, spending limit progress. |
| `meta.estimate.audience` | `accountId, targeting: MetaAudienceTargeting, specialAdCategories?, placements?` | `{lower, upper, breadth: "specific" \| "defined" \| "broad", warnings}`: the "Audience definition" gauge. **Export the pure estimator function** (`estimateAudienceSize(state, accountId, targeting)`) from `delivery/` so commands can seed `adSet.audienceSize`. |
| `meta.estimate.dailyResults` | `adSetId? \| {campaign, adSet}` (unsaved draft values) | "Estimated daily results": reach range and results range for the budget/goal/audience, with "Not available" when there's too little data. |
| `meta.recommendations.list` | `accountId, level?, entityId?` | Active recommendations + `opportunityScore`. |
| `meta.learning.status` | `adSetId` | Learning detail: events since edit, window remaining, limited reason, "last significant edit". |
| `meta.experiment.results` | `experimentId` | Per-cell metrics, win probability, winner, lift. |
| `meta.dataset.overview` | `datasetId, from?, to?, eventName?` | Events Manager overview chart + per-event table (browser/server/dedup), EMQ per event, diagnostics, last received. |
| `meta.deliveryInsights` | `adSetId` | Auction diagnostics: audience saturation (frequency trend), auction competition (CPM vs benchmark), auction overlap with other ad sets. |
| `meta.billing.forecast` | `accountId` | Projected spend to the next threshold / bill (optional). |

---

## Part 5: Delivery model notes (delivery team)

The delivery team owns `packages/engine/src/meta/delivery/**` and `packages/engine/src/meta/reporting/**`. `metaTick(draft, ctx, window)` runs every simulated hour after the workspace, market and chaos ticks.

**Per hour, in order:**

1. **Housekeeping.**
   - Complete media processing (`video.status`, `readyAt`).
   - Populate audiences (`populateCompletesAt`; size from the market model and `rule`; `ready` or `too_small` below 100).
   - Resolve product reviews, business verification and political authorization.
   - Run scheduled catalog feed fetches.
2. **Ad review.** For ads with `review.status === "PENDING_REVIEW"` and `completesAt <= window.to`, copy `decision` into the visible status/`reasons` and set `reviewedAt`.
   - Notify on rejection (`ctx.notify({platform:"meta", severity:"error", title:"Your ad was rejected", ref:{kind:"ad", id}})`).
   - Notify on approval only for an ad's first review ("Your ad is now active").
   - Do the same for appeals.
3. **Eligibility.** `model.adCanDeliver(state, ad)` gates every ad: parents active, review approved, schedule, account active, payment method, spending limit. Skip when core `spendableBudget(account) <= 0`. Honor dayparting (lifetime) and the campaign/ad set schedule.
4. **Budget and pacing.**
   - Resolve the budget with `model.resolveBudget` and `effectiveDailyBudget` (budget schedules).
   - Daily budgets: allow up to `DAILY_BUDGET_OVERDELIVERY.maxDailyMultiplier` x daily on a day, but keep the week (Sun-Sat) <= 7x daily.
   - Lifetime budgets: pace the remaining budget over the remaining hours (respecting dayparting), with the same 1.75x day cap.
   - Hourly distribution follows a diurnal curve (low overnight, peaks in the evening).
   - CBO: allocate the campaign budget across ad sets by predicted marginal efficiency, honoring ad set spend limits; write `campaign.budgetAllocation`.
   - Cap spend by the account `spendableBudget`, the campaign `spendCap`, and core balance/spend cap.
5. **Auction.** Compute CPM from:
   - The brand/market profile (`state.brands`, the market system).
   - Location `cpmIndex` and placement `cpmFactor`.
   - Objective/goal (conversion goals pay more CPM), audience breadth (narrow = pricier), seasonality (Q4 / BFCM spike in late November, January dip) and day of week.
   - Creative quality/fatigue (`ad.creativeHealth`), bid strategy constraints (cost cap / bid cap / ROAS goal can **under-deliver** when set too tight; that's the "low bid or cost control" lesson) and chaos noise.
   - Use `ctx.rng` lognormal noise. Learning-phase volatility is `LEARNING_PHASE.learningVolatility` vs `stableVolatility`.
6. **Funnel.**
   - Impressions -> reach (saturating with frequency; respect `frequencyCap` for the Reach goal). Reach model (`delivery/reach.ts`, shared by delivery's 7-day frequency / creative fatigue and by reporting): `reach = P_eff (1 - e^(-I/P_eff)) / 1.08` with an effective pool `P_eff = min(windowPool(targeting pool, days), 11.3 x daily impressions x days^0.25)`, i.e. the auction-eligible slice the budget can win, not the whole Advantage+ audience. Calibrated 2026-11-30 for $100/day broad prospecting: frequency 1.13 (1 day), 1.30 (7 days), 1.81 (30 days), ~3.0 (90 days), independent of budget for broad audiences; small and retargeting audiences hit the targeting-pool cap and saturate faster. Before, the pool grew to ~200M and frequency was pinned at ~1.08 for any window. -> clicks (all) -> link clicks -> landing page views -> funnel events using `STANDARD_EVENTS.funnelStage`, brand AOV and conversion rates.
   - Advantage+ audience/placements generally get cheaper results than narrow manual setups. The effect is modest; don't make it magic.
   - Learning-phase cost penalty is `learningCostPenalty`.
   - Engagement metrics, video metrics (if video media) and messaging/calls/leads depend on the location.
   - Instant-form leads create `MetaLead` records (bounded per form; fake names/emails on `example.com`) and update `leadForm.stats`.
   - App installs and app events.
7. **Attribution and reporting delay.**
   - Each conversion gets a lag (hours to days) and a touch type: link click, engage (social interaction or video >= 5 s) or view.
   - Write windowed keys (`attrKey(metric, window)`), dated by **impression date** (`action_report_time=impression`), with `availableAt = now + lag` (`REPORTING_DELAY`).
   - Click windows are cumulative: a conversion 3 days after the click counts in `@7d_click` and `@28d_click` but not `@1d_click`.
   - After March 2026, social interactions are attributed under `@1d_ev`, not click.
   - The Incremental attribution model reports a fraction of standard conversions (incrementality factor ~0.4-0.8 by audience/brand) under the same keys, prefixed `inc_` (`inc_purchases@7d_click`), or under a single `incremental_<metric>` key. Pick one and document it in `delivery/README.md`.
   - Update dataset `eventStats` (browser/server/dedup per tracked event config, plus organic site traffic), EMQ (from `matchKeys` weights) and diagnostics. Events not tracked by the dataset never fire, so an ad set optimizing for an untracked event gets an issue "No recent activity for this conversion event".
8. **Stats rows.**
   - One total row per ad per day, updated incrementally each hour (find today's row and add to it).
   - Segment rows per family (`META_SEGMENT_FAMILIES`: age_gender, country, region, placement, impression_device) per ad per day.
   - Keep the state small: write segment rows only at the ad level, and roll up ad set/campaign totals at read time.
   - `custom_conversions` use `keys: {customConversionId}`; catalog ads use `keys: {productId}` (top products only).
9. **Spend.** `chargeAccount(account, amount)` for every dollar spent. Update `delivery.*` runtimes (spendToday etc.) at the ad, ad set, campaign and account (`MetaAdAccountSettings.runtime`) levels.
10. **Learning.** Count optimization events (the result metric for the ad set's goal under its attribution setting, counted at conversion time):
    - `eventsSinceStart >= 50` within 7 days of `startedAt` -> `success` (notify optional).
    - 7 days elapsed without reaching 50, or projected not to reach it, -> `learning_limited` with `limitedReason` (small audience if `audienceSize.upper` is small, low budget if budget-capped, low bid if bid-constrained, many ad sets if several ad sets in the account target overlapping audiences, low event volume otherwise) plus `ctx.notify` (warning, "Learning limited").
    - Goals with `learningPhase:false` stay `not_applicable`.
11. **Billing** (`MetaAdAccountSettings.billing`).
    - Accrue `unbilledSpend`. When it reaches `threshold`, or on the monthly billing day, create a `threshold_charge`/`monthly_charge` transaction against the primary method.
    - If the method has `simulateFailure`, the charge **fails**: set `failedPayment`, core `account.status = "unsettled"` and notify "Payment failed".
    - Step the threshold ladder after `chargesPerStep` successes.
    - Chaos `billing_hold` incidents can fail a charge.
12. **Daily (window.dayStart).**
    - Refresh `audienceSize` and custom audience sizes, rankings (needs >=500 impressions; quality vs engagement vs conversion relative to the vertical benchmark) and creative fatigue (frequency-driven).
    - Recompute opportunity score and recommendations (`RECOMMENDATION_TYPES`; each with an `apply` command payload the commands team can run).
    - Expire old recommendations.
    - Update experiments (per-cell results, Bayesian-ish win probability with `ctx.rng`, end early on a winner, complete at `endTime`, notify).
    - Expire custom audiences unused for 2 years.
    - Seed/refresh `adLibrary` competitor entries from market brands in the same vertical (bounded ~100).
13. **Automated rules.** Evaluate active rules on their schedule (continuously = every tick, daily = dayStart, custom = dayparts) or when `runRequestedAt` is set.
    - Apply actions **directly to entities** (status/budget/bid), the way Meta's rules write live changes, not drafts.
    - Add a history entry and notify when `notify.onAction` is set.
    - Budget changes respect `minBudget`/`maxBudget` and `frequencyHours`.
14. **Delivery status.** Write `delivery.status` for touched entities from `model.computeDeliveryStatus` (the UI can also compute it live).
    - Add delivery issues (`source:"delivery"`) such as "Ad set budget spent", "Low delivery: audience too narrow", "Conversion event has no activity" or "Payment failed".
    - Clear them when resolved.
15. **Notifications** (`platform:"meta"`, with `ref`):
    - Ad rejected or approved.
    - Learning limited.
    - Campaign completed.
    - Account spending limit reached (and at 90%).
    - Payment failed / payment succeeded (threshold charge receipt).
    - Audience ready.
    - Test complete.
    - Rule ran.

**Determinism:** use only `ctx.rng` (fork per entity: `ctx.rng.fork(adId)`) and `window`/`ctx.now`. Keep ticks cheap: skip accounts without active entities quickly.

---

## Part 6: UI route map and ownership split

All routes live under `apps/web/src/app/(sim)/meta/**`. The sim bar comes from the shell layout. The account is selected by the query param **`?act=<digits>`** (like Ads Manager); use `actParam(accountId)` / `accountFromAct(act)` from the engine model. With no `act`, use the first Meta account, or show "Create an ad account" (the shell's onboarding).

Every page shows the platform surface label **"Meta Ads (simulated)"** in the top bar (ui-manage's layout does this).

Engine helpers are exported from `packages/engine/src/meta/index.ts`. Until the foundation adds it to the package entry (see open issues), import with a relative path or a `@paperbid/engine` re-export once available.

### 6.1 Route map

| Route | Mirrors | Owner |
|---|---|---|
| `meta/layout.tsx` | Ads Manager shell: left nav rail (Ads Manager, Account overview, Campaigns, Audiences, Events Manager, Ads Reporting, Billing, Business settings, All tools), account switcher, top bar with "Meta Ads (simulated)", search, notifications bell for Meta notifications, help | **ui-manage** |
| `meta/page.tsx` | redirect to `/meta/adsmanager/manage/campaigns` | **ui-manage** |
| `meta/adsmanager/account_overview/page.tsx` | business.facebook.com/latest/ads_manager/account_overview | **ui-manage** |
| `meta/adsmanager/manage/campaigns/page.tsx` | adsmanager/manage/campaigns | **ui-manage** |
| `meta/adsmanager/manage/adsets/page.tsx` | adsmanager/manage/adsets | **ui-manage** |
| `meta/adsmanager/manage/ads/page.tsx` | adsmanager/manage/ads | **ui-manage** |
| `meta/adsmanager/manage/edit/page.tsx` | adsmanager/manage/campaigns/edit (full-screen edit/creation view; params `?act=&selected_campaign_ids=&selected_adset_ids=&selected_ad_ids=&new=1`) | **ui-create** |
| `meta/adsmanager/reporting/page.tsx`, `meta/adsmanager/reporting/[reportId]/page.tsx` | Ads Reporting (saved reports list, pivot/trend views) | **ui-manage** |
| `meta/adsmanager/history/page.tsx` | Activity history | **ui-manage** |
| `meta/adsmanager/opportunities/page.tsx` | Opportunity score and recommendations | **ui-manage** |
| `meta/notifications/page.tsx` | Notifications | **ui-manage** |
| `meta/all_tools/page.tsx` | "All tools" menu | **ui-manage** |
| `meta/account_quality/page.tsx` | Account quality (restrictions, rejected ads and appeals list) | **ui-manage** |
| `meta/adsmanager/audiences/page.tsx` (+ dialogs) | Audiences (custom, lookalike, saved) | **ui-create** |
| `meta/events_manager/page.tsx` | Events Manager: data sources list | **ui-create** |
| `meta/events_manager/datasets/[datasetId]/[tab]/page.tsx` | tabs `overview`, `test_events`, `diagnostics`, `history`, `settings` | **ui-create** |
| `meta/events_manager/custom_conversions/page.tsx` | Custom conversions | **ui-create** |
| `meta/events_manager/connect/page.tsx` | "Connect data" flow (pixel / CAPI / partner / offline) | **ui-create** |
| `meta/commerce/page.tsx`, `meta/commerce/catalogs/[catalogId]/[tab]/page.tsx` | Commerce Manager: tabs `items`, `sets`, `data_sources`, `events`, `issues`, `settings` | **ui-create** |
| `meta/instant_forms/page.tsx`, `meta/instant_forms/[formId]/page.tsx` | Instant forms library + form builder | **ui-create** |
| `meta/leads_center/page.tsx` | Leads Center | **ui-create** |
| `meta/experiments/page.tsx`, `meta/experiments/new/page.tsx`, `meta/experiments/[experimentId]/page.tsx` | Experiments (A/B test, lift) | **ui-create** |
| `meta/adsmanager/rules/page.tsx` | Automated rules (list + create/edit dialog + history) | **ui-create** |
| `meta/billing_hub/[tab]/page.tsx` | Billing and payments: tabs `payment_activity`, `payment_methods`, `settings` (spending limit, payment model) | **ui-create** |
| `meta/adsmanager/settings/page.tsx` | Ad account settings (defaults, attribution default, placement exclusions, brand safety) | **ui-create** |
| `meta/business_settings/[section]/page.tsx` | Business settings: `info`, `people`, `ad_accounts`, `pages`, `instagram_accounts`, `apps`, `datasets`, `catalogs`, `domains`, `brand_safety`, `ad_authorizations` | **ui-create** |
| `meta/media_library/page.tsx` | Media library (images/videos upload, rename, delete, "used in") | **ui-create** |
| `meta/ads_library/page.tsx` | Ad Library (public search UI, lighter "public site" look) | **ui-create** |

### 6.2 Component folders

| Folder | Owner | Contents |
|---|---|---|
| `apps/web/src/components/meta/manage/**` | **ui-manage** | Nav rail, top bar, account switcher, tables (campaigns/ad sets/ads) with toggles, inline budget edit, Delivery column (status dot, learning progress, issues tooltip), Actions column, column picker + presets, breakdown menu, date picker, filters/search, charts panel, account overview widgets, reporting pivot, activity history, notifications, opportunity score panel, **publish bar** (`publish-bar.tsx`) and **Review and publish dialog** (`review-publish-dialog.tsx`), and the shared Meta primitives (`manage/ui/*`: button, toggle, dropdown, tooltip, dialog, tabs, badges in the Meta look). |
| `apps/web/src/components/meta/create/**` | **ui-create** | Objective dialog (`create-campaign-dialog.tsx`), full **edit panel** (`edit-panel.tsx`), campaign/ad set/ad form sections, audience editor (Advantage+ audience, suggestions, detailed targeting browser, locations with radius, custom audience picker), placements editor, budget & schedule (incl. budget scheduling, dayparting), bid strategy, attribution, ad creative editor (format, media picker, text options, CTA, destination, enhancements, carousel cards), **ad preview** (`ad-preview.tsx`), audiences pages, Events Manager, catalogs, instant form builder, leads center, experiments, rules, billing, settings, business settings, media library, Ad Library. |
| `apps/web/src/lib/meta/manage/**` | **ui-manage** | Hooks: `useMetaAccountId()` (reads `?act=`), table state, formatting. ui-create **may import** (read-only) `useMetaAccountId`. |
| `apps/web/src/lib/meta/create/**` | **ui-create** | Form state helpers, validation display mapping (SimError.field -> input). |

**Cross-team imports (allowed, read-only, fixed contracts):**

- ui-manage imports **`MetaEditPanel`** from `components/meta/create/edit-panel.tsx`, **`CreateCampaignDialog`** from `components/meta/create/create-campaign-dialog.tsx` and **`AdPreview`** from `components/meta/create/ad-preview.tsx`.
- ui-create imports **`MetaPublishBar`** from `components/meta/manage/publish-bar.tsx` (bottom of the full-screen edit view) and **`useMetaAccountId`** from `lib/meta/manage/account.ts`.
- ui-create may use the `manage/ui/*` primitives read-only, or build its own under `create/ui/*`. Neither team edits the other's files.

### 6.3 Fixed component contracts

```ts
// apps/web/src/components/meta/create/edit-panel.tsx  (owner: ui-create)
"use client";
export interface MetaEditPanelProps {
  accountId: string;                       // "act_..."
  /** What is being edited. Multi-select edit of the same level is supported (shared fields only). */
  selection: { level: "campaign" | "adset" | "ad"; ids: string[] };
  /** "panel": slides in over the table (ui-manage tables). "fullscreen": the /meta/adsmanager/manage/edit page
   *  with the left tree (campaign > ad sets > ads) and the preview column. */
  layout: "panel" | "fullscreen";
  /** "create" right after the objective dialog (entities are new drafts), "edit" otherwise. */
  mode: "create" | "edit";
  /** User navigated the tree (e.g. clicked an ad set). The host updates the URL / selection. */
  onSelectionChange?(selection: { level: "campaign" | "adset" | "ad"; ids: string[] }): void;
  /** Close button / Escape. Drafts are already saved (every change dispatches with asDraft: true). */
  onClose(): void;
  /** After a successful meta.drafts.publish from inside the panel. */
  onPublished?(result: { published: { level: "campaign" | "adset" | "ad"; id: string }[] }): void;
}
export function MetaEditPanel(props: MetaEditPanelProps): React.JSX.Element;

// apps/web/src/components/meta/create/create-campaign-dialog.tsx  (owner: ui-create)
export interface CreateCampaignDialogProps {
  accountId: string;
  open: boolean;
  onClose(): void;
  /** Called after meta.campaign.createWithChildren succeeds; host opens the edit view/panel. */
  onCreated(ids: { campaignId: string; adSetId: string; adId: string }): void;
}
export function CreateCampaignDialog(props: CreateCampaignDialogProps): React.JSX.Element;

// apps/web/src/components/meta/create/ad-preview.tsx  (owner: ui-create)
export interface AdPreviewProps {
  accountId: string;
  /** Preview a saved ad (with draft overlay) or an unsaved creative. */
  adId?: string;
  creative?: import("@paperbid/engine").MetaState["ads"][string]["creative"];
  identity?: { pageId: string | null; instagramAccountId: string | null };
  placement?: string;                       // MetaPlacementPosition; default "facebook:feed"
  size?: "sm" | "md" | "lg";
}
export function AdPreview(props: AdPreviewProps): React.JSX.Element;

// apps/web/src/components/meta/manage/publish-bar.tsx  (owner: ui-manage)
export interface MetaPublishBarProps {
  accountId: string;
  /** Hide when there are no drafts (default true). */
  autoHide?: boolean;
  onPublished?(result: { published: { level: "campaign" | "adset" | "ad"; id: string }[] }): void;
}
export function MetaPublishBar(props: MetaPublishBarProps): React.JSX.Element | null;
// Uses meta.drafts.list / meta.drafts.validate, dispatches meta.drafts.publish / meta.drafts.discard,
// and opens the Review and publish dialog.

// apps/web/src/lib/meta/manage/account.ts  (owner: ui-manage)
export function useMetaAccountId(): string | null;   // from ?act=, falls back to first Meta account
```

### 6.4 UX behavior notes for both UI teams

- Every change in the edit panel dispatches `meta.*.update` with `asDraft: true` (debounced around 500 ms). Show "Draft saved" quietly, the way Ads Manager autosaves.
- Show `SimError.field` errors inline next to the input. Show warnings from `meta.drafts.validate` as yellow notices (e.g. learning-phase reset warnings: "This edit will cause your ad set to re-enter the learning phase").
- Recommended-length overruns are warnings, not errors (truncated in the preview).
- Toggling on/off in tables dispatches `meta.entities.setStatus` (immediate). A row with a draft shows its delivery status plus an "In draft" chip.
- Chaos UI incidents (`ui_*`) are rendered through the shell's glitch components. The tables (ui-manage) must honor `ui_blank_table`, `ui_columns_reset` and `ui_stale_data`. The publish flow (both teams) must honor `ui_spinner_hang` and `ui_toast_error`.
- Coaching hints (`settings.coaching`) are optional, small and dismissable. Never auto-fix the learner's setup.

---

## Part 7: Team file ownership summary

| Path | Owner |
|---|---|
| `packages/engine/src/meta/types.ts`, `model.ts`, `index.ts`, `spec/**`, `docs/platforms/meta.md` | meta-spec (frozen for stage 2; request changes) |
| `packages/engine/src/meta/commands/**` | meta commands team |
| `packages/engine/src/meta/delivery/**`, `packages/engine/src/meta/reporting/**` | meta delivery team |
| `apps/web/src/app/(sim)/meta/**` per 6.1 | ui-manage / ui-create |
| `apps/web/src/components/meta/manage/**`, `apps/web/src/lib/meta/manage/**` | ui-manage |
| `apps/web/src/components/meta/create/**`, `apps/web/src/lib/meta/create/**` | ui-create |

## Sources (verified 2026-11)

- Advantage+ campaign experience (Marketing API): https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns.md
- ASC/AAC deprecation (v25): https://developers.facebook.com/blog/post/2026/02/13/asc-and-aac-deprecation-mapi-v25/
- Ads Insights API metric availability updates (attribution windows removed 2026-01-12): https://developers.facebook.com/blog/post/2025/10/16/ads-insights-api-metric-availability-updates/
- Click attribution redefined (March 2026): https://ppc.land/meta-rewrites-click-attribution-rules-finally-aligning-with-google-analytics/
- Meta attribution in 2026: https://www.jonloomer.com/meta-ads-attribution-2026/
- Special ad categories: https://developers.facebook.com/docs/marketing-api/audiences/special-ad-category
- EU political ads ended: https://about.fb.com/news/2025/07/ending-political-electoral-and-social-issue-advertising-in-the-eu/ and https://developers.facebook.com/blog/post/2025/10/06/prohibiting-ads-about-social-issues-elections-or-politics-from-running-in-the-eu-due-to-regulation/
- Advantage+ creative enhancements, v22 changes: https://developers.facebook.com/blog/post/2025/01/17/marketing-api-v22-impacts-to-advantage-plus-creative-enhancements/
- Budgets (Marketing API): https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/budgets ; minimum budgets endpoint: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/minimum_budgets.md
- Learning phase threshold discussion: https://www.jonloomer.com/learning-phase/ ; https://ppc.land/meta-says-ad-sets-under-50-weekly-conversions-cost-28-more-per-purchase/
- AEM changes: https://www.jonloomer.com/qvt/the-changes-to-aem-and-conversion-campaigns/
- Ad specs (secondary, 2026): https://buffer.com/library/facebook-ad-specs/
- Meta Business Help Center articles cited per constant in `packages/engine/src/meta/spec/*.ts`.

> Citation re-check (verified 2026-11-30): the Business Help Center returns an error page to curl and headless fetches, so every `facebook.com/business/help/<id>` link in the spec headers was re-read through Meta's own Help Center search API (the help article tool of the official Meta Ads connector), which returns each article's text and URL. Confirmed links are marked confirmed; links that no longer surface were replaced with the article Meta now serves; anything still unchecked is marked UNCONFIRMED with the reason, in the file header where it is cited. Value discrepancies found in that re-check are now fixed in the spec and engine: the top Page ad limit tier is 20,000 ads, not 10,000 ([766697140509126](https://www.facebook.com/business/help/766697140509126)); new lookalikes no longer pick a country, are sized on the ad set's own locations and can take up to 3 days to populate ([465262276878947](https://www.facebook.com/business/help/465262276878947)); Sales, Leads and App promotion no longer offer manual placement selection, only exclusions in the ad account's placement controls by objective, while Awareness, Traffic and Engagement keep manual placements ([1546753450586085](https://www.facebook.com/business/help/1546753450586085), [175741192481247](https://www.facebook.com/business/help/175741192481247)); "Allow limited spending to excluded placements" lets up to 5% of the budget reach excluded placements when that's likely to improve performance, for Sales, Leads, Traffic, Engagement and App promotion, on by default in Ads Manager and off by default in the Marketing API (`placement_soft_opt_out`) ([754604704121371](https://www.facebook.com/business/help/754604704121371), [1462437878221374](https://www.facebook.com/business/help/1462437878221374), [developers blog 2025-10-08](https://developers.facebook.com/blog/post/2025/10/08/introducing-limited-spend-on-excluded-placements-in-marketing-api/)); learning limited causes include high auction overlap and an infrequent optimization event ([269269737396981](https://www.facebook.com/business/help/269269737396981)); no Help Center page or Ad Account API reference states a minimum for the account spending limit, so the sim no longer enforces a $100 floor there ([203321833042958](https://www.facebook.com/business/help/203321833042958)), while the Marketing API Campaign reference does state a $100 minimum for a campaign `spend_cap` ([ad-campaign-group](https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group)), which the sim enforces. The two values Meta doesn't publish are no longer claimed (2026-12-01): Event Match Quality shows only the 0-10 score and Meta's 6.0+ recommendation, with no Poor/OK/Good/Great bands ([765081237991954](https://www.facebook.com/business/help/765081237991954) and [1541268312717919](https://www.facebook.com/business/help/1541268312717919) name none, re-searched through the connector's Help Center search), and minimum budgets come from a `minimum_budgets`-style table per currency whose amounts are labelled sim values ([203183363050448](https://www.facebook.com/business/help/203183363050448)).
