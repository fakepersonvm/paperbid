import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkspace, apply, advance, query, catalog } from "../index.ts";

test("createWorkspace is deterministic", () => {
  assert.deepEqual(createWorkspace({ seed: 5 }), createWorkspace({ seed: 5 }));
});

test("apply rejects unknown commands without mutating input", () => {
  const s = createWorkspace();
  const before = JSON.stringify(s);
  const r = apply(s, { type: "nope" });
  assert.equal(r.ok, false);
  assert.equal(r.error?.code, "unknown_command");
  assert.equal(JSON.stringify(s), before);
});

test("account.create fails for missing brand, settings.update works", () => {
  const s = createWorkspace();
  assert.equal(apply(s, { type: "account.create", payload: { platform: "meta", name: "A", brandId: "x" } }).ok, false);
  const r = apply(s, { type: "settings.update", payload: { chaosLevel: 0 } });
  assert.equal(r.ok, true);
  assert.equal(r.state.settings.chaosLevel, 0);
});

test("advance moves the clock hour by hour", () => {
  const s = advance(createWorkspace(), 30);
  assert.equal(s.now, "2026-12-01T15:00:00.000Z");
});

test("catalog lists commands with JSON schemas", () => {
  const c = catalog();
  assert.ok(c.find((e) => e.name === "account.create"));
  assert.ok(query(createWorkspace(), "workspace.summary"));
});
