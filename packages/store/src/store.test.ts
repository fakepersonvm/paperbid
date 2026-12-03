import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, utimesSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { catalog, createWorkspace, isPackedState, makeExport, packState, readWorkspaceExport } from "@paperbid/engine";
import {
  acquireLock,
  LockTimeoutError,
  lockPath,
  withLock,
  withLockAsync,
  createNewWorkspace,
  listWorkspaces,
  loadWorkspace,
  runCommand,
  runBatch,
  runQuery,
  advanceTime,
  importWorkspace,
  exportWorkspace,
  switchWorkspace,
  removeWorkspace,
  currentWorkspaceId,
  parseDuration,
  pairsToPayload,
  searchParamsToPayload,
  checkAccess,
  accessConfigFromEnv,
  forwardedAddresses,
  parseTrustProxy,
  trustedForwardedClient,
  trustedForwardedHost,
  trustedForwardedProto,
  buildOpenApi,
  searchCatalog,
  toErrorInfo,
  OpError,
  SESSION_COOKIE,
  sessionCookieValue,
  sessionSetCookie,
  requestAuthenticated,
  isLoopbackAddress,
  assertSafeBind,
  catalogEntries,
  describeCatalogEntry,
  sanitizeLogValue,
  readBodyLimited,
  BodyTooLargeError,
} from "./index.ts";

