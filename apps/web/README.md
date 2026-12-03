# @paperbid/web

The Paperbid Next.js 16 app: landing page, simulator shell, Meta Ads (simulated), Google Ads
(simulated), guided scenarios, and (in local mode) the REST API, MCP endpoint and compat APIs.

See the root [README](../../README.md) for what Paperbid is and [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
for how the app, engine and tools fit together.

```sh
# from the repo root
npm run dev          # hosted/browser mode on :3000 (engine in the browser, state in IndexedDB)
npm run local        # local mode: state in ~/.paperbid, shared with the CLI and MCP server
npm run build        # production build (what Vercel runs; project root directory = apps/web)
npm test             # unit tests in every workspace (this app: src/**/*.test.ts)
npm run test:e2e     # build, then headless Playwright end-to-end tests (tests/e2e)
```
