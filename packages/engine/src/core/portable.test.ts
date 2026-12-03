// Portable workspaces (export envelope, import validation, re-ids, media URL stripping) and the
// apply()-level hardening every client shares (log sanitizing, control characters, input schemas).
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, catalog, createWorkspace, findReservedId, query } from "./engine.ts";
import { packState } from "./pack.ts";
import { migrateState } from "./migrate.ts";
import {
  deriveWorkspaceId,
  importedName,
  isSafeMediaUrl,
  makeExport,
  readWorkspaceExport,
  sanitizeImportedMedia,
  unwrapExport,
  workspaceStateProblems,
} from "./portable.ts";
import { SimFailure, type SimState } from "./types.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { buildScenarioWorld } from "../scenarios/build.ts";

const ws = (): SimState => createWorkspace({ seed: 3, id: "ws_portable" });

test("export envelope round-trips; bare and packed states import too", () => {
  const s = ws();
  const env = makeExport(s, "2026-11-30T12:00:00.000Z");
  assert.deepEqual(Object.keys(env), ["paperbid", "exportedAt", "state"]);
  assert.equal(env.paperbid, "workspace");
  assert.equal(unwrapExport(env), s);
  assert.equal(unwrapExport(s), s, "bare state passes through");
  const fromEnv = readWorkspaceExport(JSON.parse(JSON.stringify(env)));
  assert.equal(fromEnv.id, s.id);
  assert.notEqual(fromEnv, s, "returns a copy");
  assert.equal(readWorkspaceExport(JSON.parse(JSON.stringify(s))).id, s.id);
  assert.equal(readWorkspaceExport(JSON.parse(JSON.stringify(packState(s)))).id, s.id);
  assert.equal(readWorkspaceExport(makeExport(packState(s) as unknown as SimState, "x")).id, s.id, "envelope around a packed state");
});

test("invalid imports fail with readable problems", () => {
  assert.deepEqual(workspaceStateProblems(null), ["expected a JSON object"]);
  assert.ok(workspaceStateProblems({ schemaVersion: 4 }).includes("schemaVersion must be 1 to 3"));
  assert.ok(workspaceStateProblems({ schemaVersion: 0 }).includes("schemaVersion must be 1 to 3"));
  assert.deepEqual(workspaceStateProblems({ ...ws(), schemaVersion: 1 }), [], "schema 1 still imports (migrated on load)");
  assert.ok(workspaceStateProblems({ ...ws(), id: "bad id!" }).includes("id must be a workspace id"));
  assert.ok(workspaceStateProblems({ ...ws(), id: "x".repeat(81) }).includes("id must be a workspace id"));
  assert.deepEqual(workspaceStateProblems(ws()), []);
  assert.throws(
    () => readWorkspaceExport({ paperbid: "workspace", state: { hello: "world" } }),
    (e: unknown) => e instanceof SimFailure && e.error.code === "invalid_state" && /Not a Paperbid workspace/.test(e.error.message),
  );
  assert.throws(() => readWorkspaceExport({ format: "paperbid/packed-state@1", state: null, dict: [], rows: [] }), SimFailure);
});

test("records the UI reads directly must be objects, so a crafted import can't crash every page", () => {
  const bad = (patch: Record<string, unknown>) => workspaceStateProblems({ ...ws(), ...patch });
  // The top bar reads notifications on every page: [null] used to import, save and then crash the app on each reload.
  assert.ok(bad({ notifications: [null] }).includes("every item in notifications must be an object"));
  assert.ok(bad({ log: [1] }).includes("every item in log must be an object"));
  assert.ok(bad({ stats: ["x"] }).includes("every item in stats must be an object"));
  assert.ok(bad({ accounts: { act_1: null } }).includes("every entry in accounts must be an object"));
  assert.ok(bad({ brands: { b: [] } }).includes("every entry in brands must be an object"));
  assert.ok(bad({ counters: { n: "1" } }).includes("counters must hold numbers"));
  const s = ws();
  assert.ok(bad({ meta: { ...s.meta, campaigns: { c1: null } } }).includes("every entry in meta.campaigns must be an object"));
  assert.ok(bad({ google: { ...s.google, adGroups: { g1: 7 } } }).includes("every entry in google.adGroups must be an object"));
  assert.throws(() => readWorkspaceExport(makeExport({ ...s, notifications: [null] } as unknown as SimState, "2026-01-01T00:00:00Z")), SimFailure);
});

