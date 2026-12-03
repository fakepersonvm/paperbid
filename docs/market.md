# Market model

The market model is what both simulated platforms deliver against: the business being advertised (a **Brand**), its economics and funnel, its audience on Meta, its keyword universe on Google, its fictional competitors, and the daily market conditions (seasonality, Q4 auction pressure, competitor pushes) that move CPMs, CPCs, search volume and conversion rates.

Code lives in `packages/engine/src/market/` (engine, deterministic) and `apps/web/src/lib/market/` (bring-your-own business via DataForSEO). Bundled creatives live in `apps/web/public/brands/<brandId>/`.

The sim starts on **Monday 2026-11-30 (Cyber Monday)**, so a learner's first day is one of the most expensive auction days of the year. That is intentional and the conditions model reflects it.

## Files

| File | What it holds |
|---|---|
| `market/types.ts` | `Brand`, `FullBrand` and every profile type (Meta, Google, funnel, policy, market state) |
| `market/benchmarks.ts` | Vertical benchmarks with sources, placement/objective factors, the retail calendar, Keyword Planner volume buckets |
| `market/meta-taxonomy.ts` | Simulated detailed targeting catalog (interests, behaviors, demographics with US size ranges), countries, US states, metros |
| `market/keywords.ts` | `getKeywordData`, `queryVariantsFor`, `keywordIdeas`, normalization and similarity |
| `market/audience.ts` | `estimateMetaAudience` |
| `market/conditions.ts` | Daily market tick, `marketConditions`, `dailySearchVolume`, `upcomingEvents`, `hourlyDemandShare` |
| `market/build.ts` | `defineBrand` (fictional specs to FullBrand), keyword universe expansion, Meta profile builder, GTINs |
| `market/complete.ts` | `completeBrand` for partial / BYO brands |
| `market/schema.ts` | zod schema for `brand.add` |
| `market/brands/*.ts` | The ten fictional brands |
| `market/index.ts` | The `market` system (commands, queries, tick) and the public helper exports |
| `apps/web/src/lib/market/byo.ts` | `buildByoBrand(input, creds)` |
| `apps/web/src/lib/market/dataforseo.ts` | Minimal DataForSEO client and endpoint allow-list |
| `apps/web/src/lib/market/keys.ts` | `localStorage["paperbid:keys"]` helpers |
| `apps/web/src/app/api/market/dataforseo/route.ts` | Stateless pass-through proxy (fallback only) |
| `apps/web/src/lib/market/assets/generate-brand-svgs.mjs` | Regenerates every bundled SVG creative |

## The Brand

`Brand` keeps the original fixed fields (`id, name, source, vertical, description, website, aov`) and adds optional profiles. Every brand stored by `brand.addFictional` or `brand.add` is a `FullBrand` (all profiles present); narrow with `asFullBrand(brand)`.

