# Paperbid architecture and team contract

Paperbid is a free, open-source "paper trading" simulator for paid media. Beginners build Meta Ads and Google Ads campaigns with paper money, the engine simulates delivery as realistically as possible (learning phases, auctions, pacing, attribution lag, policy rejections, even platform glitches), and an API / CLI / MCP server lets tools like Claude, Composio and Windsor-style connectors drive the simulated accounts.

**Product principles**
1. **Realism first.** Mirror the real platforms' workflows, names, field labels, limits, defaults, statuses, error messages and reporting behavior as of the current date (late 2026). Research the current platform: don't rely on memory. Cite sources in `docs/platforms/*.md`.
2. **Own visual identity.** Follow the platforms' workflows, structure and terminology, with Paperbid's own visual design; fidelity is about workflow and behavior, not appearance. Never use Meta/Google logos, product logos or brand marks or copy their trademarked visual assets. Say "Meta Ads (simulated)" / "Google Ads (simulated)". Footer: "Not affiliated with Meta or Google."
3. **Beginner-friendly but honest.** Coaching hints are optional (`settings.coaching`); the sim never makes things easier than reality.
4. **Deterministic.** Same seed + same command history = same world. Never use `Math.random()` or `Date.now()` in the engine; use `ctx.rng` and `ctx.now`.
5. **Local-first, no backend database.** Hosted site: engine runs in the browser, state in IndexedDB. Local mode (`npm run local`, later `npx paperbid`): state in `~/.paperbid`, shared by the web app, REST API, CLI and MCP server.

## Repo layout

```
apps/web                 Next.js 16 app (App Router, Tailwind v4, React 19)
packages/engine          Pure TypeScript simulation engine (no DOM, no Node APIs)
packages/store           File-backed workspace store for local mode (Node only)
packages/cli             `paperbid` CLI
packages/mcp             MCP server (stdio)
docs/                    Architecture, platform research, contributing
```

TypeScript runs directly in Node 26 via type stripping. In the engine: relative imports end in `.ts`, type-only imports use `import type`, no enums / namespaces / parameter properties (`erasableSyntaxOnly`).

## Engine model

`SimState` (core/types.ts) is one JSON-serializable object: clock, ad accounts with paper money, brands, `meta`, `google`, `chaos`, `stats`, `log`, `notifications`, `scenario`, `settings`, `counters`.

Four pure functions (core/engine.ts), used by every client:

| Function | What it does |
|---|---|
| `createWorkspace(opts)` | New state; calls each system's `init` |
| `apply(state, {type, payload, actor})` | Validates payload with the command's zod schema, clones state, runs handler, logs it. Returns `{ok, state, data?, error?}`. Input is never mutated. |
| `advance(state, hours)` | Moves the clock in 1-hour steps, calling every system's `tick(draft, ctx, {from,to,dayStart})` (`dayStart` = 00:00 UTC; per-account local days: see Time zones) |
| `query(state, name, params)` | Pure read |

### Time zones

`state.now` is one UTC instant for the whole workspace, and every stored timestamp is a UTC instant. Each ad account
reads days and hours in its own IANA zone (`AdAccount.timezone`, fixed at creation; default: the brand's zone, else
`America/Chicago`), as on the real platforms: daily budgets reset, pacing hours and ad schedules run, `StatRow.date`
is written, "today / yesterday / last 7 days" resolve and Meta billing days count at the account's local midnight, DST
included (23- and 25-hour days). Helpers in `core/time.ts` (`localDateOf`, `localHourOf`, `zonedInstant`,
`zonedStartOfDay`, `isLocalDayStart`, `hoursInLocalDay`; Intl-based, memoized, deterministic) and `core/clock.ts`
(`accountZone`, `accountDate`, `accountHour`, `accountDayStart`, `accountMidnight`, `localWindow`). Google billing
is the one exception: Google's billing pages use Pacific time whatever the account zone, so Google billing months and
promotion dates use `google/spec/account.ts` `BILLING_TIME_ZONE` (America/Los_Angeles). Rules:

- Never derive an account's date or hour with `iso.slice(0, 10)`, `dateOf(state.now)` or `getUTCHours()`: use
  `accountDate(state, accountId, iso?)` / `accountHour`. Turn a local date into an instant with `accountMidnight` or
  `zonedInstant`, never `date + "T00:00:00Z"`.
- In ticks, build `localWindow(state, accountId, window)` per account and use its `date`, `hour`, `dow` and
  `dayStart` (the account's midnight). Midnight jobs (budget day, learning roll-ups, Google compaction, monthly bills,
  experiments) run per account at its own `dayStart`; workspace-wide jobs (market, chaos pruning) stay on UTC days.
