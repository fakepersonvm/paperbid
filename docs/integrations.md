# Integrations

How to connect Paperbid to AI assistants, automation platforms and reporting tools. Everything
here runs against **local mode** on your machine (see [api.md](api.md) for the full reference).
Paperbid simulates Meta Ads and Google Ads with paper money; it is not affiliated with Meta or
Google, and no real ad account is ever touched.

Status as of 2026-11:

| Integration | Works today | How |
|---|---|---|
| Claude Code | Yes | stdio MCP (`paperbid mcp`) or HTTP MCP (`/api/mcp`) |
| Claude Desktop | Yes | stdio MCP via `claude_desktop_config.json` |
| Other MCP clients (Cursor, VS Code, Codex, Goose, MCP Inspector...) | Yes | stdio or Streamable HTTP |
| Any OpenAPI client (Postman, Insomnia, codegen, LLM tool frameworks) | Yes | `/api/v1/openapi.json` |
| Composio | Yes, as local tools | generate tools from the catalog/OpenAPI, or wrap the platform-compatible endpoints (below) |
| Scripts and SDKs written for the Meta Marketing API / Google Ads API REST | Yes | `/api/compat/meta/v27.0/...` and `/api/compat/google/v26/...` ([compat.md](compat.md)) |
| Windsor and other marketing data platforms | Partly | daily CSV/JSON export (`/api/compat/export`) as a file or Google Sheets source; their native Meta/Google connectors can't be pointed at Paperbid |

## Claude Code

From the repo root (or anywhere, with an absolute path):

```sh
# stdio: Claude Code starts the server itself; the web app does not need to be running
claude mcp add --transport stdio paperbid -- node /path/to/paperbid/packages/mcp/bin/paperbid-mcp.js

# after publishing / with npx
claude mcp add --transport stdio paperbid -- npx -y paperbid mcp

# a separate sandbox for Claude (env vars go before the name, with another option in between)
claude mcp add --env PAPERBID_DATA_DIR=$HOME/.paperbid-claude --transport stdio paperbid -- npx -y paperbid mcp

# HTTP: while `paperbid serve` is running
claude mcp add --transport http paperbid http://localhost:4100/api/mcp
# with a token (PAPERBID_API_TOKEN set for `paperbid serve`)
claude mcp add --transport http paperbid http://localhost:4100/api/mcp --header "Authorization: Bearer $PAPERBID_API_TOKEN"
```

Add `--scope user` to make it available in every project, or `--scope project` to write it to a
shared `.mcp.json`:

```json
{
  "mcpServers": {
    "paperbid": { "command": "npx", "args": ["-y", "paperbid", "mcp"] }
  }
}
```

Then ask, for example: *"Look at my Paperbid workspace, create a Meta sales campaign for the
fictional apparel brand Northloop with a $40/day budget, run it for a week and tell me what the learning
phase did."* The server's instructions teach the loop: `workspace_summary` -> `catalog` ->
`run_command` -> `advance_time` -> `run_query`.

The server also has platform-style tools modeled on the official Meta Ads and Google Ads MCP
servers (`meta_get_insights`, `meta_create_campaign`, `google_search` with GAQL,
`google_get_search_terms`, `google_create_campaign`, ...), which speak the real APIs' field names
and errors. Try: *"Use google_search to find keywords with a quality score under 6, then check last
week's search terms and add the wasteful ones as negatives."* Tool list: [compat.md, MCP tools](compat.md#mcp-tools).

Syntax reference: [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) (verified 2026-11).

## Claude Desktop

Edit `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`, Windows:
`%APPDATA%\Claude\`), then restart Claude Desktop:

```json
{
  "mcpServers": {
    "paperbid": {
      "command": "node",
      "args": ["/absolute/path/to/paperbid/packages/mcp/bin/paperbid-mcp.js"],
      "env": { "PAPERBID_DATA_DIR": "/Users/you/.paperbid" }
    }
  }
}
```

With the published package use `"command": "npx", "args": ["-y", "paperbid", "mcp"]`. If Claude
Desktop can't find `node`/`npx` (GUI apps don't always see your shell PATH), use the absolute
path from `which node`. Node 22.18+ is required.

Claude Desktop's "custom connector" setting is for remote servers reachable from the internet; a
server on `localhost` should use the stdio config above.

## Other MCP clients

- **stdio**: command `npx -y paperbid mcp` (or `node <repo>/packages/mcp/bin/paperbid-mcp.js`).
- **Streamable HTTP**: `http://localhost:4100/api/mcp` while `paperbid serve` runs, or start a
  standalone endpoint with `paperbid mcp --http --port 4101` -> `http://127.0.0.1:4101/mcp`.