| Field | Contents |
|---|---|
| `businessModel`, `primaryConversion` | e.g. `local_service` + `call`, `saas` + `lead`, `app` + `install` |
| `identity` | business name (25 chars for Google), tagline, colors, logo path, Page name, Instagram handle, domain, phone, address |
| `economics` | AOV, gross margin, 12-month LTV, repeat rate, lead-to-customer rate, lead value, break-even CPA, target ROAS |
| `landingPage` | quality 1-10 (Google landing page experience), mobile LCP seconds, bounce rate, pixel/tag installed |
| `funnel` | Meta standard events + Google conversion action categories with cumulative rates per link click, Meta CVR, search CVR, brand search CVR, call share, optional downstream offline stage (qualified lead, funded loan, trial to paid) |
| `conversionLag` | share of conversions by day after click (sums to 1), median days, same-session share |
| `seasonality` | Jan..Dec index, Sun..Sat index, 24-hour demand curve, Q4 sensitivity (0-1), brand events with date ranges |
| `catalog` | SKUs with price, sale price, availability, GTIN-12 (valid check digit), Google product category, product type, image, attributes, popularity, margin |
| `creatives` | bundled images (1:1, 4:5, 9:16, 1.91:1), primary texts, headlines (30 chars), descriptions (90), long headlines (90), CTAs, sitelinks, callouts, structured snippets. Each brand includes at least one copy example marked `policyRisk` with a note, for teaching |
| `competitors` | fictional names and domains, aggressiveness, monthly budget per platform, positioning, whether they bid on your brand, overlap |
| `meta` | home-country adults, countries, US states, local radius audience, age/gender distribution of best customers, interests and behaviors with size ranges and affinity, CPM/CTR/delivery share per placement, objective factors, blended CPM/CTR, creative fatigue parameters, app store data |
| `google` | location code/name, keyword universe (150-300), waste themes, suggested negatives, phrase suffixes, Display/YouTube/Shopping/Demand Gen baselines, typical impression share |
| `policy` | risk level, Meta special ad categories, notes, risky phrases, relevant Google and Meta policy areas, whether verification is required |
| `market` | evolving state: random-walk components, competitor events, last 120 days of realized conditions |
| `dataSource` | for BYO: provider, fetch time, endpoints, cost |

Each fictional brand is about 120-210 KB of JSON, mostly the keyword universe. A workspace with two brands after 90 days stays under 600 KB of brand data (tested).

### Keyword data

`KeywordData` mirrors Keyword Planner: `monthlyVolume` (rounded to Keyword Planner's buckets such as 880, 1,000, 1,300 ... 9,900, 12,100), `lowTopBid` / `highTopBid` (top of page bid low and high range), `competition` (`LOW` / `MEDIUM` / `HIGH`) and `competitionIndex` (0-100). It adds what the simulator needs: `intent`, `branded`, `competitorBrand`, `theme` (suggested ad group), `seasonality`, `lpRelevance` (how well the landing page matches), `expectedCtr` at top position, `cvrMult` (vs the brand's search CVR) and `variants` (search queries the keyword matches).

A `QueryVariant` has `query`, `relevance` (0-1; below 0.3 means wasted spend), `share`, `minMatch` (the loosest match type that matches it) and an optional `waste` reason ("Job seeker", "DIY / informational", "Store visit intent (online-only brand)") for coaching.

## Fictional brands

| id | Brand | Vertical / model | Location | Why it's in the set |
|---|---|---|---|---|
| `northloop` | Northloop | DTC apparel, ecommerce | US | Shopping + Advantage+ catalog ads, full Q4 exposure, an out-of-stock SKU |
| `greenquell-labs` | Greenquell Labs | Supplements, subscription | US | Policy-risky: health claims, before/after, personal attributes, 18+ |
| `brazoswick-plumbing` | Brazoswick Plumbing | Local plumber, calls + leads | Houston TX (The Woodlands / Conroe) | Call ads, $20-55 CPCs, city keywords, "Brown Friday", freeze events |
| `remitrove` | Remitrove | B2B SaaS, demo leads | US | Long lag, weekday-heavy demand, informational keyword traps, year-end freeze |
| `tempowyn` | Tempowyn | Fitness app, installs | US | App promotion, iOS/Android, New Year surge |
| `cocina-zarzalito` | Cocina Zarzalito | Restaurant, orders/calls/directions | Austin TX | Tiny radius, lunch/dinner hourly peaks, alcohol (21+), catering |
| `mesavane-home-lending` | Mesavane Home Lending | Mortgage broker, leads | Phoenix AZ | Special ad categories (Financial products and services + Housing), high CPCs |
| `scrivlane-academy` | Scrivlane Academy | Online course, webinar funnel | US | Income-claim policy risk, "copywriter jobs" waste |
| `brindlebowl` | Brindlebowl | Pet food subscription | US | Subscription offer terms, Shopping, starter-box sale price |
| `dustwren-cleaning` | Dustwren Cleaning | Home cleaning, bookings + calls | Charlotte NC | Bookings, Employment category for hiring ads, services not offered |

