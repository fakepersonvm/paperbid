import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { catalog } from "@paperbid/engine";
import { createPaperbidMcpServer } from "./server.ts";
import { handleMcpHttp } from "./http.ts";
import { getTools, registerTool } from "./tools/registry.ts";
import { CURATED_TOOLS } from "./tools/curated.ts";
import { coreTools, fileRoots } from "./tools/core.ts";
import { isValidToolName } from "./tools/types.ts";
import { META_CLIENT_CAPS, META_SERVER_INFO, META_VERSION } from "./protocol.ts";
import { parseMcpArgs } from "./main.ts";
import { createNewWorkspace, describeCatalogEntry, getState } from "@paperbid/store";
import { writeFileSync, existsSync } from "node:fs";
import { startMcpHttpServer } from "./node-http.ts";
import { request as httpRequest } from "node:http";

let dir = "";
before(() => {
  dir = mkdtempSync(join(tmpdir(), "paperbid-mcp-"));
  process.env.PAPERBID_DATA_DIR = dir;
});
after(() => rmSync(dir, { recursive: true, force: true }));

const modernMeta = { [META_VERSION]: "2026-07-28", [META_CLIENT_CAPS]: {}, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } };

type Res = { result?: Record<string, unknown>; error?: { code: number; message: string; data?: unknown } };
const server = () => createPaperbidMcpServer({ transport: "stdio" });
async function call(s: ReturnType<typeof server>, method: string, params: Record<string, unknown> = {}, id: number | string = 1) {
  const r = await s.handle({ jsonrpc: "2.0", id, method, params });
  return r.response as Res;
}

test("tools/list exposes the core tools with object input schemas", async () => {
  const r = await call(server(), "tools/list");
  const tools = r.result!.tools as Array<{ name: string; description: string; inputSchema: { type: string; $schema?: string } }>;
  const names = tools.map((t) => t.name);
  for (const n of ["workspace_summary", "catalog", "run_command", "run_batch", "run_query", "advance_time", "list_workspaces", "switch_workspace", "create_workspace", "export_workspace", "import_workspace", "notifications", "activity"])
    assert.ok(names.includes(n), `missing ${n}`);
  for (const t of tools) {
    assert.ok(isValidToolName(t.name));
    assert.equal(t.inputSchema.type, "object");
    assert.equal(t.inputSchema.$schema, undefined);
    assert.ok(t.description.length > 20);
  }
  const run = tools.find((t) => t.name === "run_command")! as unknown as { inputSchema: { properties: { type: { enum: string[] } } } };
  assert.deepEqual(run.inputSchema.properties.type.enum, catalog().filter((e) => e.kind === "command").map((e) => e.name));
});

test("'all' mode adds one tool per catalog entry, using catalog schemas", () => {
  const all = getTools("all");
  const core = getTools("core");
  assert.equal(all.length, core.length + catalog().length, "every catalog entry gets a tool");
  assert.equal(new Set(all.map((t) => t.name)).size, all.length);
  assert.ok(all.every((t) => t.name.length <= 64));
  const rename = all.find((t) => t.name === "workspace_rename")!;
  const props = (rename.inputSchema as { properties: Record<string, unknown> }).properties;
  const catalogProps = (describeCatalogEntry("workspace.rename")!.inputSchema as { properties: Record<string, unknown> }).properties;
  for (const k of Object.keys(catalogProps)) assert.deepEqual(props[k], catalogProps[k]);
  assert.ok(props.workspaceId, "expanded tools accept workspaceId like the core tools");
  assert.ok(all.some((t) => t.name === "query_workspace_summary"));
});