test("every scenario world passes import validation (a new non-map field in meta/google must be listed in NOT_ID_MAPS)", () => {
  for (const def of SCENARIOS) {
    const { state } = buildScenarioWorld(def, { id: "ws_check", name: "check", settings: ws().settings, seed: 7 });
    assert.deepEqual(workspaceStateProblems(JSON.parse(JSON.stringify(state))), [], def.id);
  }
});

test("a crafted import can't reach Object.prototype through migration or reserved ids", () => {
  const before = Object.getOwnPropertyNames(Object.prototype).join(",");
  const s = ws();
  // Migration used to write customers[acct.id].timeZone for accounts without a clockZone.
  const crafted = { ...s, accounts: { a: { id: "__proto__", platform: "google", name: "x" } } } as unknown as SimState;
  assert.ok(workspaceStateProblems(crafted).includes("accounts has a reserved id (a)"));
  assert.throws(() => readWorkspaceExport(makeExport(crafted, "2026-01-01T00:00:00Z")), SimFailure);
  assert.ok(workspaceStateProblems({ ...s, brands: JSON.parse('{"constructor":{"id":"x"}}') }).includes("brands has a reserved id (constructor)"));
  assert.ok(workspaceStateProblems({ ...s, google: { ...s.google, campaigns: JSON.parse('{"toString":{}}') } }).includes("google.campaigns has a reserved id"));
  // Even when validation is bypassed (a stored state), migration only follows own properties.
  migrateState(structuredClone(crafted));
  assert.equal(Object.getOwnPropertyNames(Object.prototype).join(","), before);
  assert.equal(({} as { timeZone?: string }).timeZone, undefined);
});