- Calendar dates (`YYYY-MM-DD`) in state are always the owning account's local dates.
- Back-compat: `AdAccount.clockZone` is set to the zone at creation. Accounts saved before per-account zones have no
  `clockZone` and always ran on UTC days. Real accounts can't change zone, so loading (`unpackState` /
  `readWorkspaceExport` -> `migrateState`, core/migrate.ts, `schemaVersion` 1 -> 2) sets their `timezone`,
  `clockZone` and Google customer `timeZone` to `Etc/UTC` ("(GMT+00:00) UTC", `timeZoneLabel()`), so the zone shown
  matches how their days were computed and their history stays as it was. Never migrate inside `apply()`/`advance()`.
- Web: platform shells call `useDisplayZone(accountId)` (`lib/sim/display-zone-hook.ts`), and the platform formatters
  show timestamps in that zone (`wallDate`, `toZonedInput`/`fromZonedInput` for `datetime-local` inputs). Workspace
  surfaces (sim bar, home, settings, CLI) show the shared clock in UTC and label it.

`catalog()` lists every command and query with JSON Schemas; the API, MCP server and CLI are generated from it, so **every user-facing capability must exist as an engine command or query** with a good `description`.

### Systems

A `SimSystem` (`{id, init?, commands?, queries?, tick?, injectFailure?, onAccountCreated?}`) owns one slice. `onAccountCreated` runs inside `account.create` (via `apply()`), so a platform can set up its per-account records immediately (Meta uses it for the Business portfolio, Page and Instagram account). Registered in `src/systems.ts` (tick order): workspace, market, chaos, meta, google, scenarios.

### Conventions

- Command types are namespaced: `meta.campaign.create`, `google.keyword.add`, `account.create`. Queries: `meta.insights`, `google.searchTerms`.
- Handlers mutate `draft` in place; reject with `fail({code, message, field?, platformCode?, title?})`. Messages should read like the real platform's error (e.g. Meta `(#100) Invalid parameter` style, Google Ads `BUDGET_ERROR` style), plus `field` for inline form errors.
- Use `ctx.nextId(key)` for ids. Meta ids look like `120215678901234567` (18 digits). Google ids are numeric (`21345678901`).
- **Money:** spend MUST be bounded by `spendableBudget(account)` and recorded with `chargeAccount(account, amount)` (core/workspace.ts). At $0 balance the account goes `unsettled` and delivery stops.
- **Stats:** delivery writes `StatRow`s (one entity/day, optional `segment` for breakdowns, optional `keys` e.g. `{keywordId, searchTerm}`) with `availableAt` for reporting delay. Today's row may be written incrementally per hour. Keep state small: no per-hour rows, bounded segments (aim < 3 MB of packed JSON for a busy 90-day account). At rest, `packState()` (core/pack.ts, format `@3`; `@1` and `@2` still load) stores row shapes, contexts and keysets once, entity collections as dictionary-coded tables, and unchanged fictional-brand sections as a template reference; Google keeps detail grains (keywords, search terms, landing pages...) daily for 31 days, then weekly, then monthly after 49 days (`RETENTION` in google/delivery/constants.ts).
- **Notifications:** `ctx.notify({platform, severity, title, body, ref})` for things a platform would email/alert about (ad rejected, learning limited, payment failed, budget reached).
- **Chaos:** `apply()` consults the chaos failure injector for transient errors. `state.chaos.incidents` holds time-windowed incidents; `ui_*` incidents are rendered by the web app (see chaos/types.ts).
- **Platform constants** (limits, char counts, min budgets, objective/bid-strategy names, defaults) live in `src/<platform>/spec/` with a source URL and a "verified" date per item, so the community can keep them current.
- Tests: `node:test` files next to code (`*.test.ts`); run `npm test` at the root (every workspace, including `apps/web/src/**/*.test.ts`, plus `.github/scripts` tests). Typecheck: `npm run typecheck` (engine, store, MCP, CLI, web). Lint: `npm run lint`.
- **Public engine API** (`@paperbid/engine`): core functions and types, plus namespaces `meta`, `google`, `market` (e.g. `meta.computeDeliveryStatus`, `google.visibleMetrics`, `google.googleSpec`), `FICTIONAL_BRANDS`, the policy library (`reviewAd`, ...), the chaos selectors (`activeIncidents`, `uiGlitchFor`, ...) and scenario helpers and query shapes (`SCENARIOS`, `getScenario`, `formatValue`, `ScenarioSummary`, `ScenarioStatus`, ...). Subpath exports `@paperbid/engine/compat` and `@paperbid/engine/market` expose those modules directly; they resolve to the TypeScript sources, so they work in Next and under plain `node --test`. Don't import engine files by relative path from other workspaces.
- **Reading stats:** never sum raw rows across Google grains (`keys.grain`); read Google rows through `google.visibleMetrics` (implied metrics, conversion lag). Meta "Results" come from the ad set's optimized event (`purchases@7d_click`, ...), never a generic `conversions` key.

## Web app

