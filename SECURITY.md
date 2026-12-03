# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** ([how private reporting works](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)). Include:

- what you found and where (file, route, command),
- steps to reproduce or a proof of concept,
- the impact you think it has,
- the version or commit you tested.

Paperbid is maintained by one person, so this is best effort: we aim to acknowledge a report within **a week** and to send a first assessment within **two weeks**. We'll keep you updated while we fix it, credit you in the advisory if you want, and coordinate the disclosure date with you. Paperbid is a volunteer project with no bug bounty.

## Supported versions

Security fixes go to the `main` branch, the hosted site ([paperbid.dev](https://paperbid.dev)) and the latest published `paperbid` npm release. Older releases are not patched; please upgrade.

## What Paperbid handles, and what's in scope

Paperbid is a simulator. It never connects to real Meta or Google ad accounts and never moves real money, so the sensitive things are few but real:

| Area | Expected behavior (a deviation is a vulnerability) |
|---|---|
| **DataForSEO credentials** (bring-your-own business) | Stored only in the user's browser (`localStorage["paperbid:keys"]`). Never written into `SimState`, workspace exports, logs or analytics. The browser calls DataForSEO directly. |
| **DataForSEO proxy** (`/api/market/dataforseo`) | Stateless fallback. Forwards only allow-listed endpoints, only same-origin requests, at most 5 tasks and 64 KB per call, with a 45-second timeout. Never stores, caches or logs credentials or payloads. It must not be usable as an open proxy. |
| **Local REST API and MCP over HTTP** (`/api/v1`, `/api/mcp`, `paperbid mcp --http`) | Binds `127.0.0.1` by default. Serves only loopback `Host` names unless a token is set (DNS rebinding protection). Rejects cross-origin browser requests unless the origin is loopback or listed in `PAPERBID_CORS_ORIGINS`. With `PAPERBID_API_TOKEN` set, every request except `/health` and `/openapi.json` needs the token. On the hosted site these routes answer `404 local_only`. |
| **MCP file access** | `export_workspace` / `import_workspace` accept file paths only on the stdio server (a process the user started), never over HTTP. |
| **Local data directory** (`~/.paperbid` or `$PAPERBID_DATA_DIR`) | Lock file plus atomic writes. Paths derived from workspace ids must not escape the data directory. |
| **Workspace import** | Importing a JSON workspace (web, CLI, API, MCP) must not execute code, inject HTML or script into the UI, or write outside the data directory. |
| **Hosted site** | No backend database, no accounts. State lives in the visitor's IndexedDB. |

Things that are **not** vulnerabilities:

- Simulated errors, outages and glitches (the chaos system does this on purpose; set chaos to 0 to turn it off).
- Choosing to loosen the defaults yourself, for example `PAPERBID_CORS_ORIGINS=*` or extra `PAPERBID_ALLOWED_HOSTS` on a LAN. That is an explicit opt-out of the protections above. (Binding beyond localhost without a token, however, should be refused; if it isn't, that's in scope.)
- Anything that requires an attacker who already controls your machine or your browser profile.
- Simulated results that differ from real platforms (please file a realism issue instead).

## Handling secrets as a contributor

- Never commit API keys, `.env` files or real ad account data. `.env*` is git-ignored (except `.env.example`).
- Tests and fixtures use fictional brands, `555` phone numbers and made-up ids only.
- If you need DataForSEO for development, use your own key in the browser's Settings page; nothing in the repo should read it.
- If you accidentally push a secret, rotate it first, then tell the maintainers through a private report.
