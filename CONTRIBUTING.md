# Contributing to Paperbid

Thanks for helping people learn paid media without burning real money. Paperbid is useful only if it feels like the real Meta Ads and Google Ads, so **the most valuable contribution is often a small realism fix** from someone who uses the platforms every day: a renamed label, a new limit, a changed default, an error message worded differently.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Ways to help

| You have... | Do this |
|---|---|
| 5 minutes | Report a platform change with the **Platform changelog** issue form, or tick off an item in the open **Verify platform specs** issue |
| An hour | Fix a realism issue: update a spec constant, a label or an error message ([updating platform specs](docs/contributing/updating-platform-specs.md)) |
| An afternoon | [Add a fictional brand](docs/contributing/adding-a-brand.md) or [a guided scenario](docs/contributing/adding-a-scenario.md) |
| More | Pick up an issue labelled `help wanted`, or propose a feature first in an issue |

## Development setup

You need **Node.js 26** (22.18+ runs the TypeScript sources, but CI uses 26) and npm.

```sh
git clone https://github.com/fakepersonvm/paperbid.git
cd paperbid
npm install
npm run dev            # hosted mode: engine in the browser, state in IndexedDB, http://localhost:3000
npm run local          # local mode: state in ~/.paperbid, plus the REST API and MCP routes
```

There is no build step for the engine: Node runs TypeScript directly via type stripping.

| Path | What's there |
|---|---|
| `packages/engine` | The deterministic simulation engine. Pure TypeScript, no DOM, no Node APIs |
| `packages/engine/src/meta/spec`, `google/spec` | Platform constants with sources and verified dates |
| `packages/engine/src/market` | Brands, benchmarks, keyword universes, market conditions |
| `packages/engine/src/policy`, `chaos` | Ad review and enforcement; transient errors and incidents |
| `packages/engine/src/scenarios` | Guided scenarios and grading |
| `packages/store`, `packages/cli`, `packages/mcp` | Local mode storage, the `paperbid` CLI, the MCP server |
| `apps/web` | The Next.js app: the simulated platforms, sim bar, onboarding, settings, local API routes |
| `docs/` | Architecture, platform research and contracts, API, market, policy and chaos |

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before your first code change. It's short and it's the contract every part of the codebase follows.

## Tests and checks

Run these before you open a pull request; CI runs the same set on Node 26.

```sh
npm run typecheck                                        # engine + web
npm run typecheck -w @paperbid/store -w @paperbid/mcp -w @paperbid/cli
npm test                                                 # engine tests
npm test --workspaces --if-present                       # every package with tests
node --test ".github/scripts/*.test.mjs"                 # repo scripts
npm run lint -w @paperbid/web                             # or: npx eslint <files you changed>
npm run build                                            # production build of the web app
```

Useful while working:

```sh
node --test "packages/engine/src/meta/**/*.test.ts"      # one area
node --test --test-name-pattern "learning" "packages/engine/src/**/*.test.ts"
node .github/scripts/spec-staleness.mjs --days 0         # every verified marker and its age
```

Tests use `node:test` and live next to the code as `*.test.ts`. Engine tests should build a workspace with `createWorkspace({seed})`, drive it with `apply()` and `advance()`, and assert on `query()` results, the same way every client does.

## Engine rules

These keep the simulator deterministic and keep every client (web, REST, CLI, MCP) in sync. Reviewers will check them.

1. **Deterministic.** Use `ctx.rng` and `ctx.now`. Never `Math.random()`, `Date.now()` or `new Date()` without an argument in engine code. Same seed plus same commands must give the same world.
2. **Everything is a command or a query.** If a user can do it in the UI, it must exist as an engine command (changes state) or query (reads state) with a clear `description`, because the API, CLI and MCP tools are generated from the catalog.
3. **TypeScript that Node can strip.** Relative imports end in `.ts`, type-only imports use `import type`, and there are no enums, namespaces or constructor parameter properties.
4. **Handlers mutate the draft; reject with `fail()`.** Error messages read like the real platform's (Meta `(#100) Invalid parameter` style, Google Ads `BUDGET_ERROR` style), with `field` set for inline form errors.
5. **Money goes through the helpers.** Spend is bounded by `spendableBudget(account)` and recorded with `chargeAccount(account, amount)`.
6. **Keep state small.** One `StatRow` per entity per day (segments bounded); no per-hour rows.
7. **Ids look real.** Meta ids are 18 digits, Google ids are numeric. Use `ctx.nextId(key)`.

