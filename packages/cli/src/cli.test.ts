import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPayload, parseAdvanceArg, parsePort, CliError } from "./args.ts";
import { main, type CliIO } from "./program.ts";
import { planServe } from "./serve.ts";
import { update } from "@paperbid/store";

let dir = "";
before(() => {
  dir = mkdtempSync(join(tmpdir(), "paperbid-cli-"));
  process.env.PAPERBID_DATA_DIR = dir;
});
after(() => rmSync(dir, { recursive: true, force: true }));

function fakeIO(stdin = "") {
  const o = { out: "", err: "" };
  const io: CliIO = {
    stdout: { write: (s) => void (o.out += s), isTTY: false },
    stderr: { write: (s) => void (o.err += s), isTTY: false },
    env: { NO_COLOR: "1" },
    readStdin: () => stdin,
    probe: async () => false,
  };
  return { io, o };
}

async function cli(args: string[], stdin = "") {
  const { io, o } = fakeIO(stdin);
  const code = await main(args, io);
  return { code, ...o };
}

test("buildPayload merges file, --payload and typed key=value pairs", () => {
  const f = join(dir, "p.json");
  writeFileSync(f, JSON.stringify({ name: "from file", keep: true }));
  const schema = { type: "object", properties: { name: { type: "string" }, amount: { type: "number" }, code: { type: "string" } } };
  assert.deepEqual(buildPayload({ file: f, json: '{"amount":5}', pairs: ["amount=7.5", "code=007"], schema }), { name: "from file", keep: true, amount: 7.5, code: "007" });
  assert.deepEqual(buildPayload({ json: "-", stdin: '{"a":1}' }), { a: 1 });
  assert.throws(() => buildPayload({ json: "[1]" }), CliError);
  assert.throws(() => buildPayload({ json: "{bad" }), CliError);
  assert.throws(() => buildPayload({ pairs: ["oops"] }), CliError);
});

test("parseAdvanceArg / parsePort", () => {
  assert.equal(parseAdvanceArg(undefined), 24);
  assert.equal(parseAdvanceArg("1w"), 168);
  assert.equal(parseAdvanceArg("36"), 36);
  assert.throws(() => parseAdvanceArg("soon"), CliError);
  assert.equal(parsePort("4100"), 4100);
  assert.throws(() => parsePort("99999"), CliError);
});

test("help and version exit 0", async () => {
  const h = await cli(["--help"]);
  assert.equal(h.code, 0);
  assert.match(h.out, /Usage: paperbid/);
  const v = await cli(["--version"]);
  assert.equal(v.code, 0);
  assert.match(v.out, /\d+\.\d+\.\d+/);
  const bad = await cli(["frobnicate"]);
  assert.notEqual(bad.code, 0);
  assert.match(bad.err, /unknown command/i);
});

test("workspaces new/ls/use with --json", async () => {
  const a = await cli(["workspaces", "new", "Alpha", "--seed", "21", "--json"]);
  assert.equal(a.code, 0, a.err);
  const created = JSON.parse(a.out) as { id: string; seed: number };
  assert.equal(created.seed, 21);
  await cli(["ws", "new", "Beta", "--seed", "22"]);
  const ls = JSON.parse((await cli(["ws", "ls", "--json"])).out) as Array<{ id: string; current: boolean; name: string }>;
  assert.equal(ls.find((w) => w.current)!.name, "Beta");
  const use = await cli(["ws", "use", created.id]);
  assert.equal(use.code, 0);
  assert.match(use.out, /Now using Alpha/);
  const missing = await cli(["ws", "use", "ws_nope"]);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /not found/);
  const rm = await cli(["ws", "rm", created.id]);
  assert.equal(rm.code, 1, "needs --yes");
});