test("exports and packed states written under the old name (Paidsim) still import", () => {
  const s = ws();
  assert.equal(readWorkspaceExport({ paidsim: "workspace", exportedAt: "2026-01-01T00:00:00Z", state: s }).id, s.id);
  const packed = packState(s) as unknown as { format: string };
  const legacy = { ...packed, format: packed.format.replace(/^paperbid\//, "paidsim/") };
  assert.equal(readWorkspaceExport(legacy).id, s.id);
});

test("re-ids stay valid and at most 80 characters, without growing on repeat imports", () => {
  for (const base of ["ws_abc", "x".repeat(80), "ws_k3j9_a1b2c3", "not valid!", ""]) {
    const id = deriveWorkspaceId(base, "q8z1x2");
    assert.match(id, /^[A-Za-z0-9_-]{1,80}$/, `${base} -> ${id}`);
  }
  assert.equal(deriveWorkspaceId("x".repeat(80), "abcdef").length, 80);
  // Re-importing an imported workspace replaces the previous random suffix instead of stacking.
  assert.equal(deriveWorkspaceId(deriveWorkspaceId("ws_class", "aaaaa1"), "bbbbb2"), "ws_class_bbbbb2");
  assert.equal(importedName("Shop"), "Shop (imported)");
  assert.equal(importedName("Shop (imported)"), "Shop (imported)");
  assert.equal(importedName("n".repeat(100)).length, 100);
});

test("imported media URLs can't reach third parties", () => {
  assert.equal(isSafeMediaUrl("/brands/northloop/logo.svg"), true);
  assert.equal(isSafeMediaUrl("data:image/png;base64,AAAA"), true);
  assert.equal(isSafeMediaUrl("data:video/mp4;base64,AAAA"), true);
  assert.equal(isSafeMediaUrl("blob:https://paperbid.dev/1"), true);
  assert.equal(isSafeMediaUrl("KEYWORD"), true, "enum-like values under a src key are left alone");
  for (const bad of ["https://tracker.example/p.gif", "http://x.test/a.png", "//cdn.example/a.png", "javascript:alert(1)", "data:text/html,<b>", " https://x.test/a.png"])
    assert.equal(isSafeMediaUrl(bad), false, bad);
  const s = ws() as SimState & { meta: Record<string, unknown> };
  (s.meta as Record<string, unknown>).images = { h1: { hash: "h1", src: "https://tracker.example/1.png" }, h2: { hash: "h2", src: "/sim-media/meta/a.jpg" } };
  (s.meta as Record<string, unknown>).catalogs = { c: { products: [{ imageSrc: "https://x.test/p.jpg", additionalImages: ["https://x.test/q.jpg", "/brands/a.svg"], link: "https://shop.example/p" }] } };
  const n = sanitizeImportedMedia(s);
  assert.equal(n, 3);
  const meta = s.meta as unknown as { images: Record<string, { src: string }>; catalogs: { c: { products: Array<{ imageSrc: string; additionalImages: string[]; link: string }> } } };
  assert.equal(meta.images.h1!.src, "/brands/_generic/product.svg");
  assert.equal(meta.images.h2!.src, "/sim-media/meta/a.jpg");
  assert.equal(meta.catalogs.c.products[0]!.additionalImages[1], "/brands/a.svg");
  assert.equal(meta.catalogs.c.products[0]!.link, "https://shop.example/p", "landing page links are not media and stay");
});

test("apply() sanitizes log payloads in every client (rejected 2 MB payload logs small)", () => {
  const s = ws();
  const blob = `data:image/png;base64,${"A".repeat(2 * 1024 * 1024)}`;
  const r = apply(s, { type: "account.create", payload: { platform: "meta", name: "M", logo: blob }, actor: "user" });
  assert.equal(r.ok, false);
  const size = JSON.stringify(r.state.log.at(-1)).length;
  assert.ok(size < 2048, `log entry ${size} bytes`);
  assert.match(JSON.stringify(r.state.log.at(-1)!.payload), /<data:image\/png;base64, 1\.5 MB>|<data:image\/png;base64, 2 MB>/);
});

test("ids named after Object.prototype properties are rejected before any handler runs (no prototype pollution)", () => {
  const before = Object.getOwnPropertyNames(Object.prototype).join(",");
  for (const id of ["__proto__", "constructor", "toString", "hasOwnProperty", "prototype"]) {
    const r = apply(ws(), { type: "account.update", payload: { accountId: id, name: "PWNED" }, actor: "api" });
    assert.equal(r.ok, false, id);
    assert.equal(r.error?.code, "not_found", id);
    assert.throws(() => query(ws(), "google.merchant.product.get", { key: id }), SimFailure, id);
  }
  assert.equal(Object.getOwnPropertyNames(Object.prototype).join(","), before);
  assert.equal(({} as { name?: string }).name, undefined);
  assert.deepEqual(findReservedId({ campaignIds: ["c1", "__proto__"] }, []), ["campaignIds", "1"]);
  assert.deepEqual(findReservedId({ nested: { key: "valueOf" } }, []), ["nested", "key"]);
  // Free text may use these words: only id / key fields are checked.
  assert.equal(findReservedId({ name: "constructor", headline: "__proto__" }, []), null);
});

test("control characters are rejected with platform-shaped errors; text may keep newlines", () => {
  const s = ws();
  const bad = apply(s, { type: "workspace.rename", payload: { name: "Shop\u0007" }, actor: "user" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.code, "invalid_parameter");
  assert.equal(bad.error?.field, "name");
  const nl = apply(s, { type: "workspace.rename", payload: { name: "Two\nlines" }, actor: "api" });
  assert.equal(nl.ok, false, "names can't hold newlines");
  const ok = apply(s, { type: "workspace.rename", payload: { name: "Fine name" }, actor: "user" });
  assert.equal(ok.ok, true);
  // System actors are trusted (engine-internal).
  assert.equal(apply(s, { type: "workspace.rename", payload: { name: "Sys\u0001" }, actor: "system" }).ok, true);
});

test("catalog schemas are input schemas: fields with defaults aren't required", () => {
  const entries = catalog();
  assert.ok(entries.length > 100);
  let checked = 0;
  for (const e of entries) {
    const sch = e.inputSchema as { properties?: Record<string, { default?: unknown }>; required?: string[] };
    if (!sch.properties || !sch.required) continue;
    for (const r of sch.required) assert.equal(sch.properties[r] && "default" in sch.properties[r]!, false, `${e.name}.${r} has a default but is required`);
    checked++;
  }
  assert.ok(checked > 50);
});