test("'all' mode tools act on the workspaceId they are given", async () => {
  createNewWorkspace({ name: "Other", id: "ws_expanded_other", activate: false });
  const s = createPaperbidMcpServer({ transport: "stdio", mode: "all" });
  const r = await call(s, "tools/call", { name: "workspace_rename", arguments: { name: "Renamed elsewhere", workspaceId: "ws_expanded_other" } });
  assert.equal(r.result!.isError, false, JSON.stringify(r));
  assert.equal(getState({ workspaceId: "ws_expanded_other" }).name, "Renamed elsewhere");
  assert.notEqual(getState().id, "ws_expanded_other");
  const q = await call(s, "tools/call", { name: "query_workspace_summary", arguments: { workspaceId: "ws_expanded_other" } });
  assert.equal((q.result!.structuredContent as { name: string }).name, "Renamed elsewhere");
});

test("curated + runtime registry: valid, prefixed, no collisions", () => {
  const coreNames = new Set(coreTools().map((t) => t.name));
  for (const t of CURATED_TOOLS) {
    assert.ok(isValidToolName(t.name), t.name);
    assert.ok(/^(meta|google)_/.test(t.name), `${t.name} should be prefixed meta_ or google_`);
    assert.ok(!coreNames.has(t.name), `${t.name} collides with a core tool`);
  }
  registerTool({ name: "test_echo", description: "Echo for tests.", inputSchema: { type: "object" }, handler: (a) => a });
  assert.ok(getTools().some((t) => t.name === "test_echo"));
  assert.throws(() => registerTool({ name: "bad name!", description: "x", handler: () => null }));
});