## Realism rules

- **Research the live platform.** Don't rely on memory or a blog post from 2023. Use official sources first: [Meta Business Help Center](https://www.facebook.com/business/help), [Meta for Developers](https://developers.facebook.com/docs/marketing-apis), [Google Ads Help](https://support.google.com/google-ads), [Google Ads API docs](https://developers.google.com/google-ads/api/docs/start), Merchant Center Help, and the platforms' official blogs and changelogs.
- **Cite it.** Every platform constant needs a source URL and a verified date. See [updating platform specs](docs/contributing/updating-platform-specs.md).
- **Match the words.** Labels, statuses and errors should use the platform's exact wording and capitalization.
- **Never make it easier than reality.** Coaching hints are optional extras (`settings.coaching`); the underlying behavior stays honest.
- **No logos or brand marks.** Follow the platforms' workflows, structure and terminology with Paperbid's own visual design, and never use Meta or Google logos, product icons or trademarked visual assets. Label surfaces "Meta Ads (simulated)" and "Google Ads (simulated)". Keep the footer "Not affiliated with Meta or Google."
- **Fictional data only.** Brands, people, domains, competitors and phone numbers (`555`) are made up. Never commit real ad account data, screenshots with real account names, or API keys.

## Common contributions

### Update a platform constant

Platform limits, labels, defaults, statuses, error messages and minimum budgets live in `packages/engine/src/meta/spec/` and `packages/engine/src/google/spec/`. Change the value, update the source and the verified date, adjust tests, and mention the change in your PR. Full guide: [docs/contributing/updating-platform-specs.md](docs/contributing/updating-platform-specs.md). How the project stays current overall: [docs/keeping-current.md](docs/keeping-current.md).

### Add a fictional brand

Brands are what the simulated platforms deliver against: economics, funnel, seasonality, a keyword universe, Meta audiences, catalog, creatives and competitors. Guide: [docs/contributing/adding-a-brand.md](docs/contributing/adding-a-brand.md). Background: [docs/market.md](docs/market.md).

### Add a guided scenario

A scenario sets up a situation, gives the learner a goal, and grades what they did. Guide: [docs/contributing/adding-a-scenario.md](docs/contributing/adding-a-scenario.md).

### Add a command, query or screen

Platform work follows the contracts in [docs/platforms/meta.md](docs/platforms/meta.md) and [docs/platforms/google.md](docs/platforms/google.md): the entity model, the command and query catalog, and which folder owns each route. New capabilities start as an engine command or query with tests; the UI dispatches it with `useSim().dispatch`. Curated MCP tools go in `packages/mcp/src/tools/` (see [docs/api.md](docs/api.md#adding-curated-tools-for-platform-teams)).

## Pull requests

- Keep PRs focused: one realism fix, one feature, one brand.
- Fill in the PR template, including the sources you checked.
- Add or update tests for engine changes.
- UI changes: include before and after screenshots (fictional data only).
- Write commit messages in the imperative ("Raise RSA headline limit to 15", not "raised").
- A maintainer reviews within about a week. Small realism fixes with a good source are usually merged quickly.

By contributing you agree that your contribution is licensed under the [GNU AGPL-3.0](LICENSE), the same license as the rest of Paperbid.

## Issue labels

| Label | Meaning |
|---|---|
| `realism` | Something doesn't match the live platform |
| `platform-change` | The platform changed; Paperbid needs to follow |
| `platform-specs` | The monthly "Verify platform specs" issue |
| `scenario` | Scenario proposals and fixes |
| `bug`, `enhancement` | The usual |
| `good first issue`, `help wanted` | Good places to start |

## Questions

Open an issue (the feature request form works for questions too) or ask in your pull request. Nobody minds beginner questions here: that's who Paperbid is for.