All names, domains, phone numbers (555) and competitors are fictional. Every template whose old id carried a real business's name was renamed on 2026-12-02 (`verdant-labs` to `greenquell-labs`, `bayou-city-plumbing` to `brazoswick-plumbing`, `ledgerly` to `remitrove`, `pacepal` to `tempowyn`, `lucias-cocina` to `cocina-zarzalito`, `keystone-lending` to `mesavane-home-lending`, `inkwell-academy` to `scrivlane-academy`, `hearth-hound` to `brindlebowl`, `tidy-nest` to `dustwren-cleaning`); `brand.addFictional` still accepts the old ids, and saved workspaces are migrated on load (schema 3, `core/migrate.ts`). Every brand and competitor name was checked against web search and DNS on 2026-11-30 (see `packages/engine/src/market/brands/domains.test.ts`). Google location codes are real Google Ads geo target constants, verified against `geotargets-2026-10-06.csv` from https://developers.google.com/google-ads/api/data/geotargets (2840 United States, 1026481 Houston, 1026201 Austin, 1013462 Phoenix, 1021048 Charlotte; verified 2026-11).

### How the keyword universe is built

Each brand spec lists keyword groups (theme, intent, landing-page relevance, CVR multiplier, optional seasonality) with head terms `[text, volume, lowBid, highBid]`, plus long-tail modifiers (`best {kw}`, `{kw} near me`, `{kw} the woodlands`, `{kw} for women` ...). `buildKeywordUniverse` adds brand terms (brand, reviews, promo code / phone number / login / pricing), competitor terms (name, reviews, alternative / near me / discount code, "X vs Y"), then fills the long tail round-robin across themes until the target size. Variants are derived from the text (plural/singular, a misspelling, reorders, phrase extensions, waste modifiers). Everything is deterministic (FNV hash), no randomness at import time.

Some groups are deliberately traps: Remitrove's "what is accounts payable" (18,100 searches, 0.25 relevance), Dustwren's "carpet cleaning" (not offered), Scrivlane's "copywriter jobs", Tempowyn's "pace calculator".

## Benchmarks (US, 2025-2026)

Baselines are non-Q4, cold prospecting. Values are rounded approximations of published reports; individual keyword data drive Google delivery.

| Vertical | Meta CPM | Meta link CTR | Meta CVR | Search CPC | Search CTR | Search CVR | Report industry |
|---|---|---|---|---|---|---|---|
| DTC apparel | $11.80 | 1.22% | 1.52% | $1.45 | 6.8% | 3.1% | Apparel / Fashion & Jewelry |
| Supplements | $13.20 | 1.08% | 1.85% | $2.10 | 6.2% | 3.4% | Health & Fitness |
| Home services | $9.60 | 0.92% | 6.8% | $7.85 | 5.3% | 10.2% | Home & Home Improvement |
| B2B SaaS | $18.50 | 0.68% | 2.6% | $6.90 | 5.2% | 4.4% | Business Services |
| Mobile app | $9.20 | 1.18% | 27% (install) | $1.15 | 5.0% | 16% | Health & Fitness apps |
| Restaurant | $7.60 | 1.42% | 4.6% | $2.06 | 7.4% | 7.2% | Restaurants & Food |
| Mortgage | $16.20 | 0.84% | 5.8% | $11.80 | 6.1% | 4.5% | Finance & Insurance / Real Estate |
| Online course | $12.40 | 1.12% | 9.2% (lead) | $3.20 | 6.4% | 6.2% | Education & Instruction |
| Pet subscription | $12.60 | 1.21% | 2.1% | $1.95 | 7.1% | 4.8% | Animals & Pets |
| Home cleaning | $9.10 | 1.01% | 6.4% | $5.60 | 6.0% | 9.4% | Personal Services |

Anchors and sources (verified 2026-11):