test("run: success, typed pairs, platform-shaped rejection, unknown command", async () => {
  const ok = await cli(["run", "workspace.rename", "name=CLI test", "--json"]);
  assert.equal(ok.code, 0, ok.err);
  assert.equal((JSON.parse(ok.out) as { ok: boolean }).ok, true);
  const status = JSON.parse((await cli(["status", "--json"])).out) as { name: string; server: { running: boolean } };
  assert.equal(status.name, "CLI test");
  assert.equal(status.server.running, false);
  const rej = await cli(["run", "workspace.rename", "--payload", '{"name":""}']);
  assert.equal(rej.code, 1);
  assert.match(rej.err, /Invalid parameter: name/);
  assert.match(rej.err, /\[field: name\]/);
  const rejJson = await cli(["run", "workspace.rename", "name=", "--json"]);
  assert.equal((JSON.parse(rejJson.out) as { error: { code: string } }).error.code, "invalid_parameter");
  const unk = await cli(["run", "workspace.renam"]);
  assert.equal(unk.code, 1);
  assert.match(unk.err, /Did you mean: workspace.rename/);
  const settings = await cli(["run", "settings.update", "chaosLevel=0", "coaching=false"]);
  assert.equal(settings.code, 0, settings.err);
});

test("query, catalog, advance, activity, notifications", async () => {
  const q = await cli(["query", "workspace.activity", "limit=1", "--json"]);
  assert.equal(q.code, 0, q.err);
  assert.equal((JSON.parse(q.out) as unknown[]).length, 1);
  const cat = await cli(["catalog", "--kind", "query", "--json"]);
  assert.ok((JSON.parse(cat.out) as Array<{ kind: string }>).every((e) => e.kind === "query"));
  const desc = await cli(["catalog", "account.create"]);
  assert.match(desc.out, /startingFunds/);
  const adv = await cli(["advance", "6h", "--json"]);
  assert.equal((JSON.parse(adv.out) as { hours: number }).hours, 6);
  const human = await cli(["advance", "1d"]);
  assert.match(human.out, /Advanced 1d/);
  const act = await cli(["activity", "--failed", "--json"]);
  assert.ok((JSON.parse(act.out) as Array<{ ok: boolean }>).every((e) => !e.ok));
  const n = await cli(["notifications", "--unread"]);
  assert.equal(n.code, 0);
});

test("export / import round-trip", async () => {
  const file = join(dir, "export.json");
  const e = await cli(["export", file]);
  assert.equal(e.code, 0, e.err);
  const env = JSON.parse(readFileSync(file, "utf8")) as { paperbid: string; state: { id: string } };
  assert.equal(env.paperbid, "workspace");
  const i = await cli(["import", file, "--new-id", "ws_imported", "--no-activate", "--json"]);
  assert.equal((JSON.parse(i.out) as { id: string }).id, "ws_imported");
  const viaStdin = await cli(["import", "-", "--new-id", "ws_stdin"], readFileSync(file, "utf8"));
  assert.equal(viaStdin.code, 0, viaStdin.err);
  const bad = await cli(["import", join(dir, "missing.json")]);
  assert.equal(bad.code, 1);
  const stdout = await cli(["export"]);
  assert.equal((JSON.parse(stdout.out) as { paperbid: string }).paperbid, "workspace");
});

test("openapi prints a 3.1 document", async () => {
  const r = await cli(["openapi"]);
  const doc = JSON.parse(r.out) as { openapi: string; paths: Record<string, unknown> };
  assert.equal(doc.openapi, "3.1.0");
  assert.ok(doc.paths["/api/v1/commands/workspace.rename"]);
});

test("serve plans the production local-mode build by default, next dev only with --dev", () => {
  const plan = planServe({ port: 4321, host: "127.0.0.1" });
  assert.equal(plan.layout, "monorepo");
  assert.equal(plan.mode, "production");
  assert.equal(plan.env.NEXT_PUBLIC_PAPERBID_MODE, "local");
  assert.equal(plan.env.PAPERBID_DIST_DIR, ".next-local");
  assert.deepEqual(plan.steps.at(-1)!.args.slice(1), ["start", "--port", "4321", "--hostname", "127.0.0.1"]);
  assert.ok(plan.steps.every((s) => s.args[1] !== "dev"));
  const dev = planServe({ port: 4321, host: "127.0.0.1", dev: true });
  assert.equal(dev.mode, "dev");
  assert.deepEqual(dev.steps[0].args.slice(1), ["dev", "--port", "4321", "--hostname", "127.0.0.1"]);
  const prod = planServe({ port: 4100, host: "127.0.0.1", rebuild: true });
  assert.deepEqual(prod.steps.map((s) => s.args[1]), ["build", "start"]);
});

