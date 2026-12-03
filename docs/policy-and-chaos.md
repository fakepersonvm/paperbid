# Policy review and chaos

Owner: policy-chaos team. Code: `packages/engine/src/policy/**` and `packages/engine/src/chaos/**`.

This document covers two systems:

1. **Policy review.** `reviewAd()` simulates Meta ad review and Google Ads policy review. It returns real policy names, help-center explanations, links, review delays, false positives and appeal odds. The module also keeps an account-level enforcement ledger: Meta account restrictions, and Google warnings, strikes, holds and suspensions.
2. **Chaos.** This system injects transient API errors, schedules incidents with start and end times (reporting delays, review backlogs, billing issues, UI glitches), shows status-page updates, and exposes `uiGlitchFor()` so the web app can show realistic glitches.

Platform wording was verified 2026-11 against the sources listed at the end. The constants live in `policy/catalog.ts`, `policy/lexicon.ts`, `policy/text.ts` and `chaos/catalog.ts`. Each one carries a source URL and the date it was verified, so contributors can keep them current.

> **Import path.** These helpers are not yet re-exported from `@paperbid/engine` because the foundation team owns `src/index.ts`. Until they are, engine code imports from `../policy/index.ts` and `../chaos/index.ts`. See "Open items" for the exact export block to add.

---

## 1. Policy review

### 1.1 Contract

```ts
import { reviewAd, recordReviewOutcome, submitAppeal, takeResolvedAppeals, policyDeliveryBlocked,
         accountPolicyHistory, PENDING_LABEL } from "../policy/index.ts";
import { reviewDelayMultiplier } from "../chaos/index.ts";

const outcome = reviewAd(
  {
    platform: "google",
    entity: "ad", adFormat: "responsive_search_ad", subjectId: adId,
    headlines, descriptions, displayPaths: [path1, path2],
    landingPage: { finalUrl, displayUrl, status: brand.landingPage ? "ok" : "not_found" },
    brand,                                   // a market Brand is assignable
    targeting: { ageMin, ageMax, locations: ["US"], interests: audienceNames },
    creatives: images.map((i) => ({ id: i.id, type: "image", tags: i.tags })),
    verification: account.verification,      // financialServices, political, healthcare, ...
    accountHistory: accountPolicyHistory(draft, accountId),
  },
  ctx.rng,
  { now: ctx.now, backlogMultiplier: reviewDelayMultiplier(draft, "google"), mode: isEdit ? "edit" : "create" },
);
```

`reviewAd` is pure and deterministic. It consumes **exactly one** draw from the rng you pass and takes the rest from a forked stream, so passing `ctx.rng` is safe. The doc comment at the top of `policy/index.ts` lists every input and output field.

**Decision → label**

| decision | Meta `statusLabel` | Google ad | Google asset (`entity` contains asset/sitelink/callout/snippet/image) |
|---|---|---|---|
| `approved` | Active | Eligible | Approved |
| `approved_limited` | Active (show the restriction note from `message`) | Eligible (limited) | Approved (limited) |
| `rejected` | Rejected | Disapproved | Disapproved |
| pending (before `reviewCompleteAt`) | `PENDING_LABEL.meta` = "In review" | `PENDING_LABEL.google` = "Under review" | same |

Each finding has the following fields:
- `policyName`: the real name, e.g. "Privacy Violations and Personal Attributes" or "Capitalization".
- `section`, and `topic` (a Google Ads API-style key such as `CAPITALIZATION` or `DESTINATION_NOT_WORKING`).
- `severity`: `disapproved`, `limited` or `warning`. Warnings never change the decision.
- `explanation` (help-center style), `fix` and `helpUrl` (the real policy page).
- `triggers[]`: `{field, assetId?, excerpt}`. `field` is a path you can map to a form input, e.g. `headlines[2]`, `primaryTexts[0]`, `sitelinks[1].description1`, `path1`, `creatives.<id>`, `landingPage.finalUrl` or `targeting.ageMin`.
- `appealable`: false for Google editorial issues, which must be edited.
- `limitedIn` (countries or contexts) and `enforcement` (`none`, `standard`, `strike` or `egregious`).

