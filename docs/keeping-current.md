# Keeping Paperbid current

Meta Ads and Google Ads change constantly: new campaign types, renamed objectives, retired bid strategies, new limits, different error messages, new policy rules, redesigned navigation. A simulator that was accurate in November 2026 can mislead a learner by spring. This document describes how Paperbid keeps up.

The process has four parts:

1. **Facts live in spec files**, each with a source URL and a verified date.
2. **Anyone can report a change** with the **Platform changelog** issue form.
3. **A monthly GitHub Action** opens a **Verify platform specs** issue listing every fact not re-checked in 90 days.
4. **Maintainers watch the official changelogs** and turn changes into issues.

## 1. Spec files with sources and verified dates

Everything Paperbid copies from a real platform lives in one place, never as a magic number in delivery or UI code:

| Area | Where |
|---|---|
| Meta Ads | `packages/engine/src/meta/spec/*.ts` |
| Google Ads and Merchant Center | `packages/engine/src/google/spec/*.ts` (source registry: `google/spec/sources.ts`) |
| Policy review and enforcement | `packages/engine/src/policy/catalog.ts`, `lexicon.ts`, `text.ts` |
| Simulated incidents and error messages | `packages/engine/src/chaos/catalog.ts` |
| Benchmarks (CPMs, CPCs, CVRs by vertical) | `packages/engine/src/market/benchmarks.ts` |
| Research narrative | `docs/platforms/meta.md`, `docs/platforms/google.md`, `docs/policy-and-chaos.md`, `docs/market.md` |

Every one of these carries a **verified date**: the day someone last compared the value with the live platform or its official documentation. The accepted forms are:

```ts
// Sources (verified 2026-11-29):                                  file header covering the file
cite: { source: "rsa", verified: "2026-11-29" }                    one item
cite: { source: "rsa", verified: VERIFIED }                        one item, shared date constant
export const VERIFIED = "2026-11";                                 the shared constant itself
```

In Markdown: `verified 2026-11-29` or `Last researched and verified: **2026-11-29**`.

Dates are `YYYY-MM-DD` (preferred) or `YYYY-MM` (read as the 1st of the month). How to change a value and its date step by step: [contributing/updating-platform-specs.md](contributing/updating-platform-specs.md).

**Spec files without any verified date are flagged** by the monthly check, so a new spec file can't silently skip this.

## 2. Reporting changes: the Platform changelog issue

Anyone who notices a change (a practitioner seeing a new option in their account, a reader of a platform announcement) opens a **Platform changelog** issue (`.github/ISSUE_TEMPLATE/platform_change.yml`). The form asks for:

- the platform and the kind of change (renamed, new limit, new default, removed, status, error message, policy, reporting, API...),
- before and after, with exact labels and numbers,
- an **official source URL** (required),
- the effective date or rollout status,
- where in Paperbid it applies, if known.

It labels the issue `platform-change` and `realism`. Things the simulator gets wrong that are *not* new platform changes use the **Doesn't match the real platform** form instead.

### Triage

A maintainer (or any contributor) triages new `platform-change` issues weekly:

1. **Confirm** the source is official and the change is generally available (not a limited beta). Beta-only changes get a `beta` note and wait.
2. **Locate** the spec constants, commands, delivery logic and screens affected. Add the file paths to the issue.
3. **Size** it: a value or label change is usually a `good first issue`; a behavior change (a new campaign type, a new learning rule) needs the owning area's contract doc (`docs/platforms/*.md`) updated first.
4. **Fix** in a PR that updates the value, the source and the verified date together, and closes the issue.

## 3. The monthly "Verify platform specs" issue

`.github/workflows/verify-platform-specs.yml` runs at 14:00 UTC on the 1st of every month (and on demand from the Actions tab). It runs `.github/scripts/spec-staleness.mjs`, which:

