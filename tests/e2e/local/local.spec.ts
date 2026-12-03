// LOCAL mode: REST /api/v1, openapi.json, compat endpoints, the CLI and the MCP server (stdio and
// Streamable HTTP via the official SDK client), all sharing one data dir with the local-mode server.
// The hosted-mode server must answer every stateful API route with the friendly 404.
import { test, expect, type APIRequestContext } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { rmSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { HOSTED_URL, LOCAL_URL } from "../ports.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..", "..");
const DATA_DIR = join(here, "..", ".data");
const LOCAL = LOCAL_URL;
const HOSTED = HOSTED_URL;
const run = promisify(execFile);
const env = { ...process.env, PAPERBID_DATA_DIR: DATA_DIR, NO_COLOR: "1" };

async function cli<T = unknown>(...args: string[]): Promise<T> {
  const { stdout } = await run(process.execPath, [join(ROOT, "packages/cli/bin/paperbid.js"), "--json", ...args], { env, cwd: ROOT });
  return JSON.parse(stdout) as T;
}

test.describe.configure({ mode: "serial" });

let metaAccount = "";
let googleAccount = "";
let workspaceId = "";

async function cmd<T = unknown>(request: APIRequestContext, type: string, payload: unknown) {
  const res = await request.post(`${LOCAL}/api/v1/commands/${type}`, { data: payload });
  const body = (await res.json()) as { ok: boolean; data?: T; error?: { message: string } };
  expect(res.status(), JSON.stringify(body.error)).toBe(200);
  expect(body.ok, JSON.stringify(body.error)).toBe(true);
  return body.data as T;
}

test.beforeAll(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
});

test("hosted site: stateful API routes return the friendly local_only 404", async ({ request }) => {
  for (const path of ["/api/v1/health", "/api/v1/state", "/api/v1/openapi.json", "/api/mcp", "/api/compat/meta/v27.0/me/adaccounts", "/api/compat/export?platform=meta"]) {
    const res = await request.get(`${HOSTED}${path}`);
    expect(res.status(), path).toBe(404);
    const body = await res.json();
    const code = body.error?.data?.code ?? body.error?.code;
    expect(code, path).toBe("local_only");
  }
});

test("REST /api/v1: workspace, commands, queries, advance, activity, errors", async ({ request }) => {
  const health = await (await request.get(`${LOCAL}/api/v1/health`)).json();
  expect(health.ok).toBe(true);
  expect(health.mode).toBe("local");
  expect(health.catalog.commands).toBeGreaterThan(200);

  const created = await request.post(`${LOCAL}/api/v1/workspaces`, { data: { name: "E2E local", seed: 42 } });
  expect(created.status()).toBe(200);
  workspaceId = (await created.json()).state.id;

  const brand = await cmd<{ id: string }>(request, "brand.addFictional", { templateId: "northloop" });
  metaAccount = (await cmd<{ id: string }>(request, "account.create", { platform: "meta", name: "Northloop Meta", brandId: brand.id, startingFunds: 5000 })).id;
  googleAccount = (await cmd<{ id: string }>(request, "account.create", { platform: "google", name: "Northloop Google", brandId: brand.id, startingFunds: 5000 })).id;
  expect(metaAccount).toMatch(/^act_\d+$/);
  expect(googleAccount).toMatch(/^\d{3}-\d{3}-\d{4}$/);

  // Envelope contract: platform-shaped rejection with field.
  const bad = await request.post(`${LOCAL}/api/v1/commands/account.addFunds`, { data: { accountId: metaAccount, amount: -5 } });
  expect(bad.status()).toBeGreaterThanOrEqual(400);
  const badBody = await bad.json();
  expect(badBody.ok).toBe(false);
  expect(badBody.error.field).toBe("amount");
  const unknown = await request.post(`${LOCAL}/api/v1/commands`, { data: { type: "nope.nothing", payload: {} } });
  expect((await unknown.json()).error.code).toBe("unknown_command");

  // Atomic batch rolls back everything on failure.
  const batch = await request.post(`${LOCAL}/api/v1/commands/batch`, {
    data: { atomic: true, includeState: false, commands: [{ type: "account.addFunds", payload: { accountId: metaAccount, amount: 100 } }, { type: "account.addFunds", payload: { accountId: "act_missing", amount: 1 } }] },
  });
  const batchBody = await batch.json();
  expect(batchBody.ok).toBe(false);
  const accts = await (await request.get(`${LOCAL}/api/v1/query/workspace.summary`)).json();
  const meta = (accts.data?.accounts ?? accts.accounts ?? []).find((a: { id: string }) => a.id === metaAccount);
  expect(meta.balance).toBe(5000);

  // Query via GET with coerced params, advance by duration, activity log.
  const q = await request.get(`${LOCAL}/api/v1/query/workspace.activity?limit=3`);
  expect(q.status()).toBe(200);
  const adv = await (await request.post(`${LOCAL}/api/v1/advance`, { data: { duration: "1d", includeState: false } })).json();
  expect(adv.hours).toBe(24);
  const activity = await (await request.get(`${LOCAL}/api/v1/activity?limit=50&failedOnly=true`)).json();
  expect(JSON.stringify(activity)).toContain("account.addFunds");

  // Cross-origin requests from unknown sites are refused (DNS-rebinding / CSRF protection).
  const evil = await request.post(`${LOCAL}/api/v1/advance`, { data: { hours: 1 }, headers: { origin: "https://evil.example" } });
  expect(evil.status()).toBe(403);
});