`assetResults[]` gives a verdict per field or asset. Use it for RSA headlines and descriptions, PMax asset groups, sitelinks and Meta flexible text options. For example, the UI can show "Disapproved" on one headline while the others stay "Approved".

### 1.2 Recommended platform flow

1. **Publish or edit:** call `reviewAd` and store the outcome on the ad (keep it small: `decision`, `statusLabel`, `findings`, `reviewId`, `reviewCompleteAt`, `appealOverturnProbability`, `falsePositive`). Show "In review" or "Under review" and serve nothing until `reviewCompleteAt`.
2. **In your platform tick**, once `now >= reviewCompleteAt`, do three things:
   - Apply `statusLabel`.
   - Call `ctx.notify({ platform, severity: outcome.decision === "rejected" ? "error" : "success", title: outcome.title, body: outcome.message, ref: { kind: "ad", id } })`.
   - Call `recordReviewOutcome(draft, { accountId, outcome, ref }, ctx)`. Only rejections count as violations. False positives count too, until an appeal overturns them.
3. **Before delivering:** if `policyDeliveryBlocked(state, accountId)` is non-null, don't serve. Show its `message` in the account banner.
4. **Request review / Appeal command** (e.g. `meta.ad.requestReview`, `google.ad.appeal`): call `submitAppeal(draft, { accountId, outcome, ref, backlogMultiplier }, ctx)`. On `{ok:false}`, `fail({code, message})`. The result is pre-rolled deterministically.
5. **In your platform tick:** for each result of `takeResolvedAppeals(draft, platform)`, apply `appeal.resolution.decision` and `statusLabel` to `appeal.ref`. The chaos tick already sent the notification ("Your ad was approved after review" / "Appeal approved"), so don't send it again.
6. **Edits** start a fresh review (`mode: "edit"`), which is about 30% faster. On Meta, a rejected ad version can be appealed only once. `submitAppeal` enforces this by `reviewId`, so a new review after an edit can be appealed again.

`requestReview(outcome, rng, opts)` is also exported as a pure helper if you'd rather resolve appeals inline.

### 1.3 What the reviewer checks

The detectors run on all text fields, including creative `overlayText` and video `transcript`, after normalization: lowercase, accents folded, simple leetspeak undone for prohibited terms.

**Meta (Advertising Standards)**