1. scans `packages/`, `apps/web/src/` and `docs/` (test files, `node_modules`, `.next` and build output excluded) for verified markers in all the forms above;
2. resolves shared constants (`verified: VERIFIED` picks up `export const VERIFIED = "2026-11"`, even when it's imported from another file) and resolves Google `source: "key"` citations to their URLs through `sources.ts`;
3. flags every marker **older than 90 days**, every spec file under `packages/engine/src/*/spec/` with **no** verified date, and any date in the future (a typo);
4. renders an issue body grouped by area (Meta, Google, Policy and chaos, Market and benchmarks, API/CLI/MCP, Web app, Docs) and file, with a checkbox, a link to the exact line, the age, and the source link when it knows it. Long files are collapsed and the body is capped below GitHub's size limit.

The workflow then:

- creates the `platform-specs` label if it doesn't exist;
- if an open **Verify platform specs** issue already exists, updates its title and body and adds a comment (so there's only ever one open);
- otherwise opens a new one titled `Verify platform specs (YYYY-MM): N item(s) older than 90 days`;
- does nothing if everything is fresh, and always writes the report to the run's job summary.

Run it with a different threshold, or as a dry run that only writes the job summary, from **Actions > Verify platform specs > Run workflow**.

### Working the issue

Pick a file, open each source, compare with the live platform, then either:

- **unchanged:** bump the verified date (per item, or the shared constant if you re-checked every item using it), or
- **changed:** fix the value, update the source and date, and update tests and the research doc.

Tick the boxes as PRs merge. Close the issue when the list is done. Next month's run opens a fresh one with whatever is still stale.

### Running the check locally

```sh
node .github/scripts/spec-staleness.mjs                       # markdown report, 90 days
node .github/scripts/spec-staleness.mjs --days 0              # every marker and its age
node .github/scripts/spec-staleness.mjs --format json         # for scripts
node .github/scripts/spec-staleness.mjs --now 2027-03-01      # what will be stale then
node .github/scripts/spec-staleness.mjs --fail-on-stale       # exit 1 if anything is stale or undated
node .github/scripts/spec-staleness.mjs --help
```

The script has no dependencies and its tests run in CI (`node --test ".github/scripts/*.test.mjs"`). CI also prints the top of the report to every run's job summary.

### Why 90 days

Both platforms ship changes continuously, but most user-visible changes are announced weeks ahead, and the Google Ads API ships a new version several times a year (with release notes). A quarterly re-check of each fact catches nearly everything without turning maintenance into a full-time job. Volatile areas get checked more often in practice because they generate Platform changelog issues.

## 4. Official changelogs to watch

All links checked 2026-11-29.

Maintainers (and anyone who wants to help) skim these and turn relevant changes into Platform changelog issues:

| Source | Why |
|---|---|
| [Meta Marketing API changelog](https://developers.facebook.com/docs/graph-api/changelog) and [Meta for Developers blog](https://developers.facebook.com/blog/) | API versions, deprecated fields, objective and Advantage+ changes, attribution window changes |
| [Meta Business Help Center](https://www.facebook.com/business/help) and [Meta for Business news](https://www.facebook.com/business/news) | Ads Manager UI changes, policy updates, learning phase guidance |
| [Meta Advertising Standards](https://transparency.meta.com/policies/ad-standards/) | Ad policy wording |
| [Google Ads API release notes](https://developers.google.com/google-ads/api/docs/release-notes) and [Google Ads Developer Blog](https://ads-developers.googleblog.com/) | Enums, statuses, campaign types, sunset dates |
| [Google Ads Help "New features & announcements"](https://support.google.com/google-ads/announcements/9048695) and the [Google Ads & Commerce blog](https://blog.google/products/ads-commerce/) | New features, bidding and budget changes, UI changes |
| [Advertising Policies Help announcements](https://support.google.com/adspolicy/announcements/9049431) | Upcoming policy changes with effective dates |
| [Merchant Center announcements change log](https://support.google.com/merchants/announcements/6192467) | Product data specification and feed changes |
| [Google Ads geotargets](https://developers.google.com/google-ads/api/data/geotargets) | Location ids used by brands (new CSV a few times a year) |

The yearly events matter too: Google Marketing Live (spring) and Meta's Q3/Q4 announcements usually bring the largest changes, and Q4 auction behavior (Black Friday, Cyber Monday) is what the market model's retail calendar reproduces.

## What "realistic" means when the platforms disagree with themselves

- Help center and API reference disagree: model what the **UI** does for most accounts; note the difference in the constant's `note`.
- A change is rolling out: model what most accounts see today; track the rollout in an issue and switch when it's broadly available.
- A limit is undocumented: use what's observed, say so (`observed in Ads Manager 2026-11-29`), and prefer the stricter value so the simulator never makes things easier than reality.

## Labels used by this process

| Label | Created by |
|---|---|
| `platform-specs` | The monthly workflow (created automatically) |
| `platform-change`, `realism` | The issue forms (create them once in the repo settings so they're applied) |

```sh
gh label create platform-change --color D93F0B --description "The platform changed; Paperbid needs to follow"
gh label create realism --color FBCA04 --description "Doesn't match the live platform"
gh label create scenario --color 0E8A16 --description "Guided scenarios"
```