let dir = "";
before(() => {
  dir = mkdtempSync(join(tmpdir(), "paperbid-store-"));
  process.env.PAPERBID_DATA_DIR = dir;
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("lock is exclusive, re-entrant and released", () => {
  const p = lockPath();
  const rel = acquireLock(p);
  assert.ok(existsSync(p));
  const inner = acquireLock(p); // re-entrant in-process
  inner();
  assert.ok(existsSync(p), "outer still held");
  rel();
  assert.ok(!existsSync(p));
});

test("lock times out when held by another live process", () => {
  // Simulate a holder: our parent's pid is alive and not us.
  writeFileSync(lockPath(), JSON.stringify({ pid: process.ppid, host: hostname(), at: Date.now() }));
  assert.throws(() => acquireLock(lockPath(), { timeoutMs: 80, retryMs: 5 }), LockTimeoutError);
  rmSync(lockPath(), { force: true });
});

test("a live same-host holder is never broken by age, only timed out", () => {
  writeFileSync(lockPath(), JSON.stringify({ pid: process.ppid, host: hostname(), at: Date.now() - 3_600_000 }));
  assert.throws(() => acquireLock(lockPath(), { timeoutMs: 60, retryMs: 5, staleMs: 1 }), LockTimeoutError);
  rmSync(lockPath(), { force: true });
});

test("a lock from another host is broken only after crossHostStaleMs without a touch", () => {
  writeFileSync(lockPath(), JSON.stringify({ pid: 1, host: "some-other-host", at: Date.now() }));
  assert.throws(() => acquireLock(lockPath(), { timeoutMs: 60, retryMs: 5 }), LockTimeoutError);
  const v = withLock(() => "broken", { timeoutMs: 200, crossHostStaleMs: -1 });
  assert.equal(v, "broken");
});

test("stale lock (dead pid) is broken", () => {
  writeFileSync(lockPath(), JSON.stringify({ pid: 2 ** 22 + 12345, host: hostname(), at: Date.now() }));
  const v = withLock(() => 42, { timeoutMs: 200 });
  assert.equal(v, 42);
  assert.ok(!existsSync(lockPath()));
});

test("old lock (beyond staleMs) is broken", () => {
  writeFileSync(lockPath(), "{}");
  const v = withLock(() => "ok", { timeoutMs: 200, staleMs: -1 });
  assert.equal(v, "ok");
});

test("a breaker file left by a process that died mid-break is cleared", () => {
  writeFileSync(lockPath(), "{}");
  writeFileSync(`${lockPath()}.break`, "");
  const old = new Date(Date.now() - 60_000);
  utimesSync(`${lockPath()}.break`, old, old);
  assert.equal(withLock(() => "ok", { timeoutMs: 500, staleMs: -1 }), "ok");
  assert.ok(!existsSync(`${lockPath()}.break`));
});

test("concurrent processes never lose updates", async () => {
  const ws = createNewWorkspace({ name: "Concurrency", seed: 7 });
  const worker = join(dir, "worker.ts");
  const storeIndex = fileURLToPath(new URL("./index.ts", import.meta.url));
  writeFileSync(
    worker,
    `import { update } from ${JSON.stringify(storeIndex)};
     for (let i = 0; i < 15; i++) update((s) => ({ ...s, counters: { ...s.counters, hits: (s.counters.hits ?? 0) + 1 } }));`,
  );
  const run = () =>
    new Promise<void>((resolve, reject) => {
      const p = spawn(process.execPath, [worker], { env: { ...process.env, PAPERBID_DATA_DIR: dir }, stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(err))));
    });
  await Promise.all([run(), run(), run(), run()]);
  assert.equal(loadWorkspace(ws.id)!.counters.hits, 60);
});

test("workspace lifecycle: create, list, switch, export/import, remove", () => {
  const a = createNewWorkspace({ name: "A", seed: 11 });
  const b = createNewWorkspace({ name: "B", seed: 12 });
  assert.equal(currentWorkspaceId(), b.id);
  assert.ok(listWorkspaces().some((w) => w.id === a.id && !w.current));
  switchWorkspace(a.id);
  assert.equal(currentWorkspaceId(), a.id);
  const env = exportWorkspace();
  assert.equal(env.paperbid, "workspace");
  const copy = importWorkspace(env, { newId: "ws_copy", activate: false });
  assert.equal(copy.id, "ws_copy");
  assert.equal(currentWorkspaceId(), a.id);
  assert.throws(() => importWorkspace({ nope: 1 }), (e: unknown) => e instanceof OpError && e.code === "invalid_state");
  assert.throws(() => importWorkspace(env, { noOverwrite: true }), (e: unknown) => e instanceof OpError && e.status === 409);
  removeWorkspace("ws_copy");
  assert.throws(() => switchWorkspace("ws_copy"), (e: unknown) => toErrorInfo(e).status === 404);
  // same seed twice gets a distinct id
  const c1 = createNewWorkspace({ seed: 99 });
  const c2 = createNewWorkspace({ seed: 99 });
  assert.notEqual(c1.id, c2.id);
});

test("runCommand logs actor and returns rejections", () => {
  createNewWorkspace({ name: "Cmds", seed: 3 });
  const ok = runCommand({ type: "workspace.rename", payload: { name: "Renamed" } }, { actor: "cli" });
  assert.equal(ok.ok, true);
  assert.equal(ok.state.name, "Renamed");
  assert.equal(ok.state.log.at(-1)!.actor, "cli");
  const bad = runCommand({ type: "workspace.rename", payload: { name: "" } });
  assert.equal(bad.ok, false);
  assert.equal(bad.error!.code, "invalid_parameter");
  // system actor cannot be claimed from outside
  const sys = runCommand({ type: "workspace.rename", payload: { name: "X" }, actor: "system" });
  assert.equal(sys.state.log.at(-1)!.actor, "api");
});

test("runBatch atomic rolls back, non-atomic continues", () => {
  const ws = createNewWorkspace({ name: "Batch", seed: 4 });
  const cmds = [
    { type: "workspace.rename", payload: { name: "One" } },
    { type: "workspace.rename", payload: { name: "" } },
    { type: "workspace.rename", payload: { name: "Three" } },
  ];
  const atomic = runBatch(cmds, { atomic: true });
  assert.equal(atomic.committed, false);
  assert.equal(atomic.results[2].skipped, true);
  assert.equal(loadWorkspace(ws.id)!.name, "Batch");
  const loose = runBatch(cmds);
  assert.equal(loose.committed, true);
  assert.equal(loose.applied, 2);
  assert.equal(loose.failed, 1);
  assert.equal(loadWorkspace(ws.id)!.name, "Three");
});

test("runQuery and advanceTime", () => {
  createNewWorkspace({ name: "Clock", seed: 5 });
  const s = runQuery<{ now: string }>("workspace.summary");
  const r = advanceTime("1d");
  assert.equal(r.hours, 24);
  assert.equal(new Date(r.to).getTime() - new Date(s.now).getTime(), 24 * 3600_000);
  assert.throws(() => advanceTime("0"), (e: unknown) => e instanceof OpError && e.code === "invalid_duration");
  assert.throws(() => runQuery("nope.nope"), (e: unknown) => toErrorInfo(e).status === 404);
});

test("parseDuration", () => {
  assert.equal(parseDuration("6"), 6);
  assert.equal(parseDuration("6h"), 6);
  assert.equal(parseDuration("1d"), 24);
  assert.equal(parseDuration("1w"), 168);
  assert.equal(parseDuration("2d12h"), 60);
  assert.equal(parseDuration("1 week"), 168);
  assert.equal(parseDuration(12), 12);
  assert.throws(() => parseDuration("10m"));
  assert.throws(() => parseDuration("abc"));
  assert.throws(() => parseDuration("1.5h"));
});

test("pairsToPayload coerces by schema", () => {
  const schema = {
    type: "object",
    properties: {
      name: { type: "string" },
      budget: { type: "number" },
      on: { type: "boolean" },
      zip: { type: "string" },
      countries: { type: "array", items: { type: "string" } },
      ages: { type: "array", items: { type: "integer" } },
      cap: { anyOf: [{ type: "number" }, { type: "null" }] },
      targeting: { type: "object", properties: { ageMin: { type: "integer" } } },
    },
  };
  const p = pairsToPayload(
    ["name=Spring sale", "budget=50", "on=true", "zip=00501", "countries=US,CA", "ages=18,24", "cap=null", "targeting.ageMin=18", "extra:={\"a\":1}", "loose=7"],
    schema,
  );
  assert.deepEqual(p, {
    name: "Spring sale",
    budget: 50,
    on: true,
    zip: "00501",
    countries: ["US", "CA"],
    ages: [18, 24],
    cap: null,
    targeting: { ageMin: 18 },
    extra: { a: 1 },
    loose: 7,
  });
  assert.deepEqual(pairsToPayload(["tags[]=a", "tags[]=b"]), { tags: ["a", "b"] });
  assert.throws(() => pairsToPayload(["novalue"]));
  const sp = new URLSearchParams({ params: JSON.stringify({ limit: 5 }), platform: "meta" });
  assert.deepEqual(searchParamsToPayload(sp, schema), { limit: 5, platform: "meta" });
});

const H = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });
const noEnv = { token: null, origins: [] as string[], hosts: [] as string[] };

