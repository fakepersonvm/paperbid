## What this changes

<!-- One or two sentences. Link the issue: "Closes #123". -->

## Type

- [ ] Platform change / realism fix (constants, flows, labels, errors, delivery)
- [ ] New feature
- [ ] Bug fix
- [ ] Scenario or brand
- [ ] API / CLI / MCP
- [ ] Docs, tooling or CI

## Realism checklist (for platform-facing changes)

- [ ] Every new or changed platform constant has a **source URL** and a **verified date** (`verified: "YYYY-MM-DD"` or a `// Sources (verified YYYY-MM-DD)` header)
- [ ] Labels, error messages and statuses match the live platform's wording (sources linked below)
- [ ] No Meta or Google logos, product icons or brand marks; surfaces say "Meta Ads (simulated)" / "Google Ads (simulated)"
- [ ] If it's user-facing, it exists as an engine **command or query** with a good `description` (so the API, CLI and MCP get it too)

**Sources:**

<!-- Official links you checked, e.g. https://www.facebook.com/business/help/... (checked 2026-11-29) -->

## Engine checklist

- [ ] Deterministic: uses `ctx.rng` / `ctx.now`, never `Math.random()` / `Date.now()`
- [ ] Relative imports end in `.ts`, `import type` for types, no enums / namespaces / parameter properties
- [ ] Spend goes through `spendableBudget()` / `chargeAccount()`
- [ ] Tests added or updated (`*.test.ts` next to the code)

## Verified locally

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run lint -w @paperbid/web` (if web files changed)

## Screenshots

<!-- For UI changes: before / after. Blur any real account data. -->