- Root layout wraps everything in `<SimProvider>` (`src/lib/sim/provider.tsx`). Use `useSim()` → `{state, ready, dispatch, advance, query}` and `useSimSelector(fn)`. `dispatch` resolves to a `CommandResult`; on `!ok` show `error` the way the platform would (inline field error, dialog, or toast).
- Client components only for sim-driven UI (`"use client"`). This is Next.js 16 with `cacheComponents`: read `node_modules/next/dist/docs/` before using unfamiliar APIs.
- Do **not** run `next build` or `next dev` during parallel build phases (the `.next` dir is shared). Typecheck with `npx tsc -p apps/web --noEmit` and lint with `npx eslint <your files>`.
- Never bring windows to the front: if you need a browser, use headless Playwright only. Never use Claude in Chrome.

### Routes and ownership

| Path | Owner |
|---|---|
| `/` landing, `src/app/layout.tsx` | shell |
| `src/app/(sim)/layout.tsx`: the simulator chrome (thin top "sim bar": workspace, sim clock + fast-forward controls, paper-money balances, notifications, platform switcher, chaos indicator) | shell |
| `/home` (workspace dashboard), `/onboarding`, `/settings` (API keys, chaos level, export/import, workspaces) | shell |
| `src/components/shell/**`, `src/components/ui/**`, `src/components/glitch/**` | shell |
| `/meta/**` (simulated Meta Ads Manager, Events Manager, Business settings, etc.) | meta UI teams, split per `docs/platforms/meta.md` |
| `/google/**` (simulated Google Ads, Keyword Planner, Merchant Center, etc.) | google UI teams, split per `docs/platforms/google.md` |
| `/learn/**` scenarios and grading | scenarios team (later phase) |
| `src/app/api/**` except the market proxy | api team |
| `src/app/api/market/**`, `src/lib/market/**` | market team |

Platform UIs render below the sim bar and own their entire look within it (Meta and Google look different from each other, as in real life). Each platform team keeps its components under `src/components/<platform>/<team>/`.

## Cross-team interfaces (fixed)

- **Brands / market** (`packages/engine/src/market`): `Brand` type; `FICTIONAL_BRANDS` export; commands `brand.addFictional {templateId}` and `brand.add {brand}`. Web helper `src/lib/market/byo.ts` exports
  `buildByoBrand(input: {name, website, description, vertical, aov, seedKeywords: string[], locationCode?: number}, creds: {login, password}): Promise<Brand>`
  which calls DataForSEO (via the stateless proxy route `/api/market/dataforseo` if CORS requires). Credentials are stored only in the browser (`localStorage["paperbid:keys"]`, shape `{dataforseo?: {login, password}}`), never in `SimState`, never logged.
- **Policy** (`packages/engine/src/policy`): `reviewAd(input, rng, opts) => ReviewOutcome` used by both platforms when ads are created or edited. See that module's doc comment.
- **Chaos** (`packages/engine/src/chaos`): `activeIncidents(state, platform?)` selector; `ChaosState.incidents`.
- **Local REST API** (`apps/web/src/app/api/v1`): see `src/lib/sim/server-client.ts` for the core contract.

## Local mode

`npm run local` starts the web app with `NEXT_PUBLIC_PAPERBID_MODE=local`: the UI uses `ServerClient`, and `/api/v1/*` reads/writes `~/.paperbid` through `@paperbid/store`. The CLI and MCP server use `@paperbid/store` directly, so all four share one workspace. `paperbid serve` uses port 4100. The server-side routes also honor a runtime `PAPERBID_MODE=local` (used by the e2e tests). The MCP server needs no SDK (dependency-free protocol code in `packages/mcp/src/protocol.ts`); the official SDK is only a devDependency for tests. Reference: [docs/api.md](api.md), [docs/integrations.md](integrations.md), [docs/compat.md](compat.md).

## Testing

| Command | What it runs |
|---|---|
| `npm test` | `node:test` unit tests in every workspace + repo scripts |
| `npm run test:e2e` | `npm run build:local` (local-mode UI build in `.next-local`) and `next build`, then headless Playwright (`tests/e2e`): browser-mode flows (landing, onboarding, Meta Sales campaign, Google Search campaign, scenario + grade, export/import, every-route crawl, phone width) against `next start` on :3100, and local-mode REST / OpenAPI / CLI / MCP (stdio + HTTP via the official SDK client) / compat against :3101 with `PAPERBID_MODE=local`, and the local-mode UI (ServerClient) on :3102 sharing a data dir with the CLI |
| `npm run test:e2e:run` | the same without rebuilding |

Playwright always runs headless. Screenshots land in `tests/e2e/screenshots/` (gitignored) for visual review.

## Deployment (Vercel)

Project root directory: `apps/web` in this npm workspaces monorepo (Vercel installs from the repo root lockfile; keep "Include files outside the root directory" on, since `packages/*` are compiled by Next via `transpilePackages`). Build command `next build`, no env vars needed: without `NEXT_PUBLIC_PAPERBID_MODE=local` the app runs in browser mode, and every stateful API route (`/api/v1/*`, `/api/mcp`, `/api/compat/*`) answers `404 {code:"local_only"}`. Only the stateless DataForSEO proxy (`/api/market/dataforseo`) works on the hosted site. Client bundles must not import Node APIs; `@paperbid/store` and `@paperbid/mcp` are imported only from route handlers.
