# Paperbid local API: REST, OpenAPI, CLI and MCP

Paperbid can be driven from outside the browser: a REST API, an OpenAPI 3.1 spec generated from the
engine, a `paperbid` CLI and an MCP server. All four work on **one shared workspace** in
`~/.paperbid` (or `$PAPERBID_DATA_DIR`), so a change made by Claude through MCP shows up in the web
UI, and a campaign built in the UI can be reported on from the CLI.

These surfaces exist **only in local mode** (your machine). On the hosted site the engine runs in
your browser and there is no server: the stateful routes (`/api/v1/*`, `/api/mcp`, `/api/compat/*`)
answer `404 local_only` there. The one exception is the stateless DataForSEO proxy
(`/api/market/dataforseo`), which the bring-your-own-brand flow uses on both.

Everything the simulator can do is an engine **command** (changes something, for example
`account.create`, `meta.campaign.create`, `google.keyword.add`) or a **query** (reads something,
for example `workspace.summary`, `meta.insights`). The API, CLI and MCP tools are generated from
the engine catalog, so new platform features show up everywhere automatically.

- [Quick start](#quick-start)
- [REST API v1](#rest-api-v1)
- [OpenAPI](#openapi)
- [CLI](#cli)
- [MCP server](#mcp-server)
- [Strict input, transient errors and retries](#strict-input-transient-errors-and-retries)
- [Engine API for embedders: advanceIter and packState](#engine-api-for-embedders-advanceiter-and-packstate)
- [OAuth for tools that need it](#oauth-for-tools-that-need-it)
- [Security model](#security-model)
- [Concurrency](#concurrency)
- [Publishing `npx paperbid`](#publishing-npx-paperbid)

See [integrations.md](integrations.md) for setup recipes for Claude Code, Claude Desktop, Composio
and data platforms such as Windsor.

## Quick start

```sh
git clone <repo> paperbid && cd paperbid && npm install
node packages/cli/bin/paperbid.js serve        # web app + API on http://localhost:4100 (builds once)
# in another terminal
node packages/cli/bin/paperbid.js status
curl -s localhost:4100/api/v1/health
```

Tip: `npm link -w @paperbid/cli` puts `paperbid` on your PATH. `npm run local` (port 3000) also
starts local mode; `paperbid serve` uses port 4100 by default. `paperbid serve` runs the production
server (`next start` on a local-mode build in `apps/web/.next-local`, built on first use or with
`--prod`); `--dev` runs the Next.js dev server instead, which exposes the dev overlay, HMR
websocket and source maps on the port, so only use it while working on Paperbid itself.

## REST API v1

Base URL: `http://localhost:4100/api/v1`. JSON in, JSON out.

### Targeting a workspace

By default every endpoint works on the **current** workspace (the one the web UI shows; created
on first use). To target another one without switching, send `X-Paperbid-Workspace: <id>` or
`?workspace=<id>`.

### Endpoints

| Method and path | What it does |
|---|---|
| `GET /health` | No auth. `{ok, mode:"local", api, catalog:{commands, queries}, authRequired, endpoints}`; `currentWorkspace` and `dataDir` only for authenticated requests |
| `GET /session?token=...&next=/` | UI sign-in when a token is set: sets an HttpOnly session cookie and redirects (see [Security model](#security-model)). `DELETE /session` signs out |
| `GET /catalog?search=&kind=command\|query&system=&prefix=&schemas=false` | Engine catalog: every command and query with its JSON Schema |
| `POST /commands/{type}` | Run one command; **body = the payload**. One OpenAPI operation per command |
| `POST /commands` | Run any command: `{type, payload}`. Web UI contract: always 200, returns `CommandResult` incl. `state` (`?includeState=false` to omit) |
| `POST /commands/batch` | `{commands:[{type,payload}], atomic?, includeState?}`, run in order under one lock |
| `GET /query/{name}?params=<json>` or `?key=value` | Run a query. Plain keys are coerced using the query's schema (`limit=5` is a number) |
| `POST /query/{name}` | Run a query; body = params (or `{params}`) |
| `POST /advance` | `{hours: 6}` or `{duration: "1d"}` (`6h`, `1d`, `1w`, `2d12h`; whole hours only, so `{"hours": 2.7}` is `400 invalid_duration`; max 120 days). Returns `{state, hours, from, to, notifications}` (`includeState:false` to omit state) |
| `GET /activity?limit=&platform=meta\|google&actor=&failedOnly=true` | Change history, newest first, including rejected attempts |
| `GET /notifications?unread=true&limit=&platform=` | Platform notifications, newest first |
| `GET /state` | Full `SimState` of the current workspace |
| `GET /workspaces` | List: `{id, name, now, startedAt, seed, accounts, current}[]` |
| `POST /workspaces` | Create and activate: `{name?, seed?, start?, id?, activate?}` -> `{state}`. Validated: `name` 1-100 chars, `seed` an integer 1-2147483647, `start` ISO 8601, `id` `^[A-Za-z0-9_-]{1,80}$` (400 names the field) |
| `PUT /workspaces[?overwrite=true]` | Import and activate: an export envelope or `{state}` -> `{state, renamedFrom?}`. If the id is taken the import gets a fresh id (and an "(imported)" name) unless `overwrite` is set, so a classmate's export never replaces your workspace. Body limit 64 MB |
| `GET /workspaces/{id}` | Export envelope `{paperbid:"workspace", exportedAt, state}` |
| `DELETE /workspaces/{id}` | Delete (the current workspace falls back to another one) |
| `POST /workspaces/{id}/activate` | Make current -> `{state}` |
| `GET /openapi.json` | No auth. OpenAPI 3.1 spec |

The MCP endpoint lives at `/api/mcp` (see [MCP server](#mcp-server)).

### Examples

```sh
API=http://localhost:4100/api/v1

# What can I do?
curl -s "$API/catalog?search=account&schemas=false"

# Add a fictional brand (brand ids are template ids such as northloop; see `catalog?search=brand`),
# then create an ad account for it
curl -s -X POST "$API/commands/brand.addFictional" -H 'content-type: application/json' -d '{"templateId":"northloop"}'
curl -s -X POST "$API/commands/account.create" -H 'content-type: application/json' \
  -d '{"platform":"meta","name":"Spring sale","brandId":"northloop","startingFunds":5000}'

# Build several things at once, all-or-nothing
curl -s -X POST "$API/commands/batch" -H 'content-type: application/json' -d '{
  "atomic": true,
  "commands": [
    {"type":"workspace.rename","payload":{"name":"Black Friday test"}},
    {"type":"settings.update","payload":{"chaosLevel":2}}
  ]}'

# Let a day of delivery happen, then read reporting
curl -s -X POST "$API/advance" -H 'content-type: application/json' -d '{"duration":"1d","includeState":false}'
curl -s "$API/query/workspace.activity?limit=5"
```

### Responses and errors

Success responses carry `ok: true` where it makes sense:

```json
{ "ok": true, "data": { "id": "act_1000123456789001" }, "now": "2026-11-30T09:00:00.000Z", "workspaceId": "ws_5", "seq": 12 }
```

Every error uses one envelope, and `error` is a `SimError`, shaped like the real platform's
error so learners see familiar messages:

```json
{
  "ok": false,
  "error": {
    "code": "invalid_parameter",
    "title": "Invalid parameter",
    "message": "Invalid parameter: name: Too small: expected string to have >=1 characters",
    "field": "name",
    "platformCode": 100,
    "transient": false,
    "status": 400
  }
}
```

| Status | When |
|---|---|
| 400 | `invalid_parameter`, `invalid_json`, `invalid_duration`, `invalid_state` |
| 401 | `unauthorized`: token missing or wrong (only when `PAPERBID_API_TOKEN` is set) |
| 403 | `forbidden_origin` / `forbidden_host` / `unsafe_bind` (see [Security model](#security-model)) |
| 404 | `local_only`, `not_found`, `unknown_command`, `unknown_query` (with "Did you mean" hints) |
| 409 | `conflict` (workspace id already exists) |
| 413 | `payload_too_large`: body over the limit (8 MB for commands, queries and MCP; 64 MB for `PUT /workspaces`), counted while streaming |
| 422 | The simulated platform rejected the request (budget too low, policy, wrong status...) |
| 423 | `store_locked`: another process held the data lock for over 10 s; retry |
| 503 | `transient`: a simulated platform hiccup (chaos). Retry the same request; `Retry-After` mirrors `error.retryAfterSeconds` |

Rejected commands are business results, not crashes: they are also written to the activity log
(like the real platforms' change history). Two endpoints keep HTTP 200 for rejections because they
return per-command results: `POST /commands` (web UI contract) and `POST /commands/batch`.

## Strict input, transient errors and retries

**Unknown fields are rejected.** Commands sent through REST, the CLI and MCP (actors `api`, `cli`,
`mcp`) are checked field by field against the command's input schema, like the real Graph API and
Google Ads API, which reject misspelled parameters instead of silently ignoring them. A typo such
as `dailyBudget` for `budget` comes back as `400 invalid_parameter` with the path in `field` and a
platform-shaped message:

| Command family | Message |
|---|---|
| `meta.*` | `(#100) Param adSet.dailyBudget is not a valid parameter. Check the field name and try again.` (`platformCode: 100`) |
| `google.*` | `Invalid JSON payload received. Unknown name "dailyBudget" at 'budget': Cannot find field.` (`platformCode: "INVALID_ARGUMENT"`) |
| others | `Invalid parameter: <field>: unknown field` |

Queries are lenient (unknown params are ignored). Names that contain control characters (C0/C1)
are rejected too. The compat endpoints apply the same rule with each API's own wording (for
example Graph's `(#100) Param X is not supported for updates`).

**Transient errors.** With chaos on, any command can fail the way real APIs sometimes do
(`(#2) Service temporarily unavailable`, Google `INTERNAL_ERROR`, rate limits). Those errors carry
`transient: true` and `retryAfterSeconds`:

```json
{ "ok": false, "error": { "code": "transient", "message": "(#2) Service temporarily unavailable", "transient": true, "retryAfterSeconds": 30, "status": 503 } }
```

Rule of thumb for scripts and agents: `transient: true` means **retry the same request unchanged**
after `retryAfterSeconds` (REST also sends `Retry-After`). Anything else means the payload or the
account must change first; retrying it unchanged fails the same way. The simulated clock does not
move while you wait, so a retry a few seconds later is fine. The MCP tools add a `retry` hint to
transient results, and `POST /commands/batch` reports `transient` per command.

## Engine API for embedders: advanceIter and packState

If you build your own client on `@paperbid/engine` (a notebook, a bot, a test harness), two helpers
matter for long runs:

- `advanceIter(state, hours, {chunkHours = 24})` is a generator with exactly the same result and
  determinism as `advance(state, hours)`, but it yields `{state, hoursDone, hoursTotal, done}`
  after every chunk so a UI can show progress or yield to the event loop (or run in a Web Worker).
  The yielded `state` is the same working object each time: read it, don't mutate it, and
  `structuredClone` it if you need a snapshot. The input state is never mutated.

  ```ts
  import { advanceIter } from "@paperbid/engine";
  let it = advanceIter(state, 24 * 30), r;
  while (!(r = it.next()).done) progress(r.value.hoursDone / r.value.hoursTotal);
  state = r.value;
  ```
- `packState(state)` / `unpackState(json)` store a workspace compactly: `stats` rows are
  dictionary-encoded into number arrays (about 3x smaller JSON for a busy 90-day account), and
  `unpackState` restores an identical `SimState` (it also accepts an unpacked state, so old files
  keep loading). Save with `JSON.stringify(packState(state))`, load with
  `unpackState(JSON.parse(text))`. Workspace files in `~/.paperbid` are written packed; every API
  response (`GET /state`, exports, `CommandResult.state`) returns the plain, unpacked `SimState`,
  and imports accept either form.
- Loading also migrates old saves (`migrateState`, run by `unpackState` and every import):
  `SimState.schemaVersion` is now `2` (`SCHEMA_VERSION`). A schema 1 account saved before
  per-account time zones (no `clockZone`) always ran on UTC days, so it loads with `timezone` and
  `clockZone` set to `Etc/UTC` (shown as "(GMT+00:00) UTC", `timeZoneLabel()`), and its Google
  customer's `timeZone` follows. As on Meta and Google, an account's zone is never changed after the
  fact, so its history is not re-cut into another zone; accounts created with a zone are untouched.
  Migration happens on load only, never inside `apply()` / `advance()`, so replays stay deterministic.

Never mutate a state returned by `apply()`: failed commands share every slice except `log` with
their input state.

## OAuth for tools that need it

Some tools only connect through OAuth 2.0 (Windsor-style connectors, Composio custom apps, MCP
clients with OAuth, Graph or Google Ads SDK samples). Paperbid runs a small local authorization
server for them. It is OAuth-shaped, not a real identity provider: there is one local user (you),
`client_id` is any name the tool picks, and tokens are stateless, HMAC-signed strings.

| Endpoint | What it does |
|---|---|
| `GET /api/oauth/authorize` | Consent page. Params: `response_type=code`, `client_id`, `redirect_uri` (http/https), `state`, `scope`, optional PKCE `code_challenge` + `code_challenge_method=S256\|plain` |
| `POST /api/oauth/authorize` | The consent form posts here; redirects (303) to `redirect_uri?code=...&state=...` or `?error=access_denied` |
| `POST /api/oauth/token` | Form or JSON. `grant_type=authorization_code` (`code`, `redirect_uri`, `code_verifier` or `client_secret`), `refresh_token`, `client_credentials` (`client_secret` = `PAPERBID_API_TOKEN`), `fb_exchange_token`. Client credentials may also come as HTTP Basic auth |
| `POST /api/oauth/introspect` | RFC 7662: `{active, client_id, scope, exp, iat, token_type}` |
| `GET /api/oauth/metadata` | RFC 8414 authorization server metadata (endpoints, grants, PKCE methods, scopes) |
| `GET /api/compat/meta/v27.0/dialog/oauth` | Graph alias: redirects to the consent page |
| `GET /api/compat/meta/v27.0/oauth/access_token` | Graph alias: code exchange (`client_id`, `redirect_uri`, `client_secret`, `code`) -> `{access_token, token_type: "bearer", expires_in}`; `grant_type=fb_exchange_token` returns a 60-day token |
| `GET /api/compat/meta/v27.0/debug_token?input_token=` | Graph alias: `{data:{is_valid, scopes, expires_at, ...}}` |

Tokens: authorization codes last 10 minutes, access tokens 1 hour (`psat_...`), refresh tokens a
year (`psrt_...`), Graph long-lived tokens 60 days. An access token works everywhere the API token
does: REST, `/api/mcp` and `/api/compat/*` (as `Authorization: Bearer`, `X-API-Key` or Graph's
`access_token`). With `PAPERBID_API_TOKEN` set, the signing key is derived from it, so tokens
survive restarts and **rotating the API token revokes every OAuth token**; approving the consent
page then needs the browser's sign-in session or the token typed into the form, and a code
exchange without PKCE needs `client_secret` = the API token. Without a token (localhost default)
any token is accepted anyway and the signing key is random per server process.

Scopes are recorded but not enforced (there is one user and paper money). A cloud service can only
reach your machine through a tunnel: set `PAPERBID_API_TOKEN`, add the tunnel host to
`PAPERBID_ALLOWED_HOSTS`, and register `https://<tunnel>/api/oauth/authorize` and `/token` as the
tool's OAuth URLs. Recipes: [integrations.md](integrations.md#oauth).

## OpenAPI

`GET /api/v1/openapi.json` (or `paperbid openapi > openapi.json`) returns an OpenAPI **3.1**
document generated from the catalog at request time:

- every command is `POST /api/v1/commands/{type}` with `operationId` like `meta_campaign_create`
  and the command's JSON Schema as the request body. Schemas are **input** schemas: a field with a
  `default` is optional (never listed in `required`), the same view `GET /catalog`, MCP
  `catalog {name}` and `--tools all` use;
- every query is `POST /api/v1/query/{name}` with `operationId` like `query_meta_insights`;
- plus the workspace, clock, batch, activity and notification endpoints;
- `tags` group operations by system (`meta`, `google`, `workspace`, `market`, ...);
- `components.securitySchemes.bearerAuth` describes the optional token; `servers[0].url` is the
  URL you fetched the spec from.

Schemas use the JSON Schema 2020-12 dialect (`jsonSchemaDialect`), which OpenAPI 3.1 supports
natively. Any OpenAPI 3.1 client can import it: Postman, Insomnia, Bruno, openapi-generator,
openapi-typescript, or an LLM tool framework. (OpenAPI 3.0-only tools may complain about
`type: ["string","number"]` or `const`; convert with a 3.1 to 3.0 downgrader if you must.)

## CLI

```
paperbid [--json] [-w <workspace>] [--data-dir <dir>] [--no-color] <command>
```

| Command | Description |
|---|---|
| `serve [-p 4100] [-H 127.0.0.1] [--dev] [--prod] [--dry-run]` | Start the web app in local mode (UI, REST, OpenAPI, `/api/mcp`). Production server by default (builds once); `--prod` forces a rebuild; `--dev` runs `next dev`. Binding anything but loopback needs `PAPERBID_API_TOKEN` |
| `status [--port 4100]` | Workspace, sim clock, accounts, balances, unread notifications, whether the web app is running |
| `accounts [--platform meta\|google]` | Ad accounts with balance, spend and spending limit |
| `run <type> [key=value...] [--payload JSON\|-] [-f file.json]` | Run a command |
| `query <name> [key=value...] [--params JSON]` | Run a query (tables for row data, `--json` for everything) |
| `advance [6h\|1d\|1w\|2d12h]` | Fast-forward (default 1 day); shows spend per account and new notifications |
| `scenario` / `scenarios` `ls [--platform] [--difficulty] [-q text] \| show <id> \| start <id> [--seed n] [--force] \| status \| hint \| submit \| abandon \| grade` | Guided scenarios (shortcuts for the `scenario.*` commands and queries; start one in an empty workspace) |
| `catalog [name] [-s words] [-k command\|query] [--system meta]` | Search, or describe one entry with its fields, types, defaults and limits |
| `workspaces` / `ws` `ls \| new [name] [--seed n] [--start iso] [--id] [--no-activate] \| use <id> \| rm <id> --yes` | Manage workspaces |
| `export [file]` / `import <file\|-> [--new-id id] [--overwrite] [--no-activate]` | Portable JSON envelope `{paperbid:"workspace", exportedAt, state}`. Import also accepts a bare `SimState`; a taken id gets a fresh one unless `--overwrite` |
| `notifications [-u] [--platform] [-n 30] [--mark-read]` | Inbox |
| `activity [-n 25] [--platform] [--failed]` | Change history (who: user, api, cli, mcp, system) |
| `openapi [--server-url] [-o file]` | Print the OpenAPI spec |
| `mcp [--http] [--port 4101] [--host] [--tools core\|all]` | Run the MCP server (`--host` beyond loopback needs `PAPERBID_API_TOKEN`) |

### Payloads from the command line

`key=value` pairs are typed by the command's schema, so you rarely need JSON:

```sh
paperbid run brand.addFictional templateId=northloop                      # brand ids are template ids
paperbid run account.create platform=meta name="My shop" brandId=northloop
paperbid run account.addFunds accountId=act_1000123456789001 amount=250   # amount is a number
paperbid run account.update accountId=act_1000123456789001 spendCap=null   # null where allowed
paperbid run some.command targeting.ageMin=18 countries=US,CA              # nested keys, lists
paperbid run some.command 'zip=00501'                                      # stays a string if the schema says string
paperbid run some.command 'options:={"a":1}'                               # key:=raw JSON (httpie style)
paperbid run some.command tags[]=a tags[]=b                                # append to a list
echo '{"name":"From stdin"}' | paperbid run workspace.rename --payload -
```

Merge order: `--file`, then `--payload`, then pairs (later wins).

Output: human tables and colors on a terminal (honors `NO_COLOR`, `FORCE_COLOR`), `--json` for
scripts. Workspace text (names, notification bodies, error messages) is printed with control
characters stripped, so a shared or imported workspace can't send terminal escape sequences;
`--json` escapes C1 and bidi control characters (`\u009b`, `\u202e`, ...) and stays valid JSON.
Exit codes: `0` ok, `1` error or rejection, `75` transient (retry) or data locked.

### Running it

- From the monorepo: `node packages/cli/bin/paperbid.js` (Node 22.18+ runs the TypeScript
  sources directly via type stripping; Node 26 recommended). `npm link -w @paperbid/cli` adds
  `paperbid` to your PATH.
- Published: `npx paperbid ...` (see below).

## MCP server

Same tools over two transports:

| Transport | How |
|---|---|
| stdio | `paperbid mcp` (or `node packages/mcp/bin/paperbid-mcp.js`). Works without the web app running |
| Streamable HTTP | `http://localhost:4100/api/mcp` while `paperbid serve` runs, or standalone: `paperbid mcp --http` -> `http://127.0.0.1:4101/mcp` |

Protocol: a dependency-free implementation in `packages/mcp/src/protocol.ts` that is **dual-era**
(verified against the spec 2026-11):

- legacy clients (protocol `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`) use the
  `initialize` handshake. JSON-RPC batches are accepted only for `2025-03-26` and older (batching
  was [removed in 2025-06-18](https://modelcontextprotocol.io/specification/2025-06-18/changelog));
  a batch sent with a newer `MCP-Protocol-Version` header, a newer negotiated version (stdio), or
  modern `_meta` gets `-32600 Invalid Request`. At most 100 messages per batch;
- modern clients (`2026-07-28`) send `io.modelcontextprotocol/protocolVersion` and
  `clientCapabilities` in every request's `_meta`, can call `server/discover`, and on HTTP must
  mirror `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers (mismatch -> 400 `-32020`).
- HTTP answers with `application/json` (no SSE streams, no sessions); `GET`/`DELETE` -> 405.
  Bodies over 8 MB -> 413.

Sources: [versioning](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning),
[per-request metadata](https://modelcontextprotocol.io/specification/2026-07-28/basic/index),
[Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http),
[server/discover](https://modelcontextprotocol.io/specification/2026-07-28/server/discover).

### Tools

| Tool | Purpose |
|---|---|
| `workspace_summary` | Start here: clock, accounts, balances, unread notifications, next steps |
| `catalog` | Search commands/queries (`search`), or get one entry's input schema (`name`) |
| `run_command` | `{type, payload}`; `type` is an enum of every command |
| `run_batch` | Several commands in order, optional `atomic` |
| `run_query` | `{name, params}`; `name` is an enum of every query |
| `advance_time` | `{duration: "1d"}`; returns spend per account and new notifications |
| `notifications` | Inbox, optional `markRead` |
| `activity` | Change history, optional `failedOnly` |
| `list_workspaces`, `switch_workspace`, `create_workspace` | Workspaces |
| `export_workspace`, `import_workspace` | JSON export/import (`path` only on stdio, see below). Import gives a taken id a fresh one unless `overwrite: true` |

Curated platform tools speak the real APIs' shapes (through the same mappers as
[/api/compat](compat.md)) and are on by default:

| Tool | Purpose |
|---|---|
| `meta_get_ad_accounts` | List Meta ad accounts |
| `meta_get_account_assets` | Pages, pixels and images for an ad account |
| `meta_get_ad_entities` | Get campaigns, ad sets, ads or creatives |
| `meta_get_insights` | Meta performance insights |
| `meta_create_campaign` | Create a Meta campaign |
| `meta_create_ad_set` | Create a Meta ad set |
| `meta_create_ad` | Create a Meta ad |
| `meta_upload_image` | Upload an ad image |
| `meta_update_entity` | Update a campaign, ad set or ad |
| `meta_duplicate_entity` | Duplicate a campaign, ad set or ad |
| `google_list_accessible_customers` | List Google Ads accounts |
| `google_search` | Run a GAQL query |
| `google_get_resource_metadata` | Fields you can query for a resource |
| `google_get_performance` | Google Ads performance |
| `google_get_search_terms` | Search terms report |
| `google_keyword_ideas` | Keyword ideas (Keyword Planner) |
| `google_create_campaign` | Create a Google Ads campaign |
| `google_create_ad_group` | Create an ad group |
| `google_add_keywords` | Add keywords or negative keywords |
| `google_create_responsive_search_ad` | Create a responsive search ad |
| `google_update_status` | Enable, pause or remove |
| `google_update_budget` | Change a campaign's daily budget |
| `google_mutate` | Raw googleAds:mutate |
| `meta_get_leads` | Download leads from an instant form or ad (`field_data`) |
| `meta_get_lead_forms` | Instant forms for a Page, with question keys |
| `meta_send_conversion_events` | Conversions API events (test events, offline events) |
| `meta_create_custom_audience` | Customer list, website or lookalike audience |
| `meta_add_audience_users` | Add, remove or replace people in a customer list (hashed, counts only) |
| `meta_create_creative` | Standalone ad creative (`POST /act_{id}/adcreatives`) |
| `meta_batch` | Graph batch request (up to 50 calls, `{result=name:$.id}` references) |

**Money units.** The `meta_*` tools use Graph's units, like the Marketing API and
`/api/compat/meta`: `daily_budget`, `lifetime_budget` and `bid_amount` are minor units of the
account currency as strings or integers (`"5000"` = $50.00). Each also has a `*_dollars`
alternative (`daily_budget_dollars: 50`); pass one, not both. The `google_*` tools take
`daily_budget`, `target_cpa` and `max_cpc_limit` in dollars and convert them to the API's micros
(`amountMicros`), so those names never clash with the real `*_micros` fields.

`--tools all` (or `PAPERBID_MCP_TOOLS=all`) also exposes **one tool per command and query**
(`meta_campaign_create`, `query_meta_insights`, ...) with the catalog input schema plus an
optional `workspaceId` (like the core tools). Names are unique and at most 64 characters: when
truncation would make two names collide, the later one gets a `_2` suffix, so every catalog entry
has a tool. That is a lot of tools; use it with clients that have tool search.

Tool errors come back as `isError: true` results whose text starts with the platform-shaped
message (for example `Error: (#100) Invalid parameter ...`), so the model can fix the payload and
retry. An error with `transient: true` (chaos) means "retry the same call unchanged after
`retryAfterSeconds`"; the tool descriptions and results say so, and the server instructions tell
the model the same. Every tool call goes through engine commands, so it is logged with actor `mcp`, subject to
chaos, and deterministic.

### Adding curated tools (for platform teams)

`packages/mcp/src/tools/curated.ts` is the registry: create `tools/<platform>.ts` exporting
`ToolDef[]` built with `defineTool({name, description, schema: z.object(...), handler})`, then
spread it into `CURATED_TOOLS`. Names must be `meta_*` / `google_*` and match
`^[A-Za-z0-9_-]{1,64}$`; `mcp.test.ts` enforces it. `registerTool()` adds tools at runtime.

## Security model

Local mode binds `127.0.0.1`: `paperbid serve`, `npm start` and `npm run local` all pass it
explicitly (plain `next start` / `next dev` would listen on every interface). Because web pages
you visit can still try to reach localhost (CSRF, DNS rebinding), and because any non-browser
client can send any header, every HTTP surface (REST, `/api/mcp`, `/api/compat`, the OAuth routes,
`paperbid mcp --http`) checks:

1. **Bind address**: without `PAPERBID_API_TOKEN`, a server listening on anything but loopback
   (`0.0.0.0`, `::`, a LAN IP) answers every request with `403 unsafe_bind`. `paperbid serve
   -H 0.0.0.0` and `paperbid mcp --http --host ...` refuse to start that way. Next route handlers
   don't get the socket, so the web app stamps each request with its real socket peer and bind
   address as Node receives it (a `node:diagnostics_channel` hook installed by
   `src/instrumentation.ts`, signed with a per-process random nonce; a client-sent copy is dropped).
   That is how a hand-run `next start -H 0.0.0.0` is caught too.
2. **Host (always)**: only loopback names (`localhost`, `*.localhost`, `127.0.0.0/8`, `[::1]`) are
   served without a token. With a token, names you list in `PAPERBID_ALLOWED_HOSTS` are served too.
   This stays on when a token is set, so DNS rebinding (a site whose name resolves to 127.0.0.1)
   never works. `0.0.0.0` is **not** loopback. `PAPERBID_ALLOWED_HOSTS=*` turns the check off and is
   only honored with a token.
3. **Peer address**: without a token only loopback peers are served, whatever `Host` they claim.
   Only the socket address can admit a request. `X-Forwarded-For`, `X-Real-IP` and `Forwarded` are
   written by the client, so they are never trusted unless you set `PAPERBID_TRUST_PROXY`: without
   it they can only refuse a request (any non-loopback entry means a proxy on this machine may be
   relaying another device), never admit one, and `X-Forwarded-Proto` / `X-Forwarded-Host` are
   ignored. Set `PAPERBID_TRUST_PROXY=1` (or the number of proxies you run in front of Paperbid, up
   to 10; `true` = 1) only when a reverse proxy you control is the only way to reach the port and
   it appends the client address to `X-Forwarded-For`: the entry that many hops from the right is
   then the client, entries to its left are ignored, and the forwarded proto and host are used for
   the session cookie's `Secure` flag and the OpenAPI server URL. A non-loopback socket is refused
   without a token even then. Any other value trusts nothing (and `paperbid serve` refuses to start).
4. **Origin and Fetch Metadata**: a request with an `Origin` header must be same-origin, a
   loopback origin (any port, so local tools work), or listed in `PAPERBID_CORS_ORIGINS` (comma
   list, or `*`); otherwise `403 forbidden_origin`. A browser request marked
   `Sec-Fetch-Site: cross-site` or `same-site` without such an Origin is refused too, which blocks
   `<img>`, link and navigation CSRF (those send no Origin). Allowed origins get CORS headers;
   preflights are answered.
5. **Token (optional)**: set `PAPERBID_API_TOKEN` and every request needs
   `Authorization: Bearer <token>`, `X-API-Key: <token>` (compat also takes `access_token` /
   `?token=`), an OAuth access token from `/api/oauth/token` (see
   [OAuth](#oauth-for-tools-that-need-it)), or the web UI's session cookie. Only `/health`, `/openapi.json` and the sign-in
   route are public. `Sec-Fetch-Site` is never treated as proof that the caller is the UI.
   The browser UI signs in Jupyter-style: `paperbid serve` prints
   `http://localhost:4100/api/v1/session?token=<token>`; opening it sets an `HttpOnly`,
   `SameSite=Strict` cookie (an HMAC of the token, never the token itself; a new token logs every
   browser out) and redirects to the app.
6. **Serving other devices**: use `paperbid serve -H 0.0.0.0` with `PAPERBID_API_TOKEN` set, and add
   the names other devices use (LAN IP, tunnel host) to `PAPERBID_ALLOWED_HOSTS`. `paperbid serve` is
   the supported launcher for anything beyond loopback. A tunnel (cloudflared, ngrok) on this
   machine forwards remote clients over loopback with their address in `X-Forwarded-For`, so it is
   refused without a token by rule 3.

| Error | When |
|---|---|
| `403 unsafe_bind` | Listening beyond loopback without a token |
| `403 forbidden_host` | Host not allowed, or a non-loopback peer (socket or forwarding header) without a token |
| `403 forbidden_origin` | Cross-site Origin or Fetch Metadata |
| `401 unauthorized` | Token set, and none (or a wrong one) was sent |

Limits: bodies are capped while streaming (8 MB for commands, queries and MCP; 8 MB for compat;
64 MB for imports) -> `413`; query-string and `key=value` paths that contain `__proto__`,
`prototype` or `constructor` are rejected (`400`); activity-log payloads are shortened before
saving (data URLs and base64 become `<data:image/png;base64, 1.2 MB>`, strings over 1,024
characters are cut), so uploads and failed retries can't bloat the workspace file. `/health`
shows `dataDir` and `currentWorkspace` only to authenticated callers.

File paths in MCP `export_workspace` / `import_workspace` are only honored on the stdio server
(a process you started), never over HTTP, and even there only for `.json` files inside the folder
the server was started in, the Paperbid data folder, or folders listed in `PAPERBID_MCP_FILE_ROOTS`
(OS path-delimiter separated; symlinks are resolved first). The launch folder doesn't count when it
is `/`, your home folder or a folder above it (MCP clients often start servers there), so set
`PAPERBID_MCP_FILE_ROOTS` to export elsewhere. Export never replaces a file unless it is already a
Paperbid export, and import errors never echo file content. Text the model reads comes from workspace data (ad copy, imported workspaces), so treat
it as untrusted, as you would any web page.

## Concurrency

The web app, CLI and MCP server may run at the same time. `@paperbid/store` serializes every
read-modify-write with a lock file (`<dataDir>/.lock`, created with `O_EXCL`; waiters retry every
~15 ms for up to 10 s). A lock is broken only when it provably has no live owner: on the same host
when the owner pid is dead (a live owner is never broken, however long a big `advance` takes);
from another host (shared data dir) when its file has not been touched for 5 minutes (holders
refresh it between each simulated day of an `advance`); an unreadable, half-written lock file
after 30 s.
Writes are atomic (temp file + rename), so readers never see half-written JSON. A lock that cannot
be acquired returns `423 store_locked` (CLI exit code 75): just retry. Known limitation: waiting
for the lock uses a synchronous sleep, so inside the Next server a waiting request blocks that
server's event loop for up to 10 s (other requests queue behind it). It only happens while
another process (CLI, stdio MCP) holds the lock.

## Publishing `npx paperbid`

Node can run TypeScript directly, but **not for files inside `node_modules`**
(`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), which is where an installed package lives. So
the npm package is compiled:

```sh
npm run build:npm        # local-mode web build + engine/store/mcp/cli -> packages/cli/publish
npm run test:package     # pack it, install into an empty folder, use the CLI, stdio MCP and serve
cd packages/cli/publish && npm publish
```

Normally you don't publish by hand: pushing a `vX.Y.Z` tag runs `.github/workflows/release.yml`,
which builds with that version, runs the unit tests and the clean-install smoke test, and stages the
release on npm with provenance (trusted publishing over OIDC, or an `NPM_TOKEN` secret). A staged version
is not public until a maintainer approves it on npmjs.com (or runs `npm stage approve <id>`). CI runs the same
build and smoke test on Linux and macOS for every push, so a broken package shows up before a release.

The build uses the TypeScript compiler API (already a dev dependency; no esbuild needed):
`transpileModule` with `rewriteRelativeImportExtensions` turns `./x.ts` imports into `./x.js`, and
workspace imports (`@paperbid/engine`, `@paperbid/mcp/main`) are rewritten to relative paths inside
`dist/`, so the CLI and MCP server depend only on `zod` and `commander`. The same
`bin/paperbid.js` launcher prefers `dist/` when present and falls back to the TypeScript sources
in the monorepo. `scripts/build.test.ts` builds into a temp dir and runs the result.

`paperbid serve` needs the web app, so `--with-web` bundles a Next.js standalone server
(`npm run build:web:npm` builds it into `apps/web/.next-npm` with `PAPERBID_STANDALONE=1`, which
turns on `output: "standalone"`, and `NEXT_PUBLIC_PAPERBID_MODE=local`, which Next inlines at build
time). The bundle carries only the traced runtime files (about 10 MB packed, 48 MB installed), not
the full `next` package. Two things are adjusted on the way in:

- **No image optimizer.** `sharp` ships per-platform native binaries, so a copy built on one OS
  would break on another. The app doesn't use `next/image`, and this build sets images to unoptimized.
- **No build-machine paths.** Next writes the absolute repo path into `server.js` and
  `required-server-files.json`; `scrubBuildPaths` replaces it with `/paperbid`, and the smoke test
  fails if the builder's home directory appears anywhere in the package.