test("checkAccess: host, origin and token rules", () => {
  assert.equal(checkAccess(H({ host: "localhost:4100" }), noEnv).ok, true);
  assert.equal(checkAccess(H({ host: "127.0.0.1:4100" }), noEnv).ok, true);
  assert.equal(checkAccess(H({ host: "evil.example:4100" }), noEnv).ok, false, "DNS rebinding host refused");
  assert.equal(checkAccess(H({ host: "0.0.0.0:4100" }), noEnv).ok, false, "0.0.0.0 is not loopback");
  assert.equal(checkAccess(H({}), noEnv).ok, false, "missing Host refused");
  const cross = checkAccess(H({ host: "localhost:4100", origin: "https://evil.example" }), noEnv);
  assert.equal(cross.ok, false);
  assert.equal(!cross.ok && cross.status, 403);
  const local = checkAccess(H({ host: "localhost:4100", origin: "http://localhost:5173" }), noEnv);
  assert.ok(local.ok && local.corsOrigin === "http://localhost:5173");
  const cfg = { token: "s3cret", origins: "*" as const, hosts: [] };
  assert.equal(checkAccess(H({ host: "localhost:4100" }), cfg).ok, false);
  assert.equal(checkAccess(H({ host: "localhost:4100", authorization: "Bearer s3cret" }), cfg).ok, true);
  assert.equal(checkAccess(H({ host: "localhost:4100", "x-api-key": "s3cret" }), cfg).ok, true);
  assert.equal(checkAccess(H({ host: "localhost:4100", authorization: "Bearer nope" }), cfg).ok, false);
  assert.equal(checkAccess(H({ host: "localhost:4100" }), cfg, { requireAuth: false }).ok, true);
});

test("checkAccess: a forged Sec-Fetch-Site header never skips the token", () => {
  const cfg = { token: "s3cret", origins: [] as string[], hosts: [] as string[] };
  const forged = checkAccess(H({ host: "localhost:4100", "sec-fetch-site": "same-origin" }), cfg);
  assert.equal(forged.ok, false);
  assert.equal(!forged.ok && forged.status, 401);
  const forgedOrigin = checkAccess(H({ host: "localhost:4100", origin: "http://localhost:4100", "sec-fetch-site": "same-origin" }), cfg);
  assert.equal(forgedOrigin.ok, false, "same-origin Origin is no proof either");
});

test("checkAccess: DNS rebinding Host/Origin pair is refused even with a token", () => {
  const cfg = { token: "s3cret", origins: [] as string[], hosts: [] as string[] };
  const rebind = checkAccess(H({ host: "attacker.example:4377", origin: "http://attacker.example:4377", "sec-fetch-site": "same-origin" }), cfg);
  assert.equal(rebind.ok, false);
  assert.equal(!rebind.ok && rebind.error.code, "forbidden_host");
  const withToken = checkAccess(H({ host: "attacker.example:4377", authorization: "Bearer s3cret" }), cfg);
  assert.equal(withToken.ok, false, "token does not lift the Host allow-list");
  const listed = { ...cfg, hosts: ["box.lan"] };
  assert.equal(checkAccess(H({ host: "box.lan:4100", authorization: "Bearer s3cret" }), listed).ok, true, "PAPERBID_ALLOWED_HOSTS + token");
  assert.equal(checkAccess(H({ host: "box.lan:4100" }), listed).ok, false, "listed host still needs the token");
  assert.equal(checkAccess(H({ host: "any.example", authorization: "Bearer s3cret" }), { ...cfg, hosts: ["*"] }).ok, true, "* only with a token");
  assert.equal(checkAccess(H({ host: "any.example" }), { token: null, origins: [], hosts: ["*"] }).ok, false);
});