test("legacy initialize negotiates a version and returns instructions", async () => {
  const s = server();
  const r = await call(s, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  assert.equal(r.result!.protocolVersion, "2025-06-18");
  assert.ok((r.result!.capabilities as { tools: unknown }).tools);
  assert.equal((r.result!.serverInfo as { name: string }).name, "paperbid");
  assert.match(String(r.result!.instructions), /paper/);
  const odd = await call(s, "initialize", { protocolVersion: "2099-01-01" });
  assert.equal(odd.result!.protocolVersion, "2025-11-25");
  assert.equal(r.result!.resultType, undefined, "legacy results carry no resultType");
});

test("modern requests: discover, resultType, serverInfo meta, version errors", async () => {
  const s = server();
  const d = await call(s, "server/discover", { _meta: modernMeta });
  assert.ok((d.result!.supportedVersions as string[]).includes("2026-07-28"));
  assert.equal(d.result!.resultType, "complete");
  const l = await call(s, "tools/list", { _meta: modernMeta });
  assert.equal(l.result!.resultType, "complete");
  assert.equal(((l.result!._meta as Record<string, { name: string }>)[META_SERVER_INFO]).name, "paperbid");
  const bad = await call(s, "tools/list", { _meta: { ...modernMeta, [META_VERSION]: "1900-01-01" } });
  assert.equal(bad.error!.code, -32022);
  assert.deepEqual((bad.error!.data as { supported: string[] }).supported, ["2026-07-28"]);
  const noCaps = await call(s, "tools/list", { _meta: { [META_VERSION]: "2026-07-28" } });
  assert.equal(noCaps.error!.code, -32602);
  const unknown = await s.handle({ jsonrpc: "2.0", id: 9, method: "nope/nope", params: { _meta: modernMeta } });
  assert.equal(unknown.httpStatus, 404);
  assert.equal((unknown.response as Res).error!.code, -32601);
});

test("notifications get no response", async () => {
  const r = await server().handle({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(r.response, null);
  assert.equal(r.httpStatus, 202);
});

test("tools/call: run_command success and platform-shaped rejection", async () => {
  const s = server();
  const ok = await call(s, "tools/call", { name: "run_command", arguments: { type: "workspace.rename", payload: { name: "From MCP" } } });
  assert.equal(ok.result!.isError, false);
  assert.equal((ok.result!.structuredContent as { ok: boolean }).ok, true);
  const sum = await call(s, "tools/call", { name: "workspace_summary", arguments: {} });
  assert.equal((sum.result!.structuredContent as { name: string }).name, "From MCP");
  const bad = await call(s, "tools/call", { name: "run_command", arguments: { type: "workspace.rename", payload: { name: "" } } });
  assert.equal(bad.result!.isError, true);
  assert.match((bad.result!.content as Array<{ text: string }>)[0].text, /^Error: Invalid parameter/);
  const badArgs = await call(s, "tools/call", { name: "run_command", arguments: { type: "no.such.command" } });
  assert.equal(badArgs.result!.isError, true);
  const unknownTool = await call(s, "tools/call", { name: "nope", arguments: {} });
  assert.equal(unknownTool.error!.code, -32602);
  // actor is recorded as mcp
  const act = await call(s, "tools/call", { name: "activity", arguments: { limit: 5 } });
  const entries = (act.result!.structuredContent as { entries: Array<{ actor: string; type: string }> }).entries;
  assert.equal(entries.find((e) => e.type === "workspace.rename")!.actor, "mcp");
});

test("tools/call: advance_time, catalog describe, workspaces, export to file", async () => {
  const s = server();
  const adv = await call(s, "tools/call", { name: "advance_time", arguments: { duration: "1d" } });
  assert.equal((adv.result!.structuredContent as { advanced: string }).advanced, "1d");
  const desc = await call(s, "tools/call", { name: "catalog", arguments: { name: "account.create" } });
  assert.equal((desc.result!.structuredContent as { kind: string }).kind, "command");
  const srch = await call(s, "tools/call", { name: "catalog", arguments: { search: "rename" } });
  assert.ok((srch.result!.structuredContent as { total: number }).total >= 1);
  const created = await call(s, "tools/call", { name: "create_workspace", arguments: { name: "Second", seed: 42 } });
  const id = (created.result!.structuredContent as { id: string }).id;
  const ls = await call(s, "tools/call", { name: "list_workspaces", arguments: {} });
  assert.equal((ls.result!.structuredContent as { current: string }).current, id);
  const file = join(dir, "out", "ws.json");
  const exp = await call(s, "tools/call", { name: "export_workspace", arguments: { path: file } });
  assert.equal(exp.result!.isError, false);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).state.id, id);
  // file paths are refused over HTTP
  const http = createPaperbidMcpServer({ transport: "http" });
  const denied = await call(http, "tools/call", { name: "export_workspace", arguments: { path: file } });
  assert.equal(denied.result!.isError, true);
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost:4100/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify(body) });

test("Streamable HTTP: legacy flow, notifications 202, GET 405", async () => {
  const s = createPaperbidMcpServer({ transport: "http" });
  const init = await handleMcpHttp(post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {} } }), s);
  assert.equal(init.status, 200);
  assert.equal(init.headers.get("content-type"), "application/json");
  assert.equal(((await init.json()) as Res).result!.protocolVersion, "2025-11-25");
  const note = await handleMcpHttp(post({ jsonrpc: "2.0", method: "notifications/initialized" }, { "mcp-protocol-version": "2025-11-25" }), s);
  assert.equal(note.status, 202);
  const list = await handleMcpHttp(post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "mcp-protocol-version": "2025-11-25" }), s);
  assert.ok((((await list.json()) as Res).result!.tools as unknown[]).length > 5);
  const get = await handleMcpHttp(new Request("http://localhost:4100/api/mcp"), s);
  assert.equal(get.status, 405);
  const bad = await handleMcpHttp(new Request("http://localhost:4100/api/mcp", { method: "POST", body: "{not json" }), s);
  assert.equal(bad.status, 400);
});