- Google Search, all industries: average CPC $5.26, CVR 7.52%, CPL $70.11 (LocaliQ / WordStream 2025 benchmarks, Apr 2024 - Mar 2025). 2026 report: median CPC $5.42, CVR 8.18%, CPL $66.69 (first CPL decline in five years). Lowest CPLs: auto repair $28.50, restaurants & food $30.27. Highest: legal $131.63, furniture $121.51, business services $103.54.
  - https://www.wordstream.com/blog/2025-google-ads-benchmarks
  - https://www.wordstream.com/blog/2026-google-ads-benchmarks
  - https://www.wordstream.com/google-ads-industry-benchmarks-lookup
  - https://searchengineland.com/google-ads-costs-keep-rising-but-conversion-rates-improved-in-2025-451167
- Meta, all industries (WordStream 2026, ~1,800 US campaigns): traffic campaigns median CTR 1.93%, CPC $0.60; lead campaigns median CTR 2.70%, CPC $1.80, CVR 8.54%. 2025: traffic CPC average $0.70, Finance & Insurance highest at $1.22.
  - https://www.wordstream.com/blog/facebook-ads-benchmarks-2026
  - https://wordstream.com/blog/facebook-ads-benchmarks-2025
- Meta ecommerce purchase CVR: apparel ~1.49%, beauty ~1.76%, home & garden ~1.22% (https://www.triplewhale.com/blog/facebook-ads-benchmarks).
- Meta CPM in Q4: November 2025 average ~$16.06 (https://www.shopify.com/blog/facebook-ads-cost). Black Friday week median CPM +59% over September, Black Friday day +84%, Cyber week +31% (Lebesgue 2025 panel, https://lebesgue.io/facebook-ads/are-meta-ads-worth-it-black-friday).
- Meta US reachable adults: ~238M deduplicated Facebook + Instagram ad reach (approximation from DataReportal 2025 figures).

Placement factors (relative CPM / CTR / Advantage+ delivery share) and objective factors (Awareness, Traffic, Engagement, Leads, App promotion, Sales) are in `benchmarks.ts`. Reels and Stories are cheaper but click less; Audience Network is cheap with low-quality clicks; Facebook Feed is the most expensive and clicks best.

## Market conditions

Every simulated midnight the market tick (`marketSystem.tick`, which runs before `meta` and `google`) advances each brand and appends a `DailyConditions` record to `brand.market.history` (bounded to 120 days). Brands added mid-day get today's record immediately.

For a brand on a date:

- **Retail calendar** (`retailCalendar(date)`, any year): Q1 dip (CPM about -20% in early January), Valentine's and Mother's Day bumps, a mid-July marketplace sales event, US election-year political spend Oct 1 to Election Day (2026 is a midterm year, so October 2026 is crowded), and the BFCM window computed from Thanksgiving: Black Friday week 1.5x, Thanksgiving 1.58x, **Black Friday 1.84x**, Cyber Weekend 1.62x, **Cyber Monday 1.70x**, Cyber Week extensions, Green Monday, the holiday shipping cutoff, Christmas, then a post-holiday slump.
- **Q4 sensitivity** scales exposure. Meta CPM pressure uses `0.25 + 0.75 x q4Sensitivity` because the auction is shared: even a B2B brand pays more on Black Friday. Retail purchase demand uses `q4Sensitivity²`, so a plumber's demand doesn't spike on Cyber Monday but apparel's does. Google CPCs feel 45% of Meta's retail pressure.
- **Brand seasonality and events**: monthly index, weekday index, brand events (Brown Friday for the plumber, New Year resolutions for fitness and supplements, Cinco de Mayo for the restaurant, year-end budget freeze for SaaS).
- **Day of week**: cost factor (weekend inventory slightly cheaper) and brand weekday demand (B2B weekend searches are about 40% of a weekday).
- **Competitor events**: each day each competitor may start a promo push, budget surge, pullback, price cut or brand-bidding run (probability rises with aggressiveness and in Q4). Events raise or lower cost and can dent CVR. Rarely a new advertiser enters the auction.
- **Random walk**: AR(1) on log scale (daily noise about 3-4%, half-life about 4 days) for Meta CPM, Google CPC and demand.

`DailyConditions` holds `meta {cpmIndex, ctrIndex, cvrIndex}`, `google {cpcIndex, volumeIndex, ctrIndex, cvrIndex, competitionIndex}`, `demandIndex` and the active event names. All indices are relative to the brand's baseline (1 = normal).

## Helpers for platform teams

Import inside the engine from `../market/index.ts`. All helpers are pure and deterministic.

```ts
import { marketConditions, dailySearchVolume, getKeywordData, queryVariantsFor, estimateMetaAudience, competitorsFor, asFullBrand } from "../market/index.ts";

const brand = asFullBrand(state.brands[account.brandId]);
const today = dateOf(ctx.now);

// Meta: CPM for a placement and objective today
const mc = marketConditions(state, "meta", today, brand.id);
const cpm = brand.meta.byPlacement.instagram_reels.cpm * brand.meta.byObjective.OUTCOME_SALES.cpmMult * mc.costIndex;
const ctr = brand.meta.byPlacement.instagram_reels.ctr * mc.ctrIndex * audience.affinity;

// Google: searches for a keyword today, then the search terms it matched
const kd = getKeywordData(brand, "[water heater repair]");
const searches = dailySearchVolume(state, brand, kd, today);           // don't multiply by volumeIndex yourself
const terms = queryVariantsFor(brand, kd.text, "broad").variants;     // shares sum to 1; relevance < 0.3 = waste
const gc = marketConditions(state, "google", today, brand.id);
const cpc = kd.highTopBid * 0.7 * gc.costIndex;

// Meta audience estimate for the ad set panel
const est = estimateMetaAudience(brand, { locations: { countries: ["US"] }, ageMin: 25, ageMax: 54, genders: "all", interests: ["Running"], advantagePlusAudience: true });
// est.lower / est.upper -> "Estimated audience size: 12,000,000 - 14,000,000"; est.affinity -> CTR/CVR lift

// Auction insights
const rivals = competitorsFor(brand, "google", today);  // pressure, impressionShareHint, activeEvents
```

| Helper | Returns |
|---|---|
| `marketConditions(state, platform, date, brandId?)` | `PlatformConditions`: `costIndex` (Meta CPM / Google CPC), `ctrIndex`, `cvrIndex`, `volumeIndex`, `demandIndex`, `competitionIndex`, `events`, `realized`. Without `brandId`: average over brands (or the bare calendar if none). Dates outside history are projected (calendar + competitor events + decayed walk). |
| `dailySearchVolume(state, brand, keyword, date)` | Expected searches that day: Keyword Planner monthly average x the keyword's normalized seasonality / days in month x the day's non-monthly factors. `volumeIndex` already contains the monthly curve, so use this to avoid double counting. |
| `getKeywordData(brand, text)` | `EstimatedKeywordData` for any text (`[exact]` / `"phrase"` syntax accepted). Unknown keywords are estimated from the most similar known ones: long-tail volume decay (x0.3 per extra word), bids, intent; waste modifiers drop relevance; brand and competitor names detected; off-topic text gets tiny volume and ~0.05 relevance. Includes `estimated`, `confidence`, `basedOn`, `waste`. |
| `queryVariantsFor(brand, text, matchType)` | `{keyword, matchType, monthlyReach, variants}`. Exact: the keyword plus close variants (plurals, misspellings, same-meaning reorders). Phrase: adds longer queries that contain the keyword. Broad: adds related queries in the theme, competitor names and waste queries. Shares sum to 1; the keyword itself is first. |
| `keywordIdeas(brand, seeds, {limit, includeBrand})` | Keyword Planner "Discover new keywords" ideas ranked by relevance to seeds then volume. |
| `estimateMetaAudience(brand, input)` | `{lower, upper, estimate, status, label, warnings, breakdown, affinity, restricted}`. Handles countries / US states / metros / radius around the brand, age 18-65+, gender (`"all"`, names, or API ids 1/2), detailed targeting (OR), narrowing groups (AND), exclusions, custom and lookalike audiences, Advantage+ audience (expands), placements (platform reach), and special ad category rules (age 18-65+, all genders, min 15-mile radius, no exclusions / narrowing / lookalikes). Below 1,000 people is `too_narrow`. |
| `competitorsFor(brand, platform, date?)` | Competitors with spend on the platform, `pressure` 0-1, `impressionShareHint`, `activeEvents`. |
| `hourlyDemandShare(brand, hour)` | Share of a day's demand in an hour. |
| `upcomingEvents(brand, from, days)` | Calendar and brand events ahead, with cost and demand indices, for coaching banners. |
| `META_TARGETING_CATALOG`, `searchTargeting(q)`, `findTargeting(idOrName)` | Detailed targeting options with paths like `Interests > Fitness and wellness > Running` and US size ranges. |
| `VERTICALS`, `retailCalendar`, `roundVolume`, `completeBrand`, `asFullBrand` | Benchmarks and utilities. |

Delivery notes for platform teams:

- Meta creative fatigue: when an ad's 7-day frequency exceeds `meta.creativeFatigue.frequencyThreshold`, multiply CTR by `max(minMultiplier, 1 - ctrDecayPerFrequency x (freq - threshold))`; recovery half-life is `recoveryHalfLifeDays` without delivery.
- Conversions: spread each day's conversions over `conversionLag.byDay` and use `funnel.steps` for upper-funnel events. `funnel.downstream` describes offline conversions (qualified leads, funded loans) for offline conversion imports.
- Calls: `funnel.callShare` of conversions are phone calls for local brands (call ads / call assets).
- Landing page: `landingPage.quality` and `loadTimeSec` feed Google's landing page experience and Meta's landing page view rate; `keyword.lpRelevance` feeds ad relevance.

## Engine commands and queries

| Name | Kind | Purpose |
|---|---|---|
| `brand.addFictional {templateId, id?, name?}` | command | Copy a fictional template into the workspace and seed today's conditions |
| `brand.add {brand}` | command | Add a bring-your-own or hand-written brand (validated by `BrandInputSchema`; missing profiles filled from the vertical; id from the name with `-2`, `-3` suffixes when taken). See "brand.add validation" below |
| `brand.update {brandId, name?, description?, website?, aov?, landingPage?}` | command | Edit basic details |
| `brand.remove {brandId}` | command | Remove a brand (fails while an ad account uses it) |
| `brand.templates` | query | Template summaries for onboarding |
| `brand.list` | query | Workspace brand summaries |
| `brand.get {brandId, omit?}` | query | Full brand (optionally without keywords / catalog / creatives / meta / market) |
| `market.conditions {brandId?, date?, historyDays?, upcomingDays?}` | query | Today's Meta and Google conditions, history, active competitor events, upcoming events |
| `market.keywordData {brandId, keywords}` | query | Keyword Planner metrics, estimated for unknown keywords |
| `market.keywordIdeas {brandId, seeds, limit?, includeBrand?}` | query | Keyword ideas |
| `market.queryVariants {brandId, keyword, matchType}` | query | Search terms a keyword can match |
| `market.audienceEstimate {brandId, targeting}` | query | Meta estimated audience size |
| `market.competitors {brandId, platform}` | query | Competitors and their pressure |
| `market.targetingSearch {q, limit?}` | query | Search detailed targeting options |

Errors use the engine's platform-shaped `fail()` with codes `not_found`, `already_exists`, `in_use`, `invalid_parameter`.

### brand.add validation

Every profile (`identity`, `economics`, `landingPage`, `funnel`, `conversionLag`, `seasonality`, `creatives`, `meta`, `policy`) is accepted as a **deep partial**: any subset of fields at any depth. `completeBrand` merges it field by field onto the vertical defaults (objects merge, arrays replace), then the merged brand is validated against the full strict shapes in `market/brand-schema.ts` (`PROFILE_SCHEMAS`, with a compile-time check that they match `types.ts`). Rules worth knowing:

- Unknown keys are rejected at every level (`brand.funnel.purchaseRate: unknown field`), including the top level.
- Rates are 0-1; `funnel.metaCvr` / `searchCvr` at most 0.6 and `brandSearchCvr` at most 0.8; `funnel.steps` needs at least one `{event, googleCategory, rate}` with unique events. Default funnel steps are derived from the provided `metaCvr` / `searchCvr` and capped at 0.95.
- `creatives.images`, `primaryTexts`, `headlines`, `descriptions` and `ctas` need at least one item; `seasonality.monthly` has 12 values, `weekday` 7, `hourly` 24 (renormalized to sum to 1), `conversionLag.byDay` is renormalized too.
- A full brand (for example `completeBrand` output from the web BYO flow) round-trips. `market` is accepted and ignored (conditions are always re-initialized).

Errors are `invalid_parameter` with `field` = `brand.<path>`. Before this, partial objects replaced whole defaults and could brick a workspace: every later `advance()` threw. `advance()` now also skips a system whose tick throws (one "Simulation error" notification per system per day) instead of stopping the clock.

## Bring your own business (DataForSEO)

`buildByoBrand(input, creds, opts?)` in `apps/web/src/lib/market/byo.ts` (signature fixed by ARCHITECTURE.md):

```ts
const brand = await buildByoBrand(
  { name, website, description, vertical, aov, seedKeywords, locationCode: 1014485 },
  getDataForSeoKeys()!,
  { onProgress: (p) => setStep(p.step) },
);
await dispatch({ type: "brand.add", payload: { brand } });
```

It calls, in parallel:

| Endpoint | Used for | Observed cost (2026-11-29) |
|---|---|---|
| `keywords_data/google_ads/keywords_for_keywords/live` | ideas, volume, top-of-page bids, competition and 12 months of searches for the seeds | $0.09 |
| `keywords_data/google_ads/keywords_for_site/live` | keywords Google associates with the website | $0.09 |
| `dataforseo_labs/google/competitors_domain/live` | competitor domains, keyword overlap, estimated paid traffic cost | $0.0132 |

`byoCostEstimate(input)` shows the expected cost before running. Keywords are scored by seed similarity, website origin and volume; the top 250 are kept (seeds and brand terms always). Keyword Planner quirks such as "plumber near me near me" are dropped, and monthly seasonality is only used when the keyword averages at least 50 searches. Competitors exclude the brand's own domain and big generic sites (marketplaces, directories, publishers); budgets come from Labs' `estimated_paid_traffic_cost`. Labs only supports country locations, so city-level BYO brands query Labs with the parent country. The Meta profile, funnel, lag, seasonality, creatives (generic SVGs in `public/brands/_generic/`) and policy notes come from the vertical. Errors are `ByoError` (bad input) or `DataForSeoError` with UI-ready messages (40100 bad login, 40200/40210 low balance, 40202 rate limit).

`LOCATION_OPTIONS` lists countries and major metros with geo target ids verified against the Google Ads geotargets CSV.

### CORS and the proxy

DataForSEO allows browser calls: an `OPTIONS` preflight to `/v3/keywords_data/...` returns `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, POST, OPTIONS` and `Access-Control-Allow-Headers: X-Requested-With, Content-Type, Authorization`, and error responses also carry `Access-Control-Allow-Origin: *` (checked 2026-11-29). So the browser calls DataForSEO directly and credentials never pass through Paperbid's servers.

If a direct call fails at the network layer (privacy extensions, corporate proxies), `dataForSeoPost` retries once through `POST /api/market/dataforseo`, a stateless pass-through that works on the hosted site and in local mode. It forwards only the allow-listed endpoints, only same-origin requests, at most 5 tasks and 64 KB per call, with a 45-second timeout, passes the caller's own `Authorization` header upstream, and never stores, caches or logs credentials or payloads.

### Keys

`keys.ts` reads and writes `localStorage["paperbid:keys"]` with the fixed shape `{dataforseo?: {login, password}}`: `getKeys`, `getDataForSeoKeys`, `hasDataForSeoKeys`, `setDataForSeoKeys`, `clearDataForSeoKeys`, `maskLogin`, `onKeysChanged`. Every access is wrapped in try/catch so private windows work. Keys are never placed in `SimState`. `checkDataForSeoAccount(creds)` (free `appendix/user_data`) validates keys and shows the balance.

Response shapes were verified with four live calls on 2026-11-29 (total $0.28).

## Bundled creatives

`apps/web/public/brands/<brandId>/` holds original SVGs for every image a brand references: `logo.svg`, one product image per catalog item, and `hero` (1:1), `lifestyle` (4:5), `story` (9:16), `banner` (1.91:1) and `promo` (1:1). `_generic/` holds placeholders for BYO brands. They use each brand's palette with simple illustrations (jackets, pouches, water heaters, phones, plates, keys, laptops, bowls, houses) and no real brand marks. Regenerate after changing a brand:

```
node apps/web/src/lib/market/assets/generate-brand-svgs.mjs
```

The test suite checks that every referenced image exists.

## Policy notes per vertical

`policy` gives the policy library and coaching hints something concrete:

- Supplements (high risk): disease claims ("cure", "treat"), weight-loss outcomes, before/after, personal attributes, 18+ for weight loss; Google unapproved substances.
- Mortgage (high risk): Meta special ad categories **Financial products and services** and **Housing** (required for US audiences since Jan 14, 2025; https://developers.facebook.com/docs/marketing-api/audiences/special-ad-category); no age/gender/ZIP targeting, 15-mile minimum radius, no lookalikes, limited detailed targeting; Google financial services verification; APR and NMLS disclosures.
- Online course (medium): income claims, get-rich-quick, personal finance attributes; hiring-style ads fall under Employment.
- Fitness app (medium): body image and weight-loss claims (18+), subscription terms.
- Restaurant: alcohol (21+), no excessive drinking. This is a hint for the policy library, not a per-ad flag: only ads that mention drinks are treated as alcohol ads (see docs/policy-and-chaos.md).
- Cleaning: hiring ads require the Employment category.
- Apparel, pet food, SaaS, plumbing: lower risk (discount claims, counterfeit, subscription terms, superlatives, advertiser verification).

`riskyPhrases` are matched as whole words/phrases and must never match the brand's own non-`policyRisk` copy (tested for every fictional brand). Home services no longer list "licensed" (a "licensed plumber" claim is allowed); the traps are "licensed in all 50 states" and "guaranteed lowest price".

## Determinism

The market tick uses `ctx.rng.fork(brandId)`; commands use the command's rng stream. Keyword expansion, variants and estimates use FNV hashing of text, never `Math.random()` or `Date.now()`. `buildByoBrand` runs in the browser and stamps `dataSource.fetchedAt` with real time, which is outside the engine. Tests (`market/market.test.ts`) cover determinism, data sanity (bucketed volumes, bid ranges, sums of distributions, copy lengths, GTIN check digits), calendar math, estimation, variants, audience rules and the commands.

## Adding a brand

1. Copy a file in `market/brands/`, keep names and domains fictional, pick a vertical in `benchmarks.ts`.
2. Write 25-60 head keywords in 5-8 themes with realistic Keyword Planner volumes and top-of-page bids for the brand's location, plus modifiers; set `target` between 150 and 300.
3. Add products, copy (Google limits: headlines 30, descriptions 90, long headlines 90 characters), competitors and Meta interests from `META_TARGETING_CATALOG`.
4. Register it in `brands/index.ts`, run the SVG generator and `npm test`.