test("checkAccess: cross-site fetch metadata without an allowed Origin is refused (CSRF)", () => {
  const img = checkAccess(H({ host: "localhost:4100", "sec-fetch-site": "cross-site" }), noEnv);
  assert.equal(img.ok, false);
  assert.equal(!img.ok && img.status, 403);
  assert.equal(checkAccess(H({ host: "localhost:4100", "sec-fetch-site": "same-site" }), noEnv).ok, false);
  assert.equal(checkAccess(H({ host: "localhost:4100", "sec-fetch-site": "none" }), noEnv).ok, true, "address bar");
  assert.equal(checkAccess(H({ host: "localhost:4100", "sec-fetch-site": "same-site", origin: "http://localhost:5173" }), noEnv).ok, true, "loopback dev server");
});

test("checkAccess: UI session cookie, remote address", () => {
  const cfg = { token: "s3cret", origins: [] as string[], hosts: [] as string[] };
  const cookie = `other=1; ${SESSION_COOKIE}=${sessionCookieValue("s3cret")}`;
  assert.equal(checkAccess(H({ host: "localhost:4100", cookie }), cfg).ok, true);
  assert.equal(checkAccess(H({ host: "localhost:4100", cookie: `${SESSION_COOKIE}=${sessionCookieValue("old-token")}` }), cfg).ok, false);
  assert.notEqual(sessionCookieValue("s3cret"), "s3cret", "cookie never holds the token");
  assert.match(sessionSetCookie("s3cret"), /HttpOnly; SameSite=Strict/);
  assert.equal(requestAuthenticated(H({ host: "localhost" }), cfg, "s3cret"), true, "extra token (Graph access_token)");
  const lan = checkAccess(H({ host: "localhost:4101" }), noEnv, { remoteAddress: "192.168.1.30" });
  assert.equal(lan.ok, false, "LAN peer with Host: localhost refused without a token");
  assert.equal(checkAccess(H({ host: "localhost:4101" }), noEnv, { remoteAddress: "::ffff:127.0.0.1" }).ok, true);
  assert.equal(isLoopbackAddress("127.0.0.5"), true);
  assert.equal(isLoopbackAddress("10.0.0.2"), false);
});