test("Streamable HTTP: modern header validation", async () => {
  const s = createPaperbidMcpServer({ transport: "http" });
  const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "workspace_summary", arguments: {}, _meta: modernMeta } };
  const good = await handleMcpHttp(post(body, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "workspace_summary" }), s);
  assert.equal(good.status, 200);
  assert.equal(((await good.json()) as Res).result!.resultType, "complete");
  const b64 = `=?base64?${Buffer.from("workspace_summary").toString("base64")}?=`;
  const enc = await handleMcpHttp(post(body, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": b64 }), s);
  assert.equal(enc.status, 200);
  const missing = await handleMcpHttp(post(body, { "mcp-protocol-version": "2026-07-28" }), s);
  assert.equal(missing.status, 400);
  assert.equal(((await missing.json()) as Res).error!.code, -32020);
  const mismatch = await handleMcpHttp(post(body, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "other" }), s);
  assert.equal(((await mismatch.json()) as Res).error!.code, -32020);
  const unsupported = await handleMcpHttp(post(body, { "mcp-protocol-version": "1900-01-01" }), s);
  assert.equal(unsupported.status, 400);
  assert.equal(((await unsupported.json()) as Res).error!.code, -32022);
});

test("stdio transport round-trip in a child process", async () => {
  const bin = fileURLToPath(new URL("../bin/paperbid-mcp.js", import.meta.url));
  const child = spawn(process.execPath, [bin], { env: { ...process.env, PAPERBID_DATA_DIR: dir }, stdio: ["pipe", "pipe", "pipe"] });
  const lines: Res[] = [];
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      lines.push(JSON.parse(buf.slice(0, i)) as Res);
      buf = buf.slice(i + 1);
    }
  });
  const send = (m: unknown) => child.stdin.write(JSON.stringify(m) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "workspace_summary", arguments: {} } });
  child.stdin.write("garbage\n");
  child.stdin.end();
  await new Promise((r) => child.on("exit", r));
  assert.equal(lines.length, 4, "one response per request + parse error, none for the notification");
  assert.equal(lines[0].result!.protocolVersion, "2025-11-25");
  assert.ok((lines[1].result!.tools as unknown[]).length > 5);
  assert.equal(lines[2].result!.isError, false);
  assert.equal(lines[3].error!.code, -32700);
});

test("parseMcpArgs", () => {
  assert.deepEqual(parseMcpArgs(["--http", "--port", "5000", "--tools=all"]), { http: true, port: 5000, tools: "all" });
  assert.throws(() => parseMcpArgs(["--tools", "some"]));
  assert.throws(() => parseMcpArgs(["--wat"]));
});

test("stdio file access: .json inside allowed roots only, no content leaks, no clobbering", async () => {
  const s = server();
  const tc = async (name: string, args: Record<string, unknown>) => (await call(s, "tools/call", { name, arguments: args })).result!;
  const hosts = await tc("import_workspace", { path: "/etc/hosts" });
  assert.equal(hosts.isError, true);
  assert.ok(!JSON.stringify(hosts).includes("Host"), "no file content in the error");
  const outside = await tc("import_workspace", { path: "/etc/paperbid.json" });
  assert.equal(outside.isError, true);
  assert.match(JSON.stringify(outside), /must be inside/);
  const junk = join(dir, "notes.json");
  writeFileSync(junk, "# secret notes\nAPI_KEY=abc123\n");
  const bad = await tc("import_workspace", { path: junk });
  assert.equal(bad.isError, true);
  assert.ok(!JSON.stringify(bad).includes("secret") && !JSON.stringify(bad).includes("abc123"), JSON.stringify(bad));
  assert.match(JSON.stringify(bad), /not a Paperbid export \(invalid JSON\)/i);
  const clobber = await tc("export_workspace", { path: junk });
  assert.equal(clobber.isError, true, "won't overwrite a non-export file");
  assert.match(readFileSync(junk, "utf8"), /secret notes/);
  const forced = await tc("export_workspace", { path: junk, overwrite: true });
  assert.equal(forced.isError, true, "there is no way to replace a file that isn't a Paperbid export");
  assert.match(readFileSync(junk, "utf8"), /secret notes/);
  const dotfile = await tc("export_workspace", { path: join(dir, ".bashrc") });
  assert.equal(dotfile.isError, true);
  const nested = join(dir, "exports", "a.json");
  assert.equal((await tc("export_workspace", { path: nested })).isError, false);
  assert.ok(existsSync(nested));
  assert.equal((await tc("export_workspace", { path: nested })).isError, false, "replacing an export is fine");
});