test("serve and mcp --http refuse non-loopback binds without a token", async () => {
  const { io, o } = fakeIO();
  const code = await main(["serve", "-H", "0.0.0.0", "--dry-run"], io);
  assert.equal(code, 1);
  assert.match(o.err, /Set PAPERBID_API_TOKEN to bind 0\.0\.0\.0/);
  const mcp = fakeIO();
  assert.equal(await main(["mcp", "--http", "--host", "192.168.1.20"], mcp.io), 1);
  assert.match(mcp.o.err, /PAPERBID_API_TOKEN/);
  const ok = fakeIO();
  ok.io.env = { ...ok.io.env, PAPERBID_API_TOKEN: "s3cret" };
  assert.equal(await main(["serve", "-H", "0.0.0.0", "--dry-run", "--json"], ok.io), 0, ok.o.err);
});

test("human output strips terminal control sequences from workspace text", async () => {
  await cli(["ws", "new", "Esc", "--id", "ws_esc"]);
  // Write the hostile name straight into the file, as an imported workspace could carry it.
  update((s) => ({ ...s, name: "evil\u001b]0;pwned\u0007\u001b[2J\u009b31m" }), "ws_esc");
  const st = await cli(["status"]);
  assert.equal(st.code, 0, st.err);
  // eslint-disable-next-line no-control-regex
  assert.ok(!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(st.out), JSON.stringify(st.out));
  assert.match(st.out, /evil\]0;pwned\[2J/);
  const js = await cli(["status", "--json"]);
  assert.ok(!/[\u0080-\u009f]/.test(js.out));
  assert.equal((JSON.parse(js.out) as { name: string }).name, "evil\u001b]0;pwned\u0007\u001b[2J\u009b31m");
});

test("import never silently replaces an existing workspace", async () => {
  await cli(["ws", "new", "Mine", "--id", "ws_mine"]);
  const file = join(dir, "mine.json");
  assert.equal((await cli(["export", file])).code, 0);
  const again = await cli(["import", file, "--json"]);
  assert.equal(again.code, 0, again.err);
  const r = JSON.parse(again.out) as { id: string; renamedFrom?: string; name: string };
  assert.notEqual(r.id, "ws_mine");
  assert.equal(r.renamedFrom, "ws_mine");
  assert.match(r.name, /\(imported\)$/);
  const over = await cli(["import", file, "--overwrite", "--json"]);
  assert.equal((JSON.parse(over.out) as { id: string }).id, "ws_mine");
});

test("global --workspace targets another workspace without switching", async () => {
  await cli(["ws", "new", "Target", "--id", "ws_target", "--no-activate"]);
  const r = await cli(["--workspace", "ws_target", "run", "workspace.rename", "name=Targeted"]);
  assert.equal(r.code, 0, r.err);
  const ls = JSON.parse((await cli(["ws", "--json"])).out) as Array<{ id: string; name: string; current: boolean }>;
  assert.equal(ls.find((w) => w.id === "ws_target")!.name, "Targeted");
  assert.equal(ls.find((w) => w.id === "ws_target")!.current, false);
});

test("scenario: ls, start in a new workspace, status, hint, abandon", async () => {
  const ls = await cli(["scenario", "ls", "--platform", "meta", "--json"]);
  assert.equal(ls.code, 0, ls.err);
  const list = JSON.parse(ls.out) as Array<{ id: string; platforms: string[] }>;
  assert.ok(list.length >= 6 && list.every((s) => s.platforms.includes("meta")));
  await cli(["ws", "new", "Scenario run", "--seed", "5"]);
  const started = await cli(["scenarios", "start", list[0]!.id, "--json"]);
  assert.equal(started.code, 0, started.err);
  assert.equal((JSON.parse(started.out) as { ok: boolean }).ok, true);
  const status = await cli(["scenario", "status", "--json"]);
  assert.equal(status.code, 0, status.err);
  assert.equal((JSON.parse(status.out) as { status?: string; run?: { status: string } }).status ?? (JSON.parse(status.out) as { run: { status: string } }).run.status, "active");
  assert.equal((await cli(["scenario", "hint"])).code, 0);
  const again = await cli(["scenario", "start", list[0]!.id]);
  assert.equal(again.code, 1, "already running");
  assert.equal((await cli(["scenario", "abandon"])).code, 0);
});