test("spoofed forwarding headers never admit a request without a token", () => {
  const refused = (h: Record<string, string>, opts = {}, cfg = noEnv) => {
    const r = checkAccess(H({ host: "localhost:3000", ...h }), cfg, opts);
    return !r.ok && r.status === 403 && r.error.code === "forbidden_host";
  };
  // A LAN peer forging loopback in every header is still refused: the socket decides.
  assert.ok(refused({ "x-forwarded-for": "127.0.0.1" }, { remoteAddress: "192.168.1.30" }));
  assert.ok(refused({ "x-real-ip": "127.0.0.1", forwarded: "for=127.0.0.1" }, { remoteAddress: "192.168.1.30" }));
  // Socket unknown (no stamp): untrusted forwarding headers can only refuse.
  assert.ok(refused({ "x-forwarded-for": "192.168.1.30" }), "Next fills XFF from the socket when absent");
  assert.ok(refused({ "x-forwarded-for": "127.0.0.1, 192.168.1.30" }), "forged loopback hop, then the address a proxy appended");
  assert.ok(refused({ "x-real-ip": "10.0.0.2" }));
  assert.ok(refused({ forwarded: 'for="[2001:db8::1]:4711";proto=https' }));
  assert.ok(refused({ forwarded: "for=unknown" }), "obfuscated or unknown clients are not loopback");
  assert.ok(refused({ "x-forwarded-for": "_hidden" }));
  assert.equal(checkAccess(H({ host: "localhost:3000", "x-forwarded-for": "127.0.0.1" }), noEnv).ok, true, "a loopback hop alone is harmless");
  assert.equal(checkAccess(H({ host: "localhost:3000", "x-forwarded-for": "::1", forwarded: "for=\"[::1]\"" }), noEnv, { remoteAddress: "::1" }).ok, true);
  // With a token, the token decides (LAN clients may connect when they present it).
  const tok = { ...noEnv, token: "s3cret" };
  assert.equal(checkAccess(H({ host: "localhost:3000", "x-forwarded-for": "192.168.1.30", authorization: "Bearer s3cret" }), tok, { remoteAddress: "192.168.1.30" }).ok, true);
  // PAPERBID_TRUST_PROXY=1: the entry the proxy appended (right-most) is the client; entries left of it are ignored.
  const trust = { ...noEnv, trustProxy: 1 };
  assert.equal(checkAccess(H({ host: "localhost:3000", "x-forwarded-for": "10.0.0.9, 127.0.0.1" }), trust, { remoteAddress: "127.0.0.1" }).ok, true);
  assert.ok(refused({ "x-forwarded-for": "127.0.0.1, 192.168.1.30" }, { remoteAddress: "127.0.0.1" }, trust), "forged left-most loopback ignored");
  assert.ok(refused({ "x-forwarded-for": "127.0.0.1" }, { remoteAddress: "192.168.1.5" }, trust), "a trusted header never overrides a non-loopback socket");
  assert.ok(refused({ "x-real-ip": "192.168.1.30" }, { remoteAddress: "127.0.0.1" }, trust));
  assert.equal(trustedForwardedClient(H({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 127.0.0.1" }), 2), "2.2.2.2");
  assert.equal(trustedForwardedClient(H({ forwarded: "for=1.1.1.1:80, for=127.0.0.1" }), 1), "127.0.0.1");
  assert.equal(trustedForwardedClient(H({ "x-forwarded-for": "1.1.1.1" }), 0), null);
  assert.deepEqual(forwardedAddresses(H({ "x-forwarded-for": " 10.0.0.1:5000 , [::1]:443" })).xff, ["10.0.0.1", "::1"]);
  // Proto and host from forwarding headers only behind a trusted proxy.
  assert.equal(trustedForwardedProto(H({ "x-forwarded-proto": "https" }), noEnv), null);
  assert.equal(trustedForwardedProto(H({ "x-forwarded-proto": "https" }), trust), "https");
  assert.equal(trustedForwardedHost(H({ "x-forwarded-host": "evil.example" }), noEnv), null);
  assert.equal(trustedForwardedHost(H({ "x-forwarded-host": "box.lan" }), trust), "box.lan");
});

test("PAPERBID_TRUST_PROXY parsing fails closed; strict parsing at server start", () => {
  assert.equal(accessConfigFromEnv({}).trustProxy, 0);
  assert.equal(accessConfigFromEnv({ PAPERBID_TRUST_PROXY: "true" }).trustProxy, 1);
  assert.equal(accessConfigFromEnv({ PAPERBID_TRUST_PROXY: "2" }).trustProxy, 2);
  assert.equal(accessConfigFromEnv({ PAPERBID_TRUST_PROXY: "loopback" }).trustProxy, 0, "unknown values trust nothing");
  assert.equal(parseTrustProxy("off"), 0);
  assert.throws(() => parseTrustProxy("loopback", true), /PAPERBID_TRUST_PROXY must be/);
  assert.throws(() => assertSafeBind("127.0.0.1", { PAPERBID_TRUST_PROXY: "maybe" }), /PAPERBID_TRUST_PROXY must be/);
});

test("without a token: refuse a non-loopback bind and non-loopback Host names, even listed ones", () => {
  for (const bindAddress of ["0.0.0.0", "::", "192.168.1.20"]) {
    const r = checkAccess(H({ host: "localhost:3000" }), noEnv, { bindAddress, remoteAddress: "127.0.0.1" });
    assert.equal(!r.ok && r.error.code, "unsafe_bind", bindAddress);
    assert.equal(!r.ok && r.status, 403);
    assert.equal(checkAccess(H({ host: "localhost:3000", authorization: "Bearer s3cret" }), { ...noEnv, token: "s3cret" }, { bindAddress }).ok, true, "with a token");
  }
  for (const bindAddress of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.equal(checkAccess(H({ host: "localhost:3000" }), noEnv, { bindAddress }).ok, true, bindAddress);
  const listed = checkAccess(H({ host: "box.lan:3000" }), { ...noEnv, hosts: ["box.lan"] });
  assert.equal(listed.ok, false, "PAPERBID_ALLOWED_HOSTS needs a token");
  assert.match(!listed.ok ? listed.error.message : "", /only served when PAPERBID_API_TOKEN is set/);
  assert.equal(checkAccess(H({ host: "192.168.1.20:3000" }), noEnv).ok, false);
});

test("assertSafeBind: non-loopback binds need a token", () => {
  for (const h of ["127.0.0.1", "localhost", "::1", "[::1]"]) assert.doesNotThrow(() => assertSafeBind(h, {}));
  for (const h of ["0.0.0.0", "::", "192.168.1.20", "box.lan"]) assert.throws(() => assertSafeBind(h, {}), /Set PAPERBID_API_TOKEN to bind/);
  assert.doesNotThrow(() => assertSafeBind("0.0.0.0", { PAPERBID_API_TOKEN: "x" }));
});

test("query strings can't pollute Object.prototype", () => {
  const hostile = new URLSearchParams("__proto__.workspaceId=ws_doesnotexist&constructor.prototype.polluted=1&a.__proto__.b=1");
  for (const [k, v] of hostile) assert.throws(() => searchParamsToPayload(new URLSearchParams([[k, v]])), /not allowed/);
  assert.throws(() => pairsToPayload(["__proto__[]=x"]), /not allowed/);
  const viaParams = searchParamsToPayload(new URLSearchParams({ params: JSON.stringify({ __proto__: { polluted: 1 }, ok: 1 }) }));
  assert.deepEqual(viaParams, { ok: 1 });
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(({} as Record<string, unknown>).workspaceId, undefined);
});

test("catalog schemas are input schemas: fields with defaults are never required", () => {
  const offenders: string[] = [];
  const visit = (node: unknown, where: string) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((n, i) => visit(n, `${where}[${i}]`));
    const n = node as Record<string, unknown>;
    if (n.properties && typeof n.properties === "object" && Array.isArray(n.required))
      for (const r of n.required as string[]) if ((n.properties as Record<string, Record<string, unknown>>)[r] && "default" in (n.properties as Record<string, Record<string, unknown>>)[r]) offenders.push(`${where}.${r}`);
    for (const [k, v] of Object.entries(n)) if (k !== "default" && k !== "enum" && k !== "const") visit(v, `${where}.${k}`);
  };
  for (const e of catalogEntries()) visit(e.inputSchema, e.name);
  assert.deepEqual(offenders, []);
  const create = describeCatalogEntry("account.create")!.inputSchema as { required?: string[]; properties: Record<string, unknown> };
  assert.ok(!(create.required ?? []).includes("startingFunds"));
  assert.ok(create.properties.startingFunds, "still documented");
  const doc = buildOpenApi(catalog(), {}) as { paths: Record<string, { post?: { requestBody?: { content: Record<string, { schema: unknown }> } } }> };
  visit(doc.paths["/api/v1/commands/account.create"].post!.requestBody!.content["application/json"].schema, "openapi");
  assert.deepEqual(offenders, []);
});

test("log payloads are sanitized: a 2 MB rejected payload logs under 2 KB", () => {
  createNewWorkspace({ name: "Big payloads" });
  const huge = "x".repeat(2 * 1024 * 1024);
  const r = runCommand({ type: "workspace.rename", payload: { name: 42, junk: huge } });
  assert.equal(r.ok, false);
  const saved = loadWorkspace()!;
  const entry = saved.log.at(-1)!;
  assert.ok(JSON.stringify(entry).length < 2048, `entry is ${JSON.stringify(entry).length} chars`);
  const img = `data:image/png;base64,${"iVBORw0KGgo".repeat(100_000)}`;
  assert.match(String(sanitizeLogValue(img)), /^<data:image\/png;base64, \d/);
  const small = { name: "Spring sale", ids: ["120200000000000001"], n: 5 };
  assert.equal(sanitizeLogValue(small), small, "untouched payloads keep their identity");
  const wide = sanitizeLogValue({ list: Array.from({ length: 500 }, (_, i) => i) }) as { list: unknown[] };
  assert.equal(wide.list.length, 101);
});

test("createNewWorkspace validates its options (400 naming the field)", () => {
  const bad: Array<[Record<string, unknown>, string]> = [
    [{ seed: "../../x" }, "seed"],
    [{ seed: {} }, "seed"],
    [{ seed: 1.5 }, "seed"],
    [{ start: "garbage" }, "start"],
    [{ name: "" }, "name"],
    [{ name: "x".repeat(101) }, "name"],
    [{ id: "../etc" }, "id"],
  ];
  for (const [opts, field] of bad)
    assert.throws(
      () => createNewWorkspace(opts as never),
      (e: unknown) => e instanceof OpError && e.status === 400 && e.field === field,
      JSON.stringify(opts),
    );
});

test("import: clashing ids get a fresh (bounded) id unless overwrite is chosen", () => {
  const s = createNewWorkspace({ name: "Clash", id: "ws_clash" });
  const env = exportWorkspace({ workspaceId: s.id });
  const copy = importWorkspace(env, { activate: false });
  assert.notEqual(copy.id, "ws_clash");
  assert.match(copy.name, /\(imported\)$/);
  let id = "x".repeat(80);
  importWorkspace({ ...env.state, id }, { activate: false });
  for (let i = 0; i < 5; i++) id = importWorkspace({ ...env.state, id }, { activate: false }).id;
  assert.ok(id.length <= 80 && /^[A-Za-z0-9_-]+$/.test(id), id);
  assert.equal(importWorkspace(env, { onConflict: "overwrite", activate: false }).id, "ws_clash");
  assert.throws(() => importWorkspace(env, { onConflict: "error" }), (e: unknown) => e instanceof OpError && e.status === 409);
});

test("readBodyLimited counts streamed bytes (chunked bodies too)", async () => {
  const stream = () =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 10; i++) c.enqueue(new Uint8Array(1000));
        c.close();
      },
    });
  const req = (body: ReadableStream<Uint8Array>) => new Request("http://localhost/x", { method: "POST", body, duplex: "half" } as RequestInit);
  assert.equal((await readBodyLimited(req(stream()), 20_000)).byteLength, 10_000);
  await assert.rejects(readBodyLimited(req(stream()), 5000), (e: unknown) => e instanceof BodyTooLargeError && e.status === 413);
  const declared = new Request("http://localhost/x", { method: "POST", body: "x", headers: { "content-length": "999999" } });
  await assert.rejects(readBodyLimited(declared, 10), BodyTooLargeError);
});