- **MCP Inspector**: `npx @modelcontextprotocol/inspector npx -y paperbid mcp`.
- Want one tool per command/query instead of the generic `run_command`? Add `--tools all` (or
  env `PAPERBID_MCP_TOOLS=all`).

The server speaks both the `initialize`-based protocol revisions (2024-11-05 through
2025-11-25) and the stateless 2026-07-28 revision.

## REST and OpenAPI clients

```sh
paperbid serve
curl -s http://localhost:4100/api/v1/openapi.json -o paperbid-openapi.json
```

Import `paperbid-openapi.json` into Postman/Insomnia/Bruno, generate a client
(`npx openapi-typescript paperbid-openapi.json -o paperbid.d.ts`), or hand it to an agent framework
that builds tools from OpenAPI. Each command is its own operation (`operationId` such as
`meta_campaign_create`), so tool-from-OpenAPI importers produce one well-described tool per
platform action.

Calling from a browser app on another port (for example a Vite dev server on
`localhost:5173`) works out of the box: loopback origins get CORS headers. For any other origin,
set `PAPERBID_CORS_ORIGINS=https://your.app` (and preferably `PAPERBID_API_TOKEN`).

## Composio

Composio does not (as of 2026-11) import an OpenAPI file as a toolkit, and its hosted tools run
in Composio's cloud, which cannot reach `localhost`. What works is Composio's **local tools**
(experimental), which execute in your own process next to Paperbid
([docs](https://docs.composio.dev/docs/extending-sessions/custom-tools-and-toolkits), verified
2026-11). Generate them from the Paperbid catalog so every command becomes a tool:

```ts
// paperbid-composio.ts  (npm i @composio/core zod; run while `paperbid serve` is up)
import { Composio, experimental_createTool } from "@composio/core";
import { z } from "zod/v3";

const API = "http://localhost:4100/api/v1";
const headers = { "content-type": "application/json", ...(process.env.PAPERBID_API_TOKEN ? { authorization: `Bearer ${process.env.PAPERBID_API_TOKEN}` } : {}) };
const { entries } = await (await fetch(`${API}/catalog`, { headers })).json();

const tools = entries.map((e: { kind: string; name: string; description: string }) =>
  experimental_createTool(`PAPERBID_${e.name.replace(/\W+/g, "_").toUpperCase()}`, {
    name: e.name,
    description: `${e.description} (Paperbid ${e.kind}; simulated, paper money)`,
    // Pass the payload through; the Paperbid engine validates it and returns platform-shaped errors.
    inputParams: z.object({ payload: z.record(z.any()).default({}).describe("See GET /api/v1/catalog for the schema") }),
    execute: async ({ payload }) => {
      const url = e.kind === "command" ? `${API}/commands/${e.name}` : `${API}/query/${e.name}`;
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload) });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      return body;
    },
  }),
);

const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY });
const session = await composio.create("learner_1", { experimental: { localTools: tools } });
console.log((await session.tools()).length, "tools ready");
```

To keep the tool count small, filter `entries` (for example `GET /catalog?system=meta`) or
expose just the generic endpoints (`/commands`, `/query/{name}`, `/advance`). Alternatively, if
your Composio setup can attach an MCP server, point it at the Paperbid MCP endpoint instead.

Composio's own Meta Ads and Google Ads toolkits call the real platforms with OAuth; they can't be
redirected to Paperbid. To practice with platform-shaped tools, wrap the compat endpoints in local
tools instead, for example one tool that POSTs GAQL to
`http://localhost:4100/api/compat/google/v26/customers/{id}/googleAds:search` and one that GETs
`http://localhost:4100/api/compat/meta/v27.0/{object}/insights` ([compat.md](compat.md)). Code you
write this way works against the real APIs later with a different base URL and real credentials.
If your Composio project uses a custom toolkit with an OAuth2 auth config, point it at the local
OAuth endpoints ([OAuth](#oauth)) and it gets a bearer token the compat endpoints accept.

## OAuth

Some tools can only connect to an API through an OAuth 2.0 flow: custom connectors in automation
and data tools (n8n, Make, Airbyte's low-code builder, a Windsor-style "custom API" source),
Composio custom toolkits with an OAuth2 auth config, MCP clients that run the MCP authorization
flow, and SDK samples written for Facebook Login or Google OAuth. Paperbid runs a local
authorization server for them (full reference: [api.md, OAuth](api.md#oauth-for-tools-that-need-it)).

Fill in the tool's OAuth settings like this (port 4100 = `paperbid serve`):

| Setting | Value |
|---|---|
| Authorization URL | `http://localhost:4100/api/oauth/authorize` |
| Token URL | `http://localhost:4100/api/oauth/token` |
| Refresh URL | same as the token URL (`grant_type=refresh_token`) |
| Client ID | any name, e.g. `n8n` (it's shown on the consent page) |
| Client secret | empty if the tool uses PKCE; otherwise your `PAPERBID_API_TOKEN` (any value when no token is set) |
| Scopes | `ads_read ads_management` (Meta-style), `adwords` (Google-style) or `paperbid`; recorded, not enforced |
| Token placement | `Authorization: Bearer <access_token>` (Graph's `access_token` query param works too) |
| Discovery | `http://localhost:4100/.well-known/oauth-authorization-server` (also `/api/oauth/metadata`; RFC 8414, issuer `http://localhost:4100`) |
| Dynamic client registration | `POST http://localhost:4100/api/oauth/register` (RFC 7591, public clients with PKCE), for MCP clients without a preconfigured client id |

The consent page opens on a normal browser navigation from the tool's own site or another
localhost port (the API's cross-site checks let top-level page loads of the consent page through;
the Allow / Deny form still only posts from Paperbid itself). Each authorization code works once
(RFC 6749 section 4.1.2): a second exchange gets `invalid_grant`. The consent page shows the tool name and where the code goes. With `PAPERBID_API_TOKEN` set you
approve either from a browser that opened the `paperbid serve` sign-in link or by typing the token
into the page. Access tokens last an hour and refresh tokens a year; rotating
`PAPERBID_API_TOKEN` revokes them all. The tokens work on the REST API, `/api/mcp` and both compat
APIs, so an OAuth-only tool can use the platform-shaped endpoints:

- **Meta-style clients** (Facebook Login manual flow): set the dialog URL to
  `http://localhost:4100/api/compat/meta/v27.0/dialog/oauth`, exchange codes at
  `http://localhost:4100/api/compat/meta/v27.0/oauth/access_token`, then call
  `.../v27.0/me/adaccounts`, `.../act_<id>/insights`, `.../<form_id>/leads` and so on.
  `grant_type=fb_exchange_token` gives a 60-day token, and `debug_token` validates one.
- **Google-style clients**: authorization and token URLs above, base URL
  `http://localhost:4100/api/compat/google/v26/`. `access_type=offline` and `prompt=consent` are
  ignored (a refresh token is always issued).
- **Server-to-server**: `curl -s -X POST localhost:4100/api/oauth/token -d grant_type=client_credentials -d client_id=etl -d client_secret=$PAPERBID_API_TOKEN`.

Cloud services can't reach `localhost`. To connect one, expose Paperbid through a tunnel, set
`PAPERBID_API_TOKEN`, add the tunnel host to `PAPERBID_ALLOWED_HOSTS`, and use
`https://<tunnel>/api/oauth/...` in the tool. This does not change the limit below: connectors
hard-wired to graph.facebook.com or googleads.googleapis.com (Windsor's Facebook Ads and Google
Ads sources, Composio's Meta Ads and Google Ads toolkits) still can't be redirected; OAuth helps
tools where you can enter your own API base URL and OAuth endpoints.

## Windsor.ai and other marketing data platforms

Be aware of what is and isn't possible today:

- **Not possible**: Windsor (and similar tools such as Supermetrics, Funnel, Looker Studio
  connectors) pull data from the real Meta Marketing API and Google Ads API using OAuth, from their
  own cloud. Their Facebook / Google Ads connectors have no setting for another API host, so they
  can't be pointed at a simulated account, and their cloud can't reach your `localhost`.
- **Works today, platform-shaped**: Paperbid serves Graph API-style endpoints
  (`/api/compat/meta/v27.0/act_<id>/insights`, campaigns, ad sets, ads...) and Google Ads API-style
  REST (`/api/compat/google/v26/customers/<id>/googleAds:search` and `:searchStream` with GAQL,
  plus mutates). Anything that lets you set the API base URL (your own scripts, notebooks, the
  `facebook-business` Python SDK, REST clients) reads and writes Paperbid like the real thing. See
  [compat.md](compat.md).
- **Works today, for data platforms**: the daily export
  `GET /api/compat/export?platform=meta&level=campaign&format=csv` (or `platform=google`,
  levels down to ad / keyword) returns one row per day and entity with shared column names, so Meta
  and Google rows blend. Load it as a file upload / CSV source, or into Google Sheets, which
  Windsor, Looker Studio and most BI tools read. To refresh a Sheet automatically you must expose
  Paperbid to the internet yourself (for example a tunnel), set `PAPERBID_API_TOKEN` and add the
  tunnel host to `PAPERBID_ALLOWED_HOSTS`, then use
  `=IMPORTDATA("https://<your-tunnel>/api/compat/export?platform=meta&format=csv&token=<token>")`.
  With a token set, every route except `/api/v1/health` and `/api/v1/openapi.json` needs it (no
  header tricks get around it), and only the hosts you list are served, so the tunnel exposes
  nothing without the token. Treat the token like a password (it ends up in the Sheet formula and
  the tunnel's logs; use a long random one, e.g. `openssl rand -hex 24`, and rotate it when you're
  done); the default local setup never leaves your machine. Exported CSV text cells that look like
  spreadsheet formulas are prefixed with `'` so imported workspace names can't run as formulas.
- **Works today**: export reporting and load it as a file or sheet, which Windsor and most data
  platforms accept as a custom source (check the platform's current connector list for "file
  upload", "CSV" or "Google Sheets"):

  ```sh
  paperbid query <report query> key=value --json > report.json   # see: paperbid catalog -k query
  curl -s "localhost:4100/api/v1/query/<report query>?params=..." > report.json
  ```

  Convert the JSON rows to CSV with your tool of choice (for example `jq -r` or a spreadsheet
  import) and upload it, or push it to a Google Sheet that the data platform reads.
- **Learning angle**: comparing what the in-app reporting shows (with reporting delay and
  attribution lag) to the exported "final" numbers is a realistic exercise in why dashboards
  disagree with the ad platform.

## Environment variables

| Variable | Used by | Meaning |
|---|---|---|
| `PAPERBID_DATA_DIR` | all | Data directory (default `~/.paperbid`) |
| `PAPERBID_API_TOKEN` | REST, `/api/mcp`, `/api/compat`, `/api/oauth`, `paperbid mcp --http` | Require `Authorization: Bearer <token>` (or an OAuth access token from `/api/oauth/token`, or the UI session cookie from `/api/v1/session?token=`) on every route except health, OpenAPI and the OAuth endpoints. Also the OAuth signing key and client secret. Required to bind anything but loopback |
| `PAPERBID_CORS_ORIGINS` | REST, MCP HTTP | Extra allowed browser origins (comma list or `*`) |
| `PAPERBID_ALLOWED_HOSTS` | REST, MCP HTTP | Extra Host names to serve besides loopback (LAN IP, tunnel host). Only honored with a token; `*` = any |
| `PAPERBID_TRUST_PROXY` | REST, MCP HTTP | Number of reverse proxies you run in front of Paperbid (`true` = 1). Unset: `X-Forwarded-For`, `X-Real-IP` and `Forwarded` can only refuse a request, never admit one (see docs/api.md, Security model) |
| `PAPERBID_MCP_TOOLS` | MCP | `core` (default) or `all` |
| `PAPERBID_MCP_FILE_ROOTS` | MCP stdio | Extra folders `export_workspace` / `import_workspace` may use for `path` (OS path delimiter: `:` on macOS/Linux, `;` on Windows). The launch folder and the data dir are always allowed |
| `NO_COLOR` / `FORCE_COLOR` | CLI | Color output |

### Hosted site: DataForSEO proxy

The hosted site's only API route, `/api/market/dataforseo`, relays bring-your-own-brand lookups
when a direct browser call to DataForSEO is blocked. It accepts only same-origin browser requests
(`Sec-Fetch-Site: same-origin` and a matching `Origin`), allow-listed endpoints, 64 KB bodies
(counted while streaming) and five tasks per call, and rate-limits each client IP (20 calls per
minute, per server instance). Deployers should also add a Vercel Firewall rate-limit rule for
`/api/market/dataforseo` (for example 30 requests per minute per IP), since in-memory limits reset
with each function instance.