| Policy (id) | Triggers |
|---|---|
| Privacy Violations and Personal Attributes (`meta.personal_attributes`) | The ad implies the reader has a sensitive attribute: an attribute term within 3 words of "you/your" ("Are you in debt?", "your diabetes", "Depression getting you down?"). Also identity patterns ("Are you Christian?", "Meet other seniors") and leading questions ("Struggling with debt?"). Allowed: "New diabetes treatment available", "Find black singles today". These examples come from the policy page. |
| Health and Wellness (`meta.health_wellness`, `meta.health_wellness_age`) | Weight-loss, diet or cosmetic ads targeting under-18s. Negative self-perception ("Hate your belly?", "muffin top"). Timeframe promises without a qualifier ("Lose 20 lbs in 2 weeks"). Wearable-only or "without diet or exercise" claims. Health clickbait, cure claims for incurable diseases, skin whitening. `pinching_fat` and `body_zoom` creatives. Weight-loss `before_after` images that don't state the time taken. Before/after images for cosmetics are allowed under the current ("Today") policy version. |
| Prohibited Commercial Practices (`meta.prohibited_commercial_practices`, `meta.scams`) | Exaggerated claims ("guaranteed results", "make $500 a day", "miracle"). Celebrity bait: a `celebrity` tag combined with finance, health or crypto. Scams ("you've won", "double your bitcoin"). `meta.scams` is egregious. |
| Low Quality or Disruptive Content (`meta.engagement_bait`, `meta.sensational`, `meta.fake_functionality`) | Engagement bait ("Tag a friend", "Like if you agree", "Comment YES"). Clickbait ("You won't believe..."). Shocking imagery. `fake_ui` creatives. |
| Discriminatory Practices (Special Ad Categories) (`meta.special_ad_category`) | Financial, employment or housing copy (or the brand's vertical, or `brand.policy.metaSpecialAdCategories`) when the campaign doesn't declare the matching category. Legacy `CREDIT` is accepted as Financial products and services. |
| Ads about social issues, elections or politics (`meta.social_issues`) | Political or social-issue copy that doesn't declare the category, isn't authorized, or targets the EU. Meta stopped running these ads in the EU in October 2025. |
| Special Ad Category targeting (`meta.special_ad_targeting`, warning only) | A declared category combined with age or gender restrictions. |
| Non-functional Landing Page (`meta.landing_page`) | The page returns 404 or 5xx, times out, has a DNS error, is under construction, is geo-blocked, traps the visitor, or doesn't match the ad. Sign-in walls are **allowed** on Meta. |
| Circumventing Systems (`meta.circumventing_systems`, egregious) | Cloaking or malware landing pages. |
| Adult Nudity / Adult Sexual Solicitation | `nudity` or `suggestive` tags, explicit terms, solicitation terms (the latter is egregious). |
| Alcohol (`meta.alcohol`, `meta.alcohol_country` limited) | Only ads that promote or reference alcohol: alcohol terms in the text (beer, wine, margaritas, happy hour, ...) or on the landing page, an `alcohol` creative tag, or an alcohol vertical (brewery, winery, distillery). Then: minimum age below the local drinking age (US 21, JP 20, KR 19, CA 19, ...; 18 otherwise), and countries where alcohol ads are banned become limited ("won't deliver in NO"). A brand whose policy notes mention alcohol (a restaurant with a bar) is only a hint: it widens the term list to softer drink words ("pitchers", "bottomless", "on tap") but never restricts a food ad by itself. |
| Profanity, Drugs and Pharmaceuticals, Weapons, Tobacco, Online Gambling, Cryptocurrency, Prohibited Documents and Financial Services, Financial and Insurance Products ("guaranteed approval"), Dating, Misinformation, Vaccine Discouragement | Term lists in `lexicon.ts`. Permission-gated categories check `verification.*`. |
| Brand risky phrases (`meta.brand_risk_phrase`) | Any `brand.policy.riskyPhrases` entry. |
| Text in ad images (`meta.image_text`, warning) | A `text_heavy` tag. Meta retired the 20% rule in 2020, so this is advice only. |

**Google Ads**

| Policy (id) | Triggers |
|---|---|
| Editorial: Capitalization | All-caps words of 3 or more letters ("FREE", "BUY NOW") that aren't known acronyms or the brand's own name, and gimmicky mixed case ("FLoWeRs"). |
| Editorial: Punctuation and symbols (`punctuation`, `symbols`, `unsupported_characters`) | Repeated punctuation ("!!", "??", "?!"). Any "!" in a headline, sitelink or callout, or more than one in a description. Leading punctuation. Emoji, ★ ✓ →, ">>>", "$$", hashtags, "@" used as a word. Control or zero-width characters and `< > { } [ ] \`. |
| Editorial: Unacceptable spacing | Double spaces, "F R E E", "now.Save", a space before punctuation. |
| Editorial: Repetition | A word repeated 3 or more times, a doubled word ("Buy buy"), or duplicate headlines or descriptions across assets. |
| Editorial: Phone number in ad text | Phone numbers and 1-800 vanity numbers. |
| Editorial: Style and spelling; Misuse of ad features | "Click here", "4 U", "gr8", "2day", "u". A sitelink that says "Click here" counts as misuse of ad features. |
| Editorial: Business name requirements | Promotional words in `businessName`. |
| Editorial: Image quality | `low_quality` or `flashing` tags. |
| Destination not working / mismatch / not accessible (limited) / experience / insufficient original content / unacceptable URL | `landingPage.status` and an `httpStatus` of 404 or 5xx. A display URL domain that differs from the final URL domain. An off-domain redirect. Geo-blocking. Login walls, pop-up traps, under-construction pages. IP addresses or invalid URLs. |
| Trademarks (limited) | Well-known trademarks or `brand.competitors` names in ad text, unless they're in `verification.trademarks`. |
| Healthcare and medicines / Unapproved substances (strike) / Health in personalized advertising (limited, only when `targeting.interests` is set) | Prescription drug names without `verification.healthcare`. "No prescription needed" always triggers, even for certified advertisers. Also SARMs, kratom, DMAA and similar substances. |
| Financial services verification | Financial copy or vertical without `verification.financialServices` in FSV countries: the 42 locations on Google's country selector (UK, EU/EEA members, Iceland, Liechtenstein, Norway, Australia, New Zealand, India, Indonesia, Malaysia, Singapore, South Korea, Taiwan, Thailand, Brazil, Turkiye). **Not the US or Canada** (verified 2026-11-30 on https://support.google.com/adspolicy/answer/10770884), so a US mortgage broker's Search campaign isn't blocked; US financial ads follow the US rules below plus account-level advertiser verification. The ad becomes limited when only some targeted countries require verification. |
| Financial products and services | A personal loan landing page with no APR disclosure (when `landingPage.content` is given). Payday or short-term loans in the US. |
| Cryptocurrencies, Gambling and games | Need certification (`verification.crypto` / `verification.gambling`). |
| Alcohol (limited) | Always limited (not shown to minors). Disapproved when every targeted country bans alcohol ads. |
| Sexual content | Suggestive content is limited. Explicit content is disapproved. |
| Political content | Needs `verification.political`. Disapproved in the EU, where Google stopped serving political ads in October 2025. |
| Dating and Companionship (limited), Dangerous products (strike), Enabling dishonest behavior (strike), Counterfeit goods (egregious), Government documents, Inappropriate content | Term lists and creative tags. |
| Misrepresentation: unreliable claims, clickbait (strike), misleading ad design, dishonest pricing, unacceptable business practices (egregious) | Exaggerated or timeframe claims, cure claims, clickbait, `fake_ui` tags, "100% free" when the landing page mentions recurring charges, scams. |
| Superlatives (warning) | "#1", "world's best" and similar claims, which need third-party verification. |

**False positives.** The base rate is about 1.5%, rising to at most 3% for health or financial verticals, accounts with prior violations, and accounts less than 7 days old. They are applied only to ads that would otherwise not be disapproved. They look like a plausible real rejection: Meta "Prohibited Commercial Practices", or Google "Destination not working" with "AdsBot couldn't load your final URL". `falsePositive: true` is set on the outcome and on the finding. **Don't show this flag to learners.** The `policy.account` query hides it. Appeals overturn false positives about 90% of the time.

**Coaching hint for review mistakes.** A false-positive finding carries `coachingHint` (`REVIEW_MISTAKE_HINT[platform]`): "This looks like a review mistake, so request another review instead of rewriting the ad." Platforms pass it to learners only when `settings.coaching` is on (Google: `publicPolicy` findings in `google.ad.*` / `google.policy.*` / `google.status.explain`; Meta: `metaReviewOutcome` findings). The evidence a mistaken "Unreliable claims" / "Sensational" call cites is picked from claim-like text (numbers, %, "best", "guaranteed"...) and never from a generic CTA like "Get Started Today".

**Brand risky phrases** (`brand.policy.riskyPhrases`) match whole words and phrases only ("cure" doesn't match "secure"). A fictional brand's own safe copy must never match its risky phrases (tested in `market/brand-input.test.ts`); the plumber's list no longer contains "licensed" (licensed-plumber claims are fine on both platforms).

**Review time.** Meta's median is about 18 minutes and Google's about 35, with a lognormal spread capped at 24 hours. Several factors make reviews longer:
- Sensitive content (restricted findings, health or finance, declared special ad categories): ×2.5.
- Appealable rejections: ×1.4.
- Accounts with prior violations: +15% per violation.
- New accounts: +50%.

Edits are faster (×0.7). Google editorial-only disapprovals are automated and take 1 to 15 minutes. During `review_backlog` incidents, durations are multiplied by `reviewDelayMultiplier` (2.5 to 6), with a cap of 72 hours.

**Appeal odds** (`appealOverturnProbability`):
- False positives: 0.9.
- Genuine findings: the product of each disapproving finding's `overturnRate` (2-20%), reduced for accounts with history.
- Not appealable (Google editorial): 0.

Meta decides appeals in 2 to 48 hours, Google in 4 to 72 hours, and both take longer during backlogs.

### 1.4 Account enforcement

The ledger lives at `state.chaos.policy` (`PolicyLedger`, created lazily). Account statuses are `good_standing`, `warning`, `at_risk`, `on_hold`, `restricted` and `suspended`.

- **Meta.** Violations from the last 90 days that haven't been overturned decide the status:
  - 2 violations: "Some of your ads were rejected" (warning).
  - 4 violations: "Your ad account is at risk of being restricted".
  - 6 violations, or any egregious violation (scams, circumvention, adult solicitation): "Your ad account has been restricted from advertising".
  - The account is then `AdAccount.status = "disabled"` and stays restricted until a successful account review (`policy.account.requestReview`, decided in about 24h). Meta allows one account review; a denial is final.
- **Google.** The rules follow "About enforcement procedures for repeat violations":
  - For each strike-eligible policy (dangerous products, enabling dishonest behavior, unapproved substances, clickbait), the first violation is a one-time **warning**.
  - The next violation of the same policy within 90 days is **strike 1**: the account goes on hold for at least 3 days.
  - **Strike 2** brings a hold of at least 7 days. **Strike 3** suspends the account.
  - A hold lifts only after the minimum period **and** after the advertiser acknowledges the strike (`policy.account.acknowledgeStrike`).
  - Egregious policies (counterfeit, malware, circumventing systems, unacceptable business practices) suspend the account on detection.
  - Suspended accounts can appeal up to 3 times.
- Reinstatement clears active violations and re-enables the account if the engine disabled it.

---

## 2. Chaos

### 2.1 Chaos levels (`settings.chaosLevel`)

| Level | Transient errors per mutating `meta.*` / `google.*` command | Auto incidents | Background UI glitches (per surface, key and hour) |
|---|---|---|---|
| 0 off | never | none | none |
| 1 realistic (default) | 0.5%, except first-run setup (below) | ×1 (about 0.55 per platform per day, max 2 at once) | none |
| 2 rough day | 3% | ×3 (max 3) | 1% |
| 3 chaos | 10% | ×8, durations ×1.5 (max 5) | 4% |

During an `api_errors` incident, the rate is multiplied by `params.errorRateMultiplier` (6 to 15), capped at 60%. Manually started incidents still respect level 0.

### 2.2 Transient errors (`injectFailure`)

`apply()` calls `chaosSystem.injectFailure` before each handler runs. Commands from the actors `system` and `scenario` are never failed. Only command types starting with `meta.` or `google.` can fail. The injector uses `ctx.rng.fork("chaos:inject")`, so it never shifts the handler's random sequence. A retry gets a new log sequence number and therefore a new roll.

**First-run grace (levels 0-1, no `api_errors` incident).** Onboarding-critical setup is never failed at random: `google.tag.install`, `google.conversionAction.create`, `google.conversionGoal.setAccountDefault`, `google.customer.setup`, `google.billing.setup` / `setPaymentMethod`, `google.verification.*`, `google.merchant.link.request` / `accept`, `meta.dataset.create` / `connectAccount` / `setupConnection` / `setTrackedEvents`, `meta.billing.addPaymentMethod` / `setPrimary` / `setPaymentModel`, `meta.page.create`, `meta.instagram.connect`, `meta.business.addDomain` / `verifyDomain` (`ONBOARDING_CRITICAL`). Neither is a platform's first 25 successful commands in the workspace (`FIRST_RUN_GRACE`). Without this, a seeded new-user script hit the same transient error on `google.tag.install` every run, and an agent that didn't retry ended up with no tag and silently no conversions. Rough-day levels (2-3) and `api_errors` incidents still fail anything.

The returned `SimError` is `{ code: "transient", transient: true, retryAfterSeconds, title, message, platformCode }`. `retryAfterSeconds` (default 30) is a hint for API/MCP/CLI clients: `transient: true` always means "retry the same command". Example messages:

- Meta: `(#2) Service temporarily unavailable`, `(#1) An unknown error occurred`, `(#2) An unexpected error has occurred. Please retry your request later.`, `(#1) Please reduce the amount of data you're asking for, then retry your request` (more likely on bulk, import and duplicate commands), `(#80004) There have been too many calls to this ad-account. Wait a bit and try again.`, `(#17) User request limit reached`, and the UI-style "Something went wrong. We're working on getting this fixed as soon as we can. You may be able to try again."
- Google: `TRANSIENT_ERROR: Your request couldn't be completed, try again.`, `INTERNAL_ERROR: Something unexpected happened...`, `CONCURRENT_MODIFICATION: Multiple requests were attempting to modify the same resource at once. Retry the request.` (more likely on update commands), `DEADLINE_EXCEEDED: ...`, `RESOURCE_EXHAUSTED: Too many requests. Retry in 30 seconds.`, and "An error occurred and your changes couldn't be saved. Please try again."

**UI teams:** when `result.error?.transient` is set, show the platform's error toast or dialog with a **Try again** button that re-dispatches the same command. Don't show this as a form validation error. API, MCP and CLI clients should retry with backoff.

### 2.3 Incidents

`state.chaos.incidents: Incident[]` holds both auto incidents (scheduled hourly by the chaos tick) and manual ones (`chaos.incident.start`). Resolved incidents are kept for 7 days, with at most 60 kept in total. Each incident has the following fields:
- `kind`, `platform` (`meta`, `google` or `all`), `startsAt`, `endsAt`, `title`, `message`, `severity` (`minor` or `major`).
- `component` ("Ads Manager", "Marketing API", "Ads Reporting", "Ad Review", "Billing & Payments" / "Google Ads (web interface)", "Google Ads API", "Reporting", "Ad review", "Billing").
- `banner`: in-product banner text, when the kind has one.
- `updates[]`: status-page updates (investigating → identified → monitoring → resolved, with timestamps). Show only the updates where `at <= now`, using `visibleUpdates`.
- `params`.

| Kind | Per day at level 1 | Duration | Engine effect / who reads it |
|---|---|---|---|
| `reporting_delay` | 1/12 | 3-18h | Platforms add `reportingExtraDelayHours(state, platform)` (3-12h) to `StatRow.availableAt` for rows written during the incident. The UI shows `banner` ("Results in Ads Manager may be delayed..."). |
| `api_errors` | 1/20 | 1-4h | `injectFailure` rate ×6-15. The banner asks users to retry. |
| `review_backlog` | 1/15 | 6-36h | Platforms pass `reviewDelayMultiplier(state, platform)` to `reviewAd` and `submitAppeal`. |
| `billing_hold` | 1/60 | 6-30h | `isBillingHold(state, platform)`. The UI shows a payment-issue banner. Platforms may show "Payment failed" in billing, but **must not** stop delivery or charge twice. |
| `ui_stale_data` | 1/10 | 1-6h | `uiGlitchFor` on `table`, `chart`, `summary` and `insights` surfaces. |
| `ui_spinner_hang` | 1/14 | 1-3h | `uiGlitchFor` on `save` and `publish`. |
| `ui_columns_reset` | 1/25 | 1-2h | `uiGlitchFor` on `columns`. |
| `ui_blank_table` | 1/18 | 1-3h | `uiGlitchFor` on `table`. |
| `ui_toast_error` | 1/14 | 1-4h | `uiGlitchFor` on `save`, `publish` and `action`. |

Selectors (pure): `activeIncidents(state, platform?)`, `activeBanners(state, platform)`, `incidentPhase(incident, now)`, `visibleUpdates(incident, now)`, `reviewDelayMultiplier`, `reportingExtraDelayHours`, `isBillingHold` and `transientErrorRate`.

### 2.4 How UI teams use it

**Banners.** At the top of each platform UI, under the sim bar, render `activeBanners(state, "meta")` (or `"google"`). Use a yellow notice for `minor` and a red notice for `major`. Each banner links to the status page. The shell's chaos indicator can use `activeIncidents(state)`.

**Status page.** `query("chaos.status", { platform })` returns:
- `name`: "Meta Business status (simulated)" / "Google Ads Status Dashboard (simulated)".
- `overall` and `components[]`, each with a status of `operational`, `degraded_performance` or `partial_outage`.
- `active[]` and `recent[]` (each with `phase` and visible `updates`), `banners`, and `transientErrorRate`.

**UI glitches.** `uiGlitchFor(state, surface, key, platform?)` returns `UiGlitch | null`. The answer is deterministic for the same seed, incident, surface and key, so it stays stable across re-renders.

- `surface` is one of `table`, `chart`, `summary`, `insights`, `columns`, `save`, `publish` or `action`. A suffix is allowed: `table:campaigns`.
- `key` is a stable id for the surface instance. Prefix it with the platform (`"meta:campaigns-table"`, `"google:ad:123:save"`) or pass `platform`. For action surfaces, include something that changes on every attempt (e.g. `google:ad:123:save:${attempt}`), so a retry usually succeeds.
- Only a share of surface instances (`params.surfaceShare`, 25-90%) glitch during an incident.
- Each glitch has a `onceKey`. Record it (e.g. in a `useRef` or `sessionStorage`) so a one-shot glitch like a columns reset happens once per incident, not on every render.
- **The engine state is never wrong.** Glitches only change presentation.

| `kind` | What the UI does |
|---|---|
| `ui_stale_data` | Render numbers as of `glitch.asOf` (`now - staleHours`). Call the reporting query with an `asOf` or `until` time if it supports one, or freeze the previous snapshot. Hide data newer than that. Clicking the table's refresh button clears the glitch for that `onceKey`. |
| `ui_blank_table` | Render the table's normal empty state (`blankUntilReload: true`) until the user clicks refresh or reloads. Then mark `onceKey` as done. |
| `ui_columns_reset` | Switch the column preset to `glitch.resetToPreset`: "Performance" on Meta, "Default" on Google. Do this once per `onceKey`. The user's saved preset is still available in the menu. |
| `ui_spinner_hang` | Check **before** dispatching. Show the spinner for `hangMs` (8-45s) and swap in `slowText` after about 5s. If `outcome === "succeeds"`, dispatch and show success. If `outcome === "asks_retry"`, **don't dispatch**: show `retry.title` and `retry.message` with a Try again button, and dispatch when the user clicks it. This way the engine never double-applies a command. |
| `ui_toast_error` | Dispatch normally. If the result is `ok`, show the error toast `glitch.toast` (Meta "Something went wrong..." / Google "An error occurred...") instead of the success message. The change **did** apply, and the learner finds out after refreshing, just like the real thing. If the result is not ok, show the real error. |

Example:

```tsx
const glitch = useSimSelector((s) => uiGlitchFor(s, "table", "meta:campaigns"));
const [dismissed, setDismissed] = useState<string | null>(null);
const blank = glitch?.kind === "ui_blank_table" && dismissed !== glitch.onceKey;
const asOf = glitch?.kind === "ui_stale_data" && dismissed !== glitch.onceKey ? glitch.asOf : undefined;
// Refresh button: setDismissed(glitch?.onceKey ?? null)
```

At level 2 and 3, `uiGlitchFor` can also return background glitches outside incidents (`incidentId: null`). These change every sim hour.

---

## 3. Commands and queries (in the `chaos` system)

| Name | Kind | Purpose |
|---|---|---|
| `chaos.incident.start` | command | `{kind, platform: meta, google or all, durationHours = 3, startsInHours = 0, title?, message?, params?}`. Starts a manual incident, for scenarios and practice. |
| `chaos.incident.resolve` | command | `{id}`. Resolves an incident now and publishes the "resolved" update. |
| `policy.account.requestReview` | command | `{accountId}`. Requests review of a restricted Meta account, or appeals a suspended or on-hold Google account. The decision arrives as a notification. |
| `policy.account.acknowledgeStrike` | command | `{accountId}`. Google only: acknowledges a strike so the hold can lift. |
| `chaos.incidents` | query | `{platform?, scope: active or recent}`, with `phase` and visible updates. |
| `chaos.status` | query | `{platform}`. The status page model (see 2.4). |
| `chaos.uiGlitch` | query | `{surface, key, platform?}`. The same answer as `uiGlitchFor`, for API and MCP clients. |
| `policy.account` | query | `{accountId}`. Returns the Account Quality view: status, strikes, holdUntil, deliveryBlocked, violations (false-positive flag hidden), review, canRequestReview. |
| `policy.appeals` | query | `{accountId?, platform?}`. The decision is revealed only after the appeal is resolved. |
| `policy.catalog` | query | `{platform?}`. Every simulated policy with its name, section, explanation, fix and link. |
| `policy.preview` | query | `{ad: AdReviewInput}`. A dry-run review with no false positives, like Google's inline policy warnings. |

---

## 4. Sources (verified 2026-11)

- Meta Advertising Standards: https://transparency.meta.com/policies/ad-standards/
- Meta Privacy Violations and Personal Attributes: https://transparency.meta.com/policies/ad-standards/objectionable-content/privacy-violations-personal-attributes/
- Meta Health and Wellness ("Today" version, after the Jul 23 2026 revision): https://transparency.meta.com/policies/ad-standards/restricted-goods-services/health-wellness/
- Meta Non-functional landing page: https://transparency.meta.com/policies/ad-standards/product-format-specific-policies/non-functional-landing-page/
- Meta Prohibited Commercial Practices: https://transparency.meta.com/policies/ad-standards/deceptive-content/prohibited-commercial-practices/
- Meta Alcohol: https://transparency.meta.com/policies/ad-standards/restricted-goods-services/alcohol/
- Meta Special Ad Categories: https://www.facebook.com/business/help/298000447747885
- Google Ads policies index: https://support.google.com/adspolicy/answer/6008942
- Google Editorial: https://support.google.com/adspolicy/answer/6021546
- Google Destination requirements: https://support.google.com/adspolicy/answer/6368661
- Google Misrepresentation: https://support.google.com/adspolicy/answer/6020955
- Google Trademarks: https://support.google.com/adspolicy/answer/6118
- Google Healthcare and medicines: https://support.google.com/adspolicy/answer/176031
- Google Financial Services Verification: https://support.google.com/adspolicy/answer/10770884 (country selector re-checked 2026-11-30: 42 locations, no US/CA) and regulators/dates: https://support.google.com/adspolicy/answer/12390454
- Google ad status ("Eligible (limited)" / "Approved (limited)"): https://support.google.com/google-ads/answer/9789379
- Google strikes: https://support.google.com/adspolicy/answer/10922738
- Meta Graph API error handling: https://developers.facebook.com/docs/graph-api/guides/error-handling and https://developers.facebook.com/docs/marketing-api/error-reference
- Google Ads API common errors: https://developers.google.com/google-ads/api/docs/best-practices/common-errors

Simplifications: the alcohol country lists and trademark list are representative sim lists, not legal references; the FSV list mirrors Google's page as of 2026-11-30. Meta's exact account-restriction thresholds aren't public; the 2/4/6 ladder is a teaching approximation.

## 5. Open items for other teams

- **Foundation (`packages/engine/src/index.ts`):** add the following exports so the web app, API and MCP server can import them:
  ```ts
  export * from "./policy/index.ts";
  export {
    activeIncidents, activeBanners, uiGlitchFor, reviewDelayMultiplier, reportingExtraDelayHours, isBillingHold,
    transientErrorRate, incidentPhase, visibleUpdates, INCIDENT_KINDS, INCIDENT_TEMPLATES,
    type Incident, type IncidentKind, type IncidentUpdate, type IncidentPhase, type UiGlitch, type UiSurface,
  } from "./chaos/index.ts";
  ```
  This compiles cleanly; it was checked against the current tree.
- **Meta and Google platform teams:** follow the flow in 1.2. Pass `reviewDelayMultiplier` and `reportingExtraDelayHours`, and check `policyDeliveryBlocked` before spending.
- **Shell:** render the banners and the chaos indicator from `activeIncidents` and `activeBanners`, and link to a status page built from `chaos.status`.