test("openapi.json describes every catalog entry", async ({ request }) => {
  const doc = await (await request.get(`${LOCAL}/api/v1/openapi.json`)).json();
  expect(doc.openapi).toMatch(/^3\.1/);
  const catalog = await (await request.get(`${LOCAL}/api/v1/catalog?schemas=false`)).json();
  const entries: { name: string; kind: string }[] = catalog.entries ?? catalog.catalog ?? catalog;
  const paths = Object.keys(doc.paths);
  for (const e of entries) expect(paths, e.name).toContain(e.kind === "command" ? `/api/v1/commands/${e.name}` : `/api/v1/query/${e.name}`);
  expect(doc.paths["/api/v1/commands/meta.campaign.create"].post.summary.length).toBeGreaterThan(10);
});

test("CLI: status, run, query and advance share the workspace with the REST API", async ({ request }) => {
  const status = await cli<{ id: string; accounts: { id: string }[] }>("status");
  expect(status.id).toBe(workspaceId);
  expect(status.accounts.map((a) => a.id).sort()).toEqual([metaAccount, googleAccount].sort());

  const funded = await cli<{ ok?: boolean; data?: { balance: number }; balance?: number }>("run", "account.addFunds", `accountId=${metaAccount}`, "amount=250");
  expect(funded.data?.balance ?? funded.balance).toBe(5250);

  const summary = await cli<{ accounts?: { id: string; balance: number }[]; data?: { accounts: { id: string; balance: number }[] } }>("query", "workspace.summary");
  const accounts = summary.accounts ?? summary.data?.accounts ?? [];
  expect(accounts.find((a) => a.id === metaAccount)?.balance).toBe(5250);

  const before = (await (await request.get(`${LOCAL}/api/v1/state`)).json()).now as string;
  await cli("advance", "6h");
  const after = (await (await request.get(`${LOCAL}/api/v1/state`)).json()).now as string;
  expect(Date.parse(after) - Date.parse(before)).toBe(6 * 3600_000);
});

test("MCP stdio server: list tools and call one with the official SDK client", async () => {
  const client = new Client({ name: "paperbid-e2e", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, "packages/mcp/bin/paperbid-mcp.js")], env: env as Record<string, string>, cwd: ROOT, stderr: "pipe" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const n of ["workspace_summary", "run_command", "run_query", "advance_time", "catalog"]) expect(names).toContain(n);
    expect(names.some((n) => n.startsWith("meta_"))).toBe(true);
    expect(names.some((n) => n.startsWith("google_"))).toBe(true);

    const res = await client.callTool({ name: "workspace_summary", arguments: {} });
    expect(res.isError).toBeFalsy();
    const text = (res.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
    expect(text).toContain(metaAccount);

    const rejected = await client.callTool({ name: "run_command", arguments: { type: "account.addFunds", payload: { accountId: metaAccount, amount: -1 } } });
    expect(rejected.isError).toBe(true);
  } finally {
    await client.close();
  }
});

