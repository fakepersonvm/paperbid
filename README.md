# Paperbid

**Paper trading for paid media.** A free, open-source simulator for learning Meta Ads and Google Ads hands-on, with paper money instead of a credit card.

Build campaigns in a simulated Ads Manager and a simulated Google Ads account, fast-forward time, and watch what happens: learning phases, auctions, budget pacing, attribution lag, ad review, disapprovals, Q4 CPM spikes and the occasional platform glitch. Nothing touches a real ad account and nothing costs real money.

**Try it:** [paperbid.dev](https://paperbid.dev). No sign-up, and it runs entirely in your browser.

> Paperbid is not affiliated with, endorsed by or sponsored by Meta Platforms, Inc. or Google LLC. Meta, Facebook, Instagram, Google, Google Ads and YouTube are trademarks of their respective owners. They are named only to describe what is being simulated.

<!-- Screenshots: fictional brand data only, 1600x1000, light theme. Regenerate with
     E2E_README=1 npx playwright test -c tests/e2e/playwright.config.ts --project=browser readme -->
| | |
|---|---|
| ![Simulated Meta Ads Manager: campaigns table with a new sales campaign after its first week](docs/images/meta-ads-manager.png) | ![Simulated Google Ads: account overview with performance chart, campaigns, recommendations and search terms](docs/images/google-ads-overview.png) |
| *Meta Ads (simulated): Ads Manager* | *Google Ads (simulated): account overview* |
| ![Sim bar with the clock, fast-forward panel and paper-money balance](docs/images/sim-bar.png) | ![A guided scenario: the goals panel over Ads Manager](docs/images/scenario.png) |
| *The sim bar: clock, fast-forward, balances, notifications* | *Guided scenarios* |

## Contents

- [Why Paperbid](#why-paperbid)
- [Features](#features)
- [How realistic is it?](#how-realistic-is-it)
- [Quick start](#quick-start)
- [Drive it from code: REST, CLI and MCP](#drive-it-from-code-rest-cli-and-mcp)
- [Architecture](#architecture)
- [Keeping it current](#keeping-it-current)
- [Support and expectations](#support-and-expectations)
- [Contributing](#contributing)
- [License and disclaimer](#license-and-disclaimer)

## Why Paperbid

Most people learn paid media by spending a client's (or their own) money and making expensive mistakes: editing an ad set until it never exits learning, setting a $5 budget against a $40 CPA, bidding on "plumber jobs" for a plumbing company, launching the day before Black Friday with no approved ads. Paperbid lets you make those mistakes for free, see why they happened, and try again in an identical world.

It's built for:

- **Beginners** learning Meta Ads Manager and Google Ads hands-on.
- **Teachers and agencies** who want to give a whole class, or every new hire, the same scenario on the same seed and compare decisions.
- **Developers and AI agents** that need a safe, deterministic ad account to practice against through an API, CLI or MCP server.

## Features

- **A sandbox with paper money.** Ad accounts start with paper funds. Spend draws them down, account spending limits apply, and at $0 the account goes unsettled and delivery stops, just like a failed payment.
- **Meta Ads (simulated).** Ads Manager with campaigns, ad sets and ads, ODAX objectives, Advantage+ campaigns, Advantage+ audience, placements, special ad categories, budgets (CBO/ABO), bid strategies, attribution settings, the learning phase, Events Manager (pixel and Conversions API datasets), catalogs, instant forms and Leads Center, audiences, A/B tests, automated rules, billing, Business settings, Account Quality and the Ad Library.
- **Google Ads (simulated).** Search, Performance Max, Shopping, Demand Gen, Display, Video and App campaigns; keywords and match types, negative keywords, Quality Score and Ad Rank, responsive search ads and assets, bid strategies (Smart Bidding included), shared budgets, audiences, conversions and goals, search terms, auction insights, recommendations and optimization score, experiments, Keyword Planner, change history, policy manager, billing and a simulated Merchant Center.
- **A living market.** Ten fictional brands (DTC apparel, supplements, a Houston plumber, B2B SaaS, a fitness app, an Austin restaurant, a Phoenix mortgage broker, an online course, pet food, home cleaning), each with economics, a funnel, conversion lag, seasonality, a 150-300 keyword universe, Meta audiences, a product catalog, creatives and fictional competitors. Daily market conditions follow the retail calendar (the sim starts on Cyber Monday 2026), competitor pushes and random walks.
- **Bring your own business.** Add your own (or a client's) business with your own [DataForSEO](https://dataforseo.com/) key: Paperbid pulls real keyword volumes, top-of-page bids, competition and competitor domains for it (a typical import costs about $0.20 of DataForSEO credit). Keys stay in your browser's `localStorage` and are never stored in the workspace, logged or sent to Paperbid's servers.
- **Guided scenarios.** Set situations with goals and grading ("rescue a Learning limited ad set", "survive Black Friday on a fixed budget") on a fixed seed, so everyone gets the same world.
- **Policy review and enforcement.** Ads go through simulated review with real policy names, help-center style explanations, review delays, false positives, appeals, and account-level enforcement (Meta account restrictions; Google warnings, strikes and suspensions).
- **Chaos, on purpose.** Choose a chaos level from "off" to "chaos": transient API errors, delayed reporting, review backlogs, billing holds, stale tables and spinners that hang, with status-page updates. Real platforms do this; you should learn to handle it.
- **Coaching you can turn off.** Optional hints explain what just happened and why. The simulator never makes things easier than reality.
- **Deterministic.** Same seed plus the same command history gives exactly the same world. Export a workspace as JSON and anyone can replay it.
- **Local mode.** Run it on your machine and your workspace lives in `~/.paperbid`, shared by the web app, REST API, CLI and MCP server.
- **REST API, OpenAPI, CLI and MCP server.** Every capability is an engine command or query, and all three are generated from the engine catalog, so new platform features show up everywhere automatically.
- **Compatibility APIs (in progress).** Marketing API-style (`/act_<id>/insights`) and Google Ads API-style (`searchStream` with GAQL) endpoints, so tools that let you override the API base URL can read a Paperbid account like the real thing.

## How realistic is it?

Realism is the top priority. Paperbid follows the platforms' workflows, structure and terminology, with its own visual design. Behavior (defaults, limits, statuses, delivery and reporting) is researched against the official help centers and API references and re-checked on a schedule. Paperbid never uses Meta or Google logos or brand marks.

What it models:

- **Workflows and labels:** campaign creation flows, field labels, menu names, defaults and the order things appear in.
- **Limits:** character counts (30-character headlines, 90-character descriptions), asset counts, minimum budgets, account limits.
- **Statuses:** Meta's Delivery column (Active, Learning, Learning limited, In review, Rejected...), Google's primary statuses and reasons (Eligible (Limited), Limited by budget, Bid strategy learning...).
- **Errors:** messages shaped like the real ones, for example `(#100) Invalid parameter` from Meta or `BUDGET_ERROR` style errors from Google, with inline field errors in forms.
- **Delivery:** auctions, hourly pacing against a demand curve, the Meta learning phase (about 50 optimization events in 7 days) and significant edits that reset it, Quality Score and Ad Rank, impression share, Smart Bidding learning periods, creative fatigue.
- **Reporting:** reporting delay, attribution windows and conversion lag (today's numbers keep moving for days), breakdowns and segments, search terms reports, and why dashboards disagree with the platform.
- **Money:** paper balances, billing thresholds, spending limits, unsettled accounts.
- **Policy:** review times, disapprovals with policy names, limited approvals, special ad categories, appeals, account enforcement.
- **Market conditions:** Q4 auction pressure (Black Friday, Cyber Monday), election-year CPMs, seasonality per vertical, competitor events.

Where Paperbid simplifies (for example, a curated subset of Meta's detailed targeting taxonomy with simulated audience sizes), the code and docs say so. Platform constants live in spec files with a source URL and a verified date for every item. See [docs/platforms/meta.md](docs/platforms/meta.md) and [docs/platforms/google.md](docs/platforms/google.md).

Spotted something that doesn't match the live platform? [Open a "Doesn't match the real platform" issue](../../issues/new/choose). Those are the most valuable reports we get.

## Quick start

### Hosted (nothing to install)

Open **[paperbid.dev](https://paperbid.dev)**, pick a fictional brand (or bring your own with a DataForSEO key), and start building. Your workspace is stored in your browser (IndexedDB). Use **Settings > Export** to save it as a file or move it to another machine.

### Local mode (CLI, MCP and the web app on your machine)

Requires **Node.js 22.18 or newer** (26 recommended). Everything runs on your computer: no account, no server, no telemetry.

```sh
npx paperbid serve        # web app, REST API and MCP endpoint on http://localhost:4100
npx paperbid status       # sim clock, ad accounts, paper-money balances
npm install -g paperbid   # optional: a permanent `paperbid` command
```

Connect it to Claude Code (or any MCP client) over stdio. This works without `serve` running:

```sh
claude mcp add --transport stdio paperbid -- npx -y paperbid mcp
```

For Claude Desktop, add this to `claude_desktop_config.json` (Settings > Developer > Edit Config):

```json
{
  "mcpServers": {
    "paperbid": { "command": "npx", "args": ["-y", "paperbid", "mcp"] }
  }
}
```

Your workspaces live in `~/.paperbid` (override with `PAPERBID_DATA_DIR`). The web app, API, CLI and MCP server all read and write the same workspace, so a campaign Claude builds over MCP appears in the UI right away. More clients (Cursor, VS Code, Composio, data platforms): [docs/integrations.md](docs/integrations.md).

### From source

```sh
git clone https://github.com/fakepersonvm/paperbid.git
cd paperbid
npm install
npm run local                               # web app in local mode on http://localhost:3000
node packages/cli/bin/paperbid.js serve      # or the full local stack on http://localhost:4100
npm link -w @paperbid/cli                    # optional: puts this checkout's `paperbid` on your PATH
```

`npm run dev` starts the web app in hosted mode (browser storage, no API), which is what [paperbid.dev](https://paperbid.dev) runs.

## Drive it from code: REST, CLI and MCP

These surfaces exist only in local mode. On the hosted site the engine runs in your browser and there is no server to call.

```sh
# CLI: key=value pairs are typed from the command's schema
paperbid catalog -s campaign                      # find commands and queries
paperbid run account.addFunds accountId=act_1000123456789001 amount=250
paperbid advance 7d                               # fast-forward a week
paperbid query workspace.summary --json

# REST
curl -s localhost:4100/api/v1/health
curl -s -X POST localhost:4100/api/v1/advance -H 'content-type: application/json' -d '{"duration":"1d"}'
curl -s localhost:4100/api/v1/openapi.json -o paperbid-openapi.json   # OpenAPI 3.1

# MCP (Claude Code, Claude Desktop, Cursor, VS Code, any MCP client)
claude mcp add --transport stdio paperbid -- npx -y paperbid mcp           # stdio, no server needed
claude mcp add --transport http paperbid http://localhost:4100/api/mcp    # HTTP, while `paperbid serve` runs
```

Then ask your assistant something like: *"Create a Meta sales campaign for the fictional apparel brand Northloop with a $40/day budget, run it for a week and tell me what the learning phase did."*

The local server binds to `127.0.0.1`, checks `Host` and `Origin` headers, and can require a bearer token (`PAPERBID_API_TOKEN`). Full reference: [docs/api.md](docs/api.md). Recipes for Claude Code, Claude Desktop, Composio and data platforms: [docs/integrations.md](docs/integrations.md).

## Architecture

```
apps/web            Next.js 16 app (App Router, React 19, Tailwind v4): the simulated platforms,
                    the sim bar, onboarding, scenarios, settings, and the local REST/MCP routes
packages/engine     Pure TypeScript simulation engine: no DOM, no Node APIs, fully deterministic
packages/store      File-backed workspace store for local mode (~/.paperbid, lock file, atomic writes)
packages/cli        The `paperbid` CLI (generated from the engine catalog)
packages/mcp        The MCP server: stdio and Streamable HTTP
docs/               Architecture, platform research, API, market model, policy and chaos
```

The whole simulation is one JSON-serializable `SimState` (clock, ad accounts with paper money, brands, the Meta and Google slices, chaos, stats, change log, notifications, scenario, settings) and four pure functions that every client uses:

| Function | What it does |
|---|---|
| `createWorkspace(opts)` | New state from a seed |
| `apply(state, {type, payload})` | Validates the payload with the command's zod schema and runs it on a copy. Returns `{ok, state, data?, error?}`; rejected commands come back with platform-shaped errors |
| `advance(state, hours)` | Moves the clock hour by hour, ticking every system: workspace, market, chaos, meta, google, scenarios |
| `query(state, name, params)` | Pure read (insights, search terms, summaries...) |

`catalog()` lists every command (`meta.campaign.create`, `google.keyword.add`, `account.create`...) and query (`meta.insights`, `google.searchTerms`...) with JSON Schemas. The REST API, OpenAPI document, CLI and MCP tools are all generated from it.

On the hosted site the engine runs in your browser and state is kept in IndexedDB; there is no backend database. In local mode the web app talks to `/api/v1` and everything shares `~/.paperbid`.

The engine has no randomness of its own: it uses a seeded RNG (`ctx.rng`) and the sim clock (`ctx.now`), never `Math.random()` or `Date.now()`. TypeScript runs directly in Node via type stripping, with no build step for the engine.

Read more: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/market.md](docs/market.md), [docs/policy-and-chaos.md](docs/policy-and-chaos.md).

## Keeping it current

Ad platforms change every month. Paperbid keeps every platform constant (limits, labels, defaults, statuses, error messages, minimum budgets) in spec files under `packages/engine/src/meta/spec/` and `packages/engine/src/google/spec/`, each with a source URL and a "verified" date. A scheduled GitHub Action opens a **"Verify platform specs"** issue every month listing anything not re-checked in 90 days, and the **Platform changelog** issue form is the place to report changes as they happen.

Process and conventions: [docs/keeping-current.md](docs/keeping-current.md).

## Support and expectations

Paperbid is a free side project, built and maintained by one person ([Brayden Cruz](https://linkedin.com/in/brayden-cruz)) in spare time. Please read this before opening an issue:

- **Best effort, no SLA.** Issues and pull requests get read, but there's no promised response time. Some will sit for a while; some will be closed without a long explanation.
- **Realism reports come first.** "This doesn't match the live platform" issues get the most attention. Feature requests are welcome, but the answer is often "not now".
- **Pull requests:** for anything bigger than a fix, open an issue first so you don't build something that won't be merged. Small, focused PRs with tests are the ones that land.
- **No support for real ad accounts.** Paperbid never touches them, so questions about your live Meta or Google accounts are out of scope here.
- **Accuracy:** the platforms change constantly and the sim is a model, not a mirror. Treat results as practice, not forecasts.
- **Security problems:** report privately, as described in [SECURITY.md](SECURITY.md).

Want help with your real accounts? That's separate from this project: [send me a DM on LinkedIn](https://linkedin.com/in/brayden-cruz).

## Contributing

Contributions are very welcome, especially realism fixes from people who use Meta Ads and Google Ads every day. Start with [CONTRIBUTING.md](CONTRIBUTING.md), which covers:

- running the tests and typechecks,
- updating platform constants (with a source and verified date),
- [adding a fictional brand](docs/contributing/adding-a-brand.md),
- [adding a guided scenario](docs/contributing/adding-a-scenario.md),
- [updating platform specs](docs/contributing/updating-platform-specs.md).

Please read the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

```sh
npm install
npm run typecheck
npm test
npm run lint -w @paperbid/web
```

## License and disclaimer

Copyright © 2026 Brayden Cruz. Paperbid is free and open source under the [GNU AGPL-3.0](LICENSE): use it for anything, including at work, and if you run a modified version as a hosted service, share your changes under the same license. "Paperbid" and its logo are trademarks of Brayden Cruz; forks need their own name ([TRADEMARKS.md](TRADEMARKS.md)).

Paperbid is an educational simulator. It is **not affiliated with, endorsed by or sponsored by Meta or Google**. All trademarks belong to their owners and are used only to describe what is simulated. Results in Paperbid are simulated: they show how the platforms behave, not what your real campaigns will do. All brands, people, domains, phone numbers and competitors in the bundled data are fictional.
