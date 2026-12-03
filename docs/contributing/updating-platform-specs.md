# Updating platform specs

Platform constants are the facts Paperbid copies from the real platforms: character limits, minimum budgets, objective and bid strategy names, defaults, statuses and their reasons, error messages, policy names, column names, navigation labels. They live in spec files so the community can keep them current without reading delivery code.

| Platform | Spec files | Source registry |
|---|---|---|
| Meta Ads | `packages/engine/src/meta/spec/*.ts` (objectives, bidding, placements, creative, attribution, special ad categories, learning, statuses, errors, events, audiences, targeting, reporting, tools) | URLs in each file's `// Sources (verified ...)` header |
| Google Ads | `packages/engine/src/google/spec/*.ts` (account, ads, assets, bidding, budgets, campaign types, conversions, errors, keyword planner, keywords, limits, merchant, navigation, pmax, policy, recommendations, reporting, statuses, targeting) | `google/spec/sources.ts` (`SOURCES` keys plus the shared `VERIFIED` date) |
| Policy and chaos | `packages/engine/src/policy/catalog.ts`, `lexicon.ts`, `text.ts`, `chaos/catalog.ts` | Inline `verified` fields and header comments |
| Market benchmarks | `packages/engine/src/market/benchmarks.ts` (`BENCHMARKS_VERIFIED`) | Inline sources |
| Research docs | `docs/platforms/meta.md`, `docs/platforms/google.md`, `docs/policy-and-chaos.md` | "Sources (verified ...)" sections |

The code wins over the docs if they disagree; update both.

## The rule: every fact has a source and a verified date

A verified date says "someone compared this with the live platform or its official docs on this day". Use whichever of these forms fits the file; the [staleness script](../../.github/scripts/spec-staleness.mjs) understands all of them.

**File header** (Meta spec files, most engine files): covers every constant in the file.

```ts
// Sources (verified 2026-11-29):
// - Meta Business Help Center, "About the learning phase"
//   https://www.facebook.com/business/help/112167992830700
```

**Per-item citation** (Google spec files): a `Cited` object with a source key from `sources.ts`.

```ts
export const RSA_LIMITS = {
  headlines: { min: 3, max: 15, maxChars: 30 },
  cite: { source: "rsa", verified: VERIFIED } satisfies Cited,
};
```

**Per-item override**: when you re-check one item without re-checking the whole file, give it its own date instead of bumping the shared constant.

```ts
  cite: { source: "rsa", verified: "2027-02-14", note: "15 headlines confirmed in the RSA editor" } satisfies Cited,
```

**Shared date constant**: `export const VERIFIED = "2026-11"` (Google), `const V = "2026-11"` (policy catalog), `BENCHMARKS_VERIFIED` (market). Bump one of these only when you've re-checked **everything** that references it.

Dates are `YYYY-MM-DD` (preferred) or `YYYY-MM`. A month-only date is treated as the 1st of the month, so it shows up as stale a little sooner.

## Which sources count

Use, in this order:

1. Official help centers: [Meta Business Help Center](https://www.facebook.com/business/help), [Google Ads Help](https://support.google.com/google-ads), [Merchant Center Help](https://support.google.com/merchants), the [Google Ads policies](https://support.google.com/adspolicy) and [Meta Advertising Standards](https://transparency.meta.com/policies/ad-standards/).
2. API references and changelogs: [Marketing API](https://developers.facebook.com/docs/marketing-api) and its [changelog](https://developers.facebook.com/docs/graph-api/changelog), [Google Ads API](https://developers.google.com/google-ads/api/docs/start), its [release notes](https://developers.google.com/google-ads/api/docs/release-notes) and the [Google Ads Developer Blog](https://ads-developers.googleblog.com/).
3. Official product announcements (Google Ads & Commerce blog, Meta for Business news).
4. What you saw in the live UI, with the date: write `// observed in Ads Manager 2026-11-29` next to the source. Screenshots go in the PR, not the repo, with account names and ids blurred.

Third-party blogs are fine as **supporting** evidence or to note that sources disagree (put it in `note`), never as the only source for a hard limit.

Where Paperbid deliberately simplifies (for example a curated targeting taxonomy), say so in the comment so nobody "fixes" it into something unrealistic.

## Step by step

1. **Find the constant.** Search the spec folders for the label or number (`grep -rn "Learning limited" packages/engine/src/meta/spec`). Spec files are re-exported through `spec/index.ts`, so most consumers import them by name.
2. **Check the live source.** Open the cited URL. If it moved, find the new official page.
3. **Change the value** and keep the platform's exact wording, casing and punctuation. API enum ids (`OUTCOME_SALES`, `MAXIMIZE_CONVERSIONS`) and UI labels ("Sales", "Maximize conversions") are separate fields; update whichever changed.
4. **Update the source and verified date.** Add new URLs to the file header, or to `google/spec/sources.ts` with a new key.
5. **Follow the change through.** Run `grep -rn "<CONSTANT_NAME>" packages apps` to find commands, delivery code or UI that hardcodes an assumption. If a behavior changed (not just a number), the commands or delivery code may need updating too; open an issue for the owning area if you can't do it yourself.
6. **Update the research doc** (`docs/platforms/*.md`) if the change affects the narrative.
7. **Run the checks.**

   ```sh
   npm run typecheck
   npm test
   node .github/scripts/spec-staleness.mjs --days 0 | grep <your file>
   ```

   Spec tests (`google/spec/spec.test.ts`, `meta/model.test.ts` and others) check internal consistency, for example that every objective lists known campaign types or that every bid strategy a campaign type allows exists.
8. **Open a PR** with the sources you checked in the description. Use the "Platform change / realism fix" box in the template.

## When the platform removes or renames something

- **Renamed:** change the label, keep the id stable unless the API id changed too. Old saved workspaces must still load.
- **Deprecated but still running:** keep it, mark it (add a `note` to its citation, or a `deprecated` flag if the spec type has one), and make creation reject it with the platform's current error if the platform does.
- **Removed:** remove it from creation flows, and decide what happens to existing entities the way the platform did (auto-migrated, paused, or left read-only). Note the date in the comment.
- **Rolling out / beta:** model what most accounts see today. Put the newer behavior behind a `note` or an issue until it reaches general availability.

## Schema changes

If the change needs a new field in `meta/types.ts` or `google/types.ts`, or changes `SimState`, call it out in the PR. Saved workspaces live in users' browsers and in `~/.paperbid`, so new fields need defaults and old data must still load.