test("the launch folder is a file root only when it isn't / or the home folder (or above it)", () => {
  const home = mkdtempSync(join(tmpdir(), "paperbid-home-"));
  const project = join(home, "code", "proj");
  mkdirSync(project, { recursive: true });
  const env = { PAPERBID_MCP_FILE_ROOTS: "" };
  const real = realpathSync(project);
  assert.ok(fileRoots(env, project, home).includes(real), "a project folder is allowed");
  assert.ok(!fileRoots(env, home, home).includes(realpathSync(home)), "the home folder is not");
  assert.ok(!fileRoots(env, "/", home).includes("/"), "the filesystem root is not");
  assert.ok(!fileRoots(env, dirname(home), home).includes(realpathSync(dirname(home))), "nor a folder above home");
  rmSync(home, { recursive: true, force: true });
});

test("JSON-RPC batches only for protocol versions that had them", async () => {
  const s = createPaperbidMcpServer({ transport: "http" });
  const batch = [
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
  ];
  const legacy = await handleMcpHttp(post(batch, { "mcp-protocol-version": "2025-03-26" }), s);
  assert.equal(legacy.status, 200);
  assert.equal(((await legacy.json()) as unknown[]).length, 2);
  const noHeader = await handleMcpHttp(post(batch), s);
  assert.equal(noHeader.status, 200, "no header = 2025-03-26");
  for (const v of ["2025-06-18", "2025-11-25", "2026-07-28"]) {
    const r = await handleMcpHttp(post(batch, { "mcp-protocol-version": v }), s);
    assert.equal(r.status, 400, v);
    assert.equal(((await r.json()) as Res).error!.code, -32600);
  }
  const empty = await handleMcpHttp(post([], { "mcp-protocol-version": "2025-03-26" }), s);
  assert.equal(((await empty.json()) as Res).error!.code, -32600);
  const huge = await handleMcpHttp(post(Array.from({ length: 101 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }))), s);
  assert.equal(huge.status, 400);
});

test("Streamable HTTP refuses oversized bodies", async () => {
  const s = createPaperbidMcpServer({ transport: "http" });
  const big = new Request("http://localhost:4100/api/mcp", { method: "POST", headers: { "content-type": "application/json", "content-length": String(9 * 1024 * 1024) }, body: "{}" });
  const r = await handleMcpHttp(big, s);
  assert.equal(r.status, 413);
});

test("paperbid mcp --http: refuses non-loopback binds without a token; LAN peers can't fake Host", async () => {
  await assert.rejects(startMcpHttpServer({ host: "0.0.0.0", port: 0 }), /Set PAPERBID_API_TOKEN to bind 0\.0\.0\.0/);
  const { server: srv, url } = await startMcpHttpServer({ host: "127.0.0.1", port: 0 });
  try {
    const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {} } };
    const ok = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(init) });
    assert.equal(ok.status, 200);
    const cross = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: JSON.stringify(init) });
    assert.equal(cross.status, 403);
    // Declared size over the cap: answered 413 before the body is read.
    const status = await new Promise<number>((resolve, reject) => {
      const u = new URL(url);
      const r = httpRequest({ host: u.hostname, port: u.port, path: u.pathname, method: "POST", headers: { "content-type": "application/json", "content-length": String(9 * 1024 * 1024) } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      r.on("error", (e) => ((e as NodeJS.ErrnoException).code === "EPIPE" || (e as NodeJS.ErrnoException).code === "ECONNRESET" ? undefined : reject(e)));
      r.write("{");
    });
    assert.equal(status, 413);
  } finally {
    srv.close();
  }
});
