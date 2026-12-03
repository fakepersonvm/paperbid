#!/usr/bin/env node
// Smoke-test the publishable `paperbid` package the way a new user gets it: pack it, install the
// tarball into an empty folder, then use the CLI, the stdio MCP server and `paperbid serve`.
//
//   npm run build:npm && node packages/cli/scripts/smoke-package.mjs [--dir packages/cli/publish]
//
// Plain JavaScript on purpose: it runs the installed package, never the monorepo sources.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const argDir = process.argv.indexOf("--dir");
const pkgDir = resolve(argDir > 0 ? process.argv[argDir + 1] : join(here, "..", "publish"));
const work = mkdtempSync(join(tmpdir(), "paperbid-smoke-"));
const env = { ...process.env, PAPERBID_DATA_DIR: join(work, "data"), NO_COLOR: "1" };
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
let server;
let serverErr = "";

function step(name) {
  process.stdout.write(`- ${name}\n`);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** No file in the package may carry the build machine's home directory (it names the builder). */
function checkNoHomePath(dir) {
  const home = homedir();
  const hits = [];
  const visit = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) visit(p);
      else if (s.size < 20_000_000 && /\.(js|json|mjs|cjs|html|txt|md)$/.test(name) && readFileSync(p, "utf8").includes(home)) hits.push(p);
    }
  };
  visit(dir);
  assert(hits.length === 0, `package files contain the build machine's home path:\n${hits.slice(0, 10).join("\n")}`);
}

async function mcpStdio(bin) {
  const child = spawn(process.execPath, [bin, "mcp"], { env, stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const replies = new Map();
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) {
        const m = JSON.parse(line);
        if (m.id !== undefined) replies.set(m.id, m);
      }
    }
  });
  const send = (m) => child.stdin.write(JSON.stringify(m) + "\n");
  const wait = async (id) => {
    for (let t = 0; t < 200 && !replies.has(id); t++) await new Promise((r) => setTimeout(r, 50));
    assert(replies.has(id), `MCP stdio: no reply to request ${id}`);
    return replies.get(id);
  };
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } });
  const init = await wait(1);
  assert(init.result?.serverInfo?.name === "paperbid", `MCP initialize failed: ${JSON.stringify(init)}`);
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const tools = (await wait(2)).result?.tools ?? [];
  assert(tools.length > 10, `MCP tools/list returned ${tools.length} tools`);
  send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "workspace_summary", arguments: {} } });
  const summary = JSON.stringify((await wait(3)).result ?? {});
  child.kill();
  return { tools: tools.length, summary };
}

async function waitForHttp(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${url}`);
}

try {
  step(`pack ${pkgDir}`);
  const tgzName = execFileSync(npm, ["pack", "--silent", "--pack-destination", work], { cwd: pkgDir, encoding: "utf8" }).trim().split("\n").pop();
  const tgz = join(work, tgzName);

  step("install the tarball into an empty project");
  const app = join(work, "app");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "smoke-app", private: true }));
  execFileSync(npm, ["install", "--silent", "--no-audit", "--no-fund", tgz], { cwd: app, stdio: "inherit" });
  const installed = join(app, "node_modules", "paperbid");
  const bin = join(installed, "bin", "paperbid.js");
  checkNoHomePath(installed);

  step("license notices: LICENSE and THIRD_PARTY_NOTICES.txt are installed");
  assert(existsSync(join(installed, "LICENSE")), "installed package has no LICENSE");
  assert(/GNU AFFERO GENERAL PUBLIC LICENSE/.test(readFileSync(join(installed, "LICENSE"), "utf8")), "LICENSE is not the AGPL-3.0");
  assert(existsSync(join(installed, "THIRD_PARTY_NOTICES.txt")), "installed package has no THIRD_PARTY_NOTICES.txt");
  const notices = readFileSync(join(installed, "THIRD_PARTY_NOTICES.txt"), "utf8");
  for (const dep of ["commander", "zod"]) assert(new RegExp(`^${dep}@\\d`, "m").test(notices), `THIRD_PARTY_NOTICES.txt does not list ${dep}`);
  if (readdirSync(installed).includes("web")) {
    for (const dep of ["next", "react", "react-dom"]) assert(new RegExp(`^${dep}@\\d`, "m").test(notices), `THIRD_PARTY_NOTICES.txt does not list ${dep}`);
    assert(notices.includes("SIL OPEN FONT LICENSE Version 1.1"), "THIRD_PARTY_NOTICES.txt is missing the OFL text for the bundled fonts");
  }

  const cli = (...args) => execFileSync(process.execPath, [bin, ...args], { env, encoding: "utf8" });
  step("CLI: version, brand, account, advance, status");
  assert(/^\d+\.\d+\.\d+/.test(cli("--version").trim()), "paperbid --version");
  cli("run", "brand.addFictional", "templateId=northloop");
  const created = cli("run", "account.create", "platform=meta", "name=Smoke", "brandId=northloop", "--json");
  const accountId = JSON.parse(created).data?.id ?? created.match(/act_\d+/)?.[0];
  assert(accountId, `account.create returned no id: ${created}`);
  cli("advance", "1d");
  assert(cli("status").includes(accountId), "status should list the new account");

  step("MCP over stdio: initialize, tools/list, workspace_summary sees the CLI's account");
  const mcp = await mcpStdio(bin);
  assert(mcp.summary.includes(accountId), "MCP workspace_summary should see the account the CLI created");

  const hasWeb = readdirSync(installed).includes("web");
  if (hasWeb) {
    step("paperbid serve: UI, static assets, REST API and HTTP MCP");
    const port = String(4300 + Math.floor(Math.random() * 500));
    const base = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [bin, "serve", "--port", port], { env, stdio: ["ignore", "ignore", "pipe"], detached: process.platform !== "win32" });
    server.stderr.on("data", (d) => (serverErr += d));
    const health = await (await waitForHttp(`${base}/api/v1/health`)).json();
    assert(health.ok && health.mode === "local", `health: ${JSON.stringify(health)}`);
    const html = await (await fetch(`${base}/`)).text();
    const assets = [...new Set(html.match(/\/_next\/static\/[^"']+\.(?:js|css)/g) ?? [])].slice(0, 5);
    assert(assets.length > 0, "home page references no /_next/static assets");
    for (const a of assets) assert((await fetch(base + a)).status === 200, `static asset ${a} did not load`);
    const state = await (await fetch(`${base}/api/v1/state`)).text();
    assert(state.includes(accountId), "REST /api/v1/state should see the CLI's account");
    const mcpHttp = await fetch(`${base}/api/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } }),
    });
    assert((await mcpHttp.text()).includes('"serverInfo"'), "HTTP MCP initialize failed");
  } else {
    step("package has no bundled web app (built without --with-web): skipping serve");
  }
  process.stdout.write(`ok: paperbid package works from a clean install (${mcp.tools} MCP tools${hasWeb ? ", web app included" : ""})\n`);
} catch (e) {
  process.stderr.write(`smoke test failed: ${e.message}\n${serverErr ? `\npaperbid serve stderr:\n${serverErr}` : ""}`);
  process.exitCode = 1;
} finally {
  if (server?.pid) {
    try {
      process.kill(process.platform === "win32" ? server.pid : -server.pid);
    } catch {}
  }
  rmSync(work, { recursive: true, force: true });
}