test("OpenAPI document covers every catalog entry with unique operationIds", () => {
  const entries = catalog();
  const doc = buildOpenApi(entries, { serverUrl: "http://localhost:4100" }) as {
    openapi: string;
    paths: Record<string, Record<string, { operationId: string }>>;
  };
  assert.equal(doc.openapi, "3.1.0");
  const ids = Object.values(doc.paths).flatMap((p) => Object.values(p).map((o) => o.operationId));
  assert.equal(new Set(ids).size, ids.length);
  for (const e of entries) {
    const path = e.kind === "command" ? `/api/v1/commands/${e.name}` : `/api/v1/query/${e.name}`;
    assert.ok(doc.paths[path]?.post, `missing ${path}`);
  }
  assert.ok(!JSON.stringify(doc).includes('"$schema":"https://json-schema.org/draft/2020-12/schema","type"'), "$schema stripped from embedded schemas");
  assert.ok(!JSON.stringify(doc).includes("#/$defs/"), "no dangling $defs refs");
});

test("OpenAPI hoists $defs and recursive refs", () => {
  const doc = buildOpenApi([
    {
      kind: "command",
      name: "x.tree",
      description: "Tree.",
      system: "x",
      inputSchema: { $schema: "s", type: "object", properties: { node: { $ref: "#/$defs/Node" }, self: { $ref: "#" } }, $defs: { Node: { type: "string" } } },
    },
  ]) as { components: { schemas: Record<string, unknown> }; paths: Record<string, { post: { requestBody: { content: { "application/json": { schema: unknown } } } } }> };
  assert.ok(doc.components.schemas["x_tree__Node"]);
  assert.ok(doc.components.schemas["x_treeInput"]);
  assert.deepEqual(doc.paths["/api/v1/commands/x.tree"].post.requestBody.content["application/json"].schema, { $ref: "#/components/schemas/x_treeInput" });
});