test("MCP Streamable HTTP endpoint (/api/mcp) with the official SDK client", async () => {
  const client = new Client({ name: "paperbid-e2e-http", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${LOCAL}/api/mcp`)));
  try {
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThan(10);
    const res = await client.callTool({ name: "run_query", arguments: { name: "workspace.summary" } });
    expect(res.isError).toBeFalsy();
    expect(JSON.stringify(res.content)).toContain(googleAccount);
  } finally {
    await client.close();
  }
});

test("compat endpoints: Graph-style ad accounts and Google Ads listAccessibleCustomers", async ({ request }) => {
  const me = await request.get(`${LOCAL}/api/compat/meta/v27.0/me/adaccounts?fields=id,name,account_status`);
  expect(me.status()).toBe(200);
  expect(JSON.stringify(await me.json())).toContain(metaAccount);
  const customers = await request.get(`${LOCAL}/api/compat/google/v26/customers:listAccessibleCustomers`);
  expect(customers.status()).toBe(200);
  expect(JSON.stringify(await customers.json())).toContain(googleAccount.replace(/-/g, ""));
  const csv = await request.get(`${LOCAL}/api/compat/export?platform=meta&level=account&format=csv`);
  expect(csv.status()).toBe(200);
  expect((await csv.text()).split("\n")[0]).toMatch(/date/i);
});

test("OAuth discovery, Graph batch, Conversions API and GAQL geographic_view over HTTP", async ({ request }) => {
  // RFC 8414 / RFC 9728 discovery at the standard paths.
  const as = await request.get(`${LOCAL}/.well-known/oauth-authorization-server`);
  expect(as.status()).toBe(200);
  const meta = (await as.json()) as { token_endpoint: string; authorization_endpoint: string };
  expect(meta.token_endpoint).toContain("/api/oauth/token");
  const pr = await request.get(`${LOCAL}/.well-known/oauth-protected-resource`);
  expect(pr.status()).toBe(200);
  expect(((await pr.json()) as { resource: string }).resource).toMatch(/\/api\/mcp$/);
  expect((await request.get(`${LOCAL}/`)).headers()["x-content-type-options"]).toBe("nosniff");

  // Graph batch: create a campaign and read it back through a dependent request.
  const act = `act_${metaAccount.replace(/^act_/, "")}`;
  const batch = [
    { method: "POST", relative_url: `${act}/campaigns`, body: "name=Batch campaign&objective=OUTCOME_TRAFFIC&special_ad_categories=[]&status=PAUSED", name: "camp" },
    { method: "GET", relative_url: "{result=camp:$.id}?fields=name,objective", depends_on: "camp" },
  ];
  const b = await request.post(`${LOCAL}/api/compat/meta/v27.0`, { form: { batch: JSON.stringify(batch) } });
  expect(b.status()).toBe(200);
  const parts = (await b.json()) as Array<{ code: number; body: string } | null>;
  // Like Graph, a named request that others depend on is omitted (null) on success by default.
  expect(parts[0]).toBeNull();
  expect(parts[1]!.code).toBe(200);
  expect(JSON.parse(parts[1]!.body)).toMatchObject({ name: "Batch campaign", objective: "OUTCOME_TRAFFIC" });

  // Conversions API: a dataset, then server events (validated like Meta; one bad event fails all).
  const state = (await (await request.get(`${LOCAL}/api/v1/state`)).json()) as { meta: { accounts: Record<string, { businessId: string }> } };
  const businessId = state.meta.accounts[metaAccount]!.businessId;
  const ds = await cmd<{ id: string }>(request, "meta.dataset.create", { businessId, name: "Northloop Website", websiteUrl: "https://northloopwear.com", accountIds: [metaAccount] });
  const now = Math.floor(Date.parse(((await (await request.get(`${LOCAL}/api/v1/state`)).json()) as { now: string }).now) / 1000);
  const ev = (over: Record<string, unknown> = {}) => ({ event_name: "Purchase", event_time: now - 60, action_source: "website", event_source_url: "https://northloopwear.com/checkout", user_data: { client_ip_address: "203.0.113.7", client_user_agent: "Mozilla/5.0" }, custom_data: { value: 98, currency: "USD" }, ...over });
  const ok = await request.post(`${LOCAL}/api/compat/meta/v27.0/${ds.id}/events`, { data: { data: [ev(), ev({ event_id: "o-2" })] } });
  expect(ok.status(), await ok.text()).toBe(200);
  expect(((await ok.json()) as { events_received: number }).events_received).toBe(2);
  const bad = await request.post(`${LOCAL}/api/compat/meta/v27.0/${ds.id}/events`, { data: { data: [ev(), ev({ event_time: now - 10 * 86_400 })] } });
  expect(bad.status()).toBe(400);
  expect(JSON.stringify(await bad.json())).toMatch(/2804003|too old/i);

  // GAQL: geographic_view (location split of traffic).
  const cid = googleAccount.replace(/-/g, "");
  const q = await request.post(`${LOCAL}/api/compat/google/v26/customers/${cid}/googleAds:search`, { data: { query: "SELECT geographic_view.country_criterion_id, geographic_view.location_type, metrics.impressions FROM geographic_view WHERE segments.date DURING LAST_30_DAYS" } });
  expect(q.status(), await q.text()).toBe(200);
  expect(await q.json()).toHaveProperty("fieldMask");
});

test("OAuth authorization code flow in a browser: consent page opened from another site, Allow, one-time code", async ({ page, request }) => {
  // A third-party tool (served from another origin) registers itself, then sends the user's browser to the consent page.
  const CLIENT = "http://oauth-client.test";
  const redirectUri = `${CLIENT}/callback`;
  const reg = await request.post(`${LOCAL}/api/oauth/register`, { data: { client_name: "E2E tool", redirect_uris: [redirectUri] } });
  expect(reg.status(), await reg.text()).toBe(201);
  const { client_id } = (await reg.json()) as { client_id: string };
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const authorize = `${LOCAL}/api/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id, redirect_uri: redirectUri, state: "st-123", scope: "read write", code_challenge: challenge, code_challenge_method: "S256" })}`;
  let callback = "";
  await page.route(`${CLIENT}/**`, async (route) => {
    const url = route.request().url();
    if (url.startsWith(redirectUri)) {
      callback = url;
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Callback</title><p>Connected</p>" });
    }
    if (url.endsWith("/post")) return route.fulfill({ contentType: "text/html", body: `<!doctype html><form method="post" action="${LOCAL}/api/oauth/authorize"><input type="hidden" name="client_id" value="${client_id}"><input type="hidden" name="redirect_uri" value="${redirectUri}"><input type="hidden" name="decision" value="allow"><button>Go</button></form>` });
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><title>Tool</title><a href="${authorize}">Connect Paperbid</a>` });
  });

  // Another site can't submit the consent form for the user.
  await page.goto(`${CLIENT}/post`);
  const [refused] = await Promise.all([page.waitForResponse((r) => r.url().startsWith(`${LOCAL}/api/oauth/authorize`)), page.getByRole("button", { name: "Go" }).click()]);
  expect(refused.status()).toBe(403);
  expect(callback).toBe("");

  // A top-level navigation from the tool's site loads the consent page.
  await page.goto(`${CLIENT}/start`);
  await page.getByRole("link", { name: "Connect Paperbid" }).click();
  await expect(page).toHaveTitle("Connect to Paperbid");
  // page.route doesn't see requests that follow a redirect, so catch the 303's target as it leaves the browser.
  const [cb] = await Promise.all([page.waitForRequest((r) => r.url().startsWith(`${redirectUri}?`)), page.getByRole("button", { name: "Allow" }).click()]);
  const back = new URL(cb.url());
  expect(back.searchParams.get("state")).toBe("st-123");
  const code = back.searchParams.get("code");
  expect(code).toBeTruthy();

  // Exchange the code (PKCE), use the access token, and check the code works only once (RFC 6749 4.1.2).
  const form = { grant_type: "authorization_code", code: code!, redirect_uri: redirectUri, client_id, code_verifier: verifier };
  const tok = await request.post(`${LOCAL}/api/oauth/token`, { form });
  expect(tok.status(), await tok.text()).toBe(200);
  const t = (await tok.json()) as { access_token: string; token_type: string; refresh_token?: string };
  expect(t.token_type).toBe("Bearer");
  expect(t.refresh_token).toBeTruthy();
  const intro = await request.post(`${LOCAL}/api/oauth/introspect`, { form: { token: t.access_token } });
  expect(await intro.json()).toMatchObject({ active: true, client_id });
  const api = await request.get(`${LOCAL}/api/v1/state`, { headers: { authorization: `Bearer ${t.access_token}` } });
  expect(api.status()).toBe(200);
  const again = await request.post(`${LOCAL}/api/oauth/token`, { form });
  expect(again.status()).toBe(400);
  expect(await again.json()).toMatchObject({ error: "invalid_grant" });
});
