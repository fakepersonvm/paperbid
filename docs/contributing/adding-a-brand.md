# Adding a fictional brand

A brand is the business both simulated platforms deliver against. It carries the economics (AOV, margin, LTV, lead value), a funnel and conversion lag, seasonality, a Meta audience profile, a Google keyword universe of 150-300 keywords, a product catalog, creatives, fictional competitors and policy notes. The ten bundled brands cover the common shapes of paid media work: ecommerce, subscription, local services, B2B SaaS, an app, a restaurant, a regulated lender, an online course, pet food and a cleaning company.

A new brand is worth adding when it teaches something the current set doesn't: a different vertical, a different conversion (calls, bookings, app installs, offline sales), a regulated category, a strong local or seasonal pattern, or a policy trap.

Background reading: [docs/market.md](../market.md), especially "The Brand", "How the keyword universe is built" and "Benchmarks".

## Ground rules

- **Fictional only.** Brand names, people, domains, social handles and competitors are invented. Before you commit, search the web for the name and domain; if a real business uses it, pick another. Phone numbers use `555` (for example `(713) 555-0142`).
- **No real trademarks in brand assets.** Competitors are fictional too. A copy example may *mention* a real brand only when it's deliberately marked as a policy risk for teaching (see `policyRisk` below).
- **Realistic numbers.** Keyword volumes, top-of-page bids, CPMs and conversion rates should be plausible for the brand's location and vertical today. Say where they came from in a comment (Keyword Planner, DataForSEO, a published benchmark).
- **Deterministic.** No `Math.random()` or `Date.now()`; everything derived at build time uses FNV hashing of text.

## Steps

### 1. Pick or add a vertical

Verticals live in `packages/engine/src/market/benchmarks.ts` (`VERTICALS`, `VERTICAL_ECONOMICS`). Each holds the business model, Meta CPM/CTR/CVR, Google CPC/CTR/CVR, and sources. Reuse one if it fits. If you add a vertical, cite its benchmark sources with a verified date the same way the existing ones do, and add it to the BYO mapping in the same file.

### 2. Copy a brand file

Copy the closest file in `packages/engine/src/market/brands/` (for example `northloop.ts` for ecommerce, `brazoswick-plumbing.ts` for a local service, `remitrove.ts` for B2B leads) to `brands/<your-id>.ts`. Brand ids are kebab-case and stable forever (saved workspaces reference them).

`defineBrand(spec)` turns the spec into a `FullBrand`. The main fields:

| Field | Notes |
|---|---|
| `id`, `name`, `vertical`, `description`, `website`, `tagline`, `colors`, `pageName`, `instagramHandle` | Identity. `name` must fit Google's 25-character business name |
| `phone`, `address` | Local businesses only. `555` numbers |
| `aov`, `economics` | Average order value; margin, LTV, repeat rate, lead-to-customer rate, lead value |
| `landingPage` | `quality` 1-10 (drives Google's landing page experience), load time, bounce rate |
| `cvr` | Optional overrides on the vertical's Meta and search CVR |
| `seasonality` | Monthly index (Jan..Dec), weekday index, brand events with date ranges, `q4Sensitivity` 0-1 |
| `products` | SKUs with price, optional sale price, availability, Google product category, product type, image file, attributes, popularity, margin. Include at least one realistic problem (out of stock, missing attribute) if the brand runs Shopping or catalog ads |
| `images` | `stdImages(id, {hero, lifestyle, story, banner, promo})` with short scene descriptions |
| `copy` | Primary texts, headlines (30 characters), descriptions (90), long headlines (90), CTAs, sitelinks, callouts, structured snippets. Use `copy(text, angle, policyRisk?, note?)`; include **at least one** `policyRisk` example with a note explaining why it would be disapproved |
| `competitors` | Fictional names and domains, aggressiveness, monthly budget per platform, positioning, whether they bid on your brand |
| `meta` | Countries or a local radius, age/gender skew of best customers, interests and behaviors picked from `META_TARGETING_CATALOG` (`market/meta-taxonomy.ts`) with affinity |
| `google` | `locationCode` and `locationName` (a real Google Ads geo target id, see below), keyword `groups`, `modifiers`, `target` (150-300), `brandVolume`, `phraseSuffixes`, `wasteThemes`, `suggestedNegatives`, `shopping` |
| `policy` | Risk level, Meta special ad categories, risky phrases, relevant policy areas, whether advertiser verification is required |

### 3. Write the keyword plan

- 25-60 head keywords in 5-8 themes (`groups`), each with intent, landing-page relevance, CVR multiplier and optional seasonality. Head terms are `[text, monthlyVolume, lowTopOfPageBid, highTopOfPageBid]`.
- Use Keyword Planner's volume buckets (880, 1,000, 1,300 ... 9,900, 12,100) and bids for the brand's location. DataForSEO's `keywords_for_keywords` endpoint gives you real numbers if you have a key; note the date you pulled them.
- Add `modifiers` (`best {kw}`, `{kw} near me`, `{kw} <suburb>`), `wasteThemes` that teach negatives ("jobs", "DIY", "free"), and `suggestedNegatives`.
- `buildKeywordUniverse` adds brand terms, competitor terms and the long tail automatically up to `target`.

### 4. Use a real geo target id

`google.locationCode` must be a real Google Ads geo target constant (2840 United States, 1026481 Houston, 1026201 Austin...). Look it up in the latest geotargets CSV from [developers.google.com/google-ads/api/data/geotargets](https://developers.google.com/google-ads/api/data/geotargets) and note the CSV date in a comment.

### 5. Register it

Add the import and the brand to `FICTIONAL_BRANDS` in `brands/index.ts` (the array order is the onboarding order). `market/market.test.ts` asserts the number of fictional brands and the verticals covered; update that test in the same PR.

### 6. Generate the creatives

```sh
node apps/web/src/lib/market/assets/generate-brand-svgs.mjs
```

This writes original SVGs to `apps/web/public/brands/<id>/` for the logo, each product image and the hero, lifestyle, story, banner and promo slots, using your brand colors. If the generator has no illustration for your product type, add one to the script; keep it simple and free of any real brand marks. The test suite checks every referenced image exists.

### 7. Test

```sh
npm test
npm run typecheck
```

The market tests check data sanity for every brand automatically: bucketed volumes, bid ranges, distributions that sum to 1, copy lengths within platform limits, valid GTIN check digits, the 150-300 keyword range, and that a workspace with every brand stays small after 90 simulated days.

Then try it by hand: `npm run dev`, create a workspace with your brand, launch a campaign on each platform and fast-forward a couple of weeks. Do CPCs, CPMs and CPAs look like what a real advertiser in that vertical would see? Does the search terms report contain the waste you planned?

### 8. Open the PR

Describe what the brand teaches, where its numbers came from, and attach a screenshot of the onboarding card and a week of delivery.