test("searchCatalog ranks name hits", () => {
  const hits = searchCatalog({ search: "rename" });
  assert.equal(hits[0]?.name, "workspace.rename");
  assert.equal(searchCatalog({ search: "zzzz-nothing" }).length, 0);
  assert.ok(searchCatalog({ kind: "query" }).every((e) => e.kind === "query"));
});

test("data files are JSON in the packed at-rest format", () => {
  const id = currentWorkspaceId()!;
  const raw = JSON.parse(readFileSync(join(dir, "workspaces", `${id}.json`), "utf8"));
  assert.ok(isPackedState(raw), "saved with packState");
  assert.equal(raw.state.id, id);
  assert.equal(loadWorkspace(id)!.id, id);
  assert.ok(Array.isArray(loadWorkspace(id)!.stats), "loads back unpacked");
});

test("workspace files written before packing (plain SimState JSON) still load, list and update", () => {
  const old = createWorkspace({ seed: 4242, id: "ws_legacy_plain", name: "Legacy" });
  writeFileSync(join(dir, "workspaces", "ws_legacy_plain.json"), JSON.stringify(old));
  assert.equal(loadWorkspace("ws_legacy_plain")!.name, "Legacy");
  assert.ok(listWorkspaces().some((w) => w.id === "ws_legacy_plain" && w.name === "Legacy"));
  const r = runCommand({ type: "workspace.rename", payload: { name: "Legacy 2" } }, { workspaceId: "ws_legacy_plain" });
  assert.equal(r.ok, true);
  const raw = JSON.parse(readFileSync(join(dir, "workspaces", "ws_legacy_plain.json"), "utf8"));
  assert.ok(isPackedState(raw), "rewritten packed on the next save");
  assert.equal(loadWorkspace("ws_legacy_plain")!.name, "Legacy 2");
});

test("import: shared engine rules (envelope or bare or packed, 80-char re-ids, third-party media stripped)", () => {
  const longId = "w".repeat(80);
  const base = createWorkspace({ seed: 99, id: longId, name: "Long" });
  const first = importWorkspace(makeExport(base, "2026-11-30T00:00:00.000Z"), { activate: false });
  assert.equal(first.id, longId);
  // Same id again: renamed, still a valid id of at most 80 characters.
  const second = importWorkspace(base, { activate: false });
  assert.notEqual(second.id, longId);
  assert.ok(second.id.length <= 80, `re-id ${second.id.length} chars`);
  assert.match(second.id, /^[A-Za-z0-9_-]{1,80}$/);
  assert.equal(second.name, "Long (imported)");
  // A packed state (what storage holds) imports too.
  const third = importWorkspace(packState({ ...base, id: "ws_packed_import" }), { activate: false });
  assert.equal(third.id, "ws_packed_import");
  // Third-party image URLs are rewritten so an imported file can't make the viewer fetch them.
  const evil = structuredClone(base);
  evil.id = "ws_evil_media";
  (evil.brands as Record<string, unknown>).x = { identity: { logo: "https://tracker.example/pixel.gif" } };
  const clean = importWorkspace(evil, { activate: false });
  assert.equal((clean.brands as Record<string, { identity: { logo: string } }>).x!.identity.logo, "/brands/_generic/product.svg");
  assert.throws(() => importWorkspace({ paperbid: "workspace", state: { hello: 1 } }), (e: unknown) => e instanceof OpError && e.code === "invalid_state");
});

test("withLockAsync waits for another process's lock without blocking the event loop", async () => {
  const p = lockPath();
  // Pretend a live process (our parent) holds the lock.
  writeFileSync(p, JSON.stringify({ pid: process.ppid, host: hostname(), at: Date.now() }));
  let ticks = 0;
  const timer = setInterval(() => ticks++, 5);
  setTimeout(() => rmSync(p, { force: true }), 120);
  const started = Date.now();
  const v = await withLockAsync(() => {
    assert.ok(existsSync(p), "held while fn runs");
    return 42;
  });
  clearInterval(timer);
  assert.equal(v, 42);
  assert.ok(Date.now() - started >= 100, "waited for the holder");
  assert.ok(ticks >= 5, `event loop kept running while waiting (${ticks} ticks)`);
  assert.equal(existsSync(p), false, "released");
  await assert.rejects(
    (async () => {
      writeFileSync(p, JSON.stringify({ pid: process.ppid, host: hostname(), at: Date.now() }));
      try {
        await withLockAsync(() => 1, { timeoutMs: 60 });
      } finally {
        rmSync(p, { force: true });
      }
    })(),
    LockTimeoutError,
  );
});

test("a local-mode export (CLI / REST / MCP envelope) imports with the web app's engine reader", () => {
  const env = JSON.parse(JSON.stringify(exportWorkspace()));
  assert.equal(env.paperbid, "workspace");
  assert.equal(typeof env.exportedAt, "string");
  const state = readWorkspaceExport(env);
  assert.equal(state.id, env.state.id);
  // And a browser export (same envelope) imports into the store.
  const back = importWorkspace(makeExport(state, "2026-11-30T00:00:00.000Z"), { activate: false });
  assert.notEqual(back.id, state.id, "clashing id renamed");
  assert.ok(back.id.length <= 80);
});

test("checkAccess: OAuth pages accept top-level navigations from other sites, nothing else does", () => {
  const nav = (site: string, extra: Record<string, string> = {}) => H({ host: "localhost:4100", "sec-fetch-site": site, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", ...extra });
  for (const site of ["cross-site", "same-site"]) {
    assert.equal(checkAccess(nav(site), noEnv).ok, false, `${site} navigation refused by default`);
    assert.equal(checkAccess(nav(site), noEnv, { allowNavigation: true }).ok, true, `${site} navigation allowed on OAuth pages`);
  }
  // A cross-site form POST is a navigation too, but carries an Origin header.
  assert.equal(checkAccess(nav("cross-site", { origin: "https://evil.example" }), noEnv, { allowNavigation: true }).ok, false);
  // fetch() / iframe / image requests are not top-level navigations.
  assert.equal(checkAccess(H({ host: "localhost:4100", "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" }), noEnv, { allowNavigation: true }).ok, false);
  assert.equal(checkAccess(nav("cross-site", { "sec-fetch-dest": "iframe" }), noEnv, { allowNavigation: true }).ok, false);
});
