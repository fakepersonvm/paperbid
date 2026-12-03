// Schema 2 -> 3: retired brand template ids (market/brands/index.ts LEGACY_TEMPLATE_IDS) still load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, createWorkspace } from "./engine.ts";
import { migrateState, SCHEMA_VERSION, type MigrationReport } from "./migrate.ts";
import { packState, unpackState } from "./pack.ts";
import { FICTIONAL_BRANDS, LEGACY_TEMPLATE_IDS } from "../market/brands/index.ts";
import type { SimState } from "./types.ts";

/** A workspace with the dustwren-cleaning brand and a Google account, saved as a schema 2 build would have saved it. */
function legacyWorkspace(): { state: SimState; json: string } {
  let s = createWorkspace({ seed: 3 });
  let r = apply(s, { type: "brand.addFictional", payload: { templateId: "dustwren-cleaning" } });
  assert.ok(r.ok, JSON.stringify(r.error));
  s = r.state;
  r = apply(s, { type: "account.create", payload: { platform: "google", name: "Cleaning", brandId: "dustwren-cleaning", startingFunds: 5000 } });
  assert.ok(r.ok, JSON.stringify(r.error));
  // Before the rename every id, path and asset id carried the old template id.
  const json = JSON.stringify({ ...r.state, schemaVersion: 2 }).replaceAll("dustwren-cleaning", "tidy-nest");
  return { state: JSON.parse(json) as SimState, json };
}

const tpl = FICTIONAL_BRANDS.find((b) => b.id === "dustwren-cleaning")!;

test("LEGACY_TEMPLATE_IDS point at existing templates", () => {
  for (const cur of Object.values(LEGACY_TEMPLATE_IDS)) assert.ok(FICTIONAL_BRANDS.some((b) => b.id === cur), cur);
});

test("brand.addFictional accepts a retired template id and keeps it as the default brand id", () => {
  const r = apply(createWorkspace({ seed: 3 }), { type: "brand.addFictional", payload: { templateId: "tidy-nest" } });
  assert.ok(r.ok, JSON.stringify(r.error));
  const b = r.state.brands["tidy-nest"]!;
  assert.equal(b.templateId, "dustwren-cleaning");
  assert.equal(b.name, "Dustwren Cleaning");
  assert.ok(!JSON.stringify(b).includes("/brands/tidy-nest/"));
});

test("schema 2 -> 3: plain save with a retired template id is renamed, brand id and accounts untouched, idempotent", () => {
  const { state } = legacyWorkspace();
  const report: MigrationReport = { from: 0, to: 0, utcAccounts: [], templateBrands: [] };
  const m = migrateState(state, report);
  assert.deepEqual(report, { from: 2, to: SCHEMA_VERSION, utcAccounts: [], templateBrands: ["tidy-nest"] });
  const b = m.brands["tidy-nest"]!;
  assert.ok(b, "the learner's brand id stays");
  assert.equal(b.templateId, "dustwren-cleaning");
  assert.equal(b.identity?.logo, "/brands/dustwren-cleaning/logo.svg");
  assert.deepEqual(b.creatives!.images.map((i) => [i.id, i.path]), tpl.creatives!.images.map((i) => [i.id, i.path]));
  assert.deepEqual(b.catalog!.map((p) => [p.image, p.gtin]), tpl.catalog!.map((p) => [p.image, p.gtin]), "same art and GTINs as the template");
  assert.ok(Object.values(m.accounts).every((a) => a.brandId === "tidy-nest"));
  const out = JSON.stringify(m);
  assert.ok(!out.includes("/brands/tidy-nest/"), "no retired art path left");
  for (const img of tpl.creatives!.images) assert.ok(!out.includes(`"${img.id.replace("dustwren-cleaning", "tidy-nest")}"`), img.id);
  const again: MigrationReport = { from: 0, to: 0, utcAccounts: [], templateBrands: [] };
  assert.equal(JSON.stringify(migrateState(m, again)), out);
  assert.deepEqual(again.templateBrands, []);
});

test("schema 2 -> 3: packed save with {$tpl: retired id} sections unpacks from the renamed template", () => {
  let s = createWorkspace({ seed: 3 });
  s = apply(s, { type: "brand.addFictional", payload: { templateId: "dustwren-cleaning" } }).state;
  const packed = JSON.parse(JSON.stringify(packState({ ...s, schemaVersion: 2 } as SimState)).replaceAll("dustwren-cleaning", "tidy-nest"));
  assert.ok(JSON.stringify(packed).includes('{"$tpl":"tidy-nest"}'), "fixture stores template sections by the retired id");
  const loaded = unpackState(packed);
  assert.equal(loaded.schemaVersion, SCHEMA_VERSION);
  const b = loaded.brands["tidy-nest"]!;
  assert.equal(b.templateId, "dustwren-cleaning");
  assert.equal(b.identity?.logo, "/brands/dustwren-cleaning/logo.svg");
  assert.ok(!JSON.stringify(loaded).includes("/brands/tidy-nest/"));
  // And it packs back to the current template id.
  assert.ok(JSON.stringify(packState(loaded)).includes('{"$tpl":"dustwren-cleaning"}'));
});

test("schema 3 saves without retired templates are untouched", () => {
  let s = createWorkspace({ seed: 3 });
  s = apply(s, { type: "brand.addFictional", payload: { templateId: "northloop" } }).state;
  const before = JSON.stringify(s);
  const report: MigrationReport = { from: 0, to: 0, utcAccounts: [], templateBrands: [] };
  assert.equal(JSON.stringify(migrateState(s, report)), before);
  assert.deepEqual(report.templateBrands, []);
});

test("schema 2 -> 3: every retired template id migrates to its replacement's art, asset ids and GTINs", () => {
  for (const [old, cur] of Object.entries(LEGACY_TEMPLATE_IDS)) {
    const t = FICTIONAL_BRANDS.find((b) => b.id === cur)!;
    let s = createWorkspace({ seed: 3 });
    s = apply(s, { type: "brand.addFictional", payload: { templateId: cur } }).state;
    const saved = JSON.parse(JSON.stringify({ ...s, schemaVersion: 2 }).replaceAll(cur, old)) as SimState;
    const report: MigrationReport = { from: 0, to: 0, utcAccounts: [], templateBrands: [] };
    const b = migrateState(saved, report).brands[old]!;
    assert.deepEqual(report.templateBrands, [old], old);
    assert.equal(b.templateId, cur);
    assert.deepEqual(b.creatives!.images.map((i) => [i.id, i.path]), t.creatives!.images.map((i) => [i.id, i.path]), old);
    assert.deepEqual(b.catalog!.map((p) => [p.image, p.gtin]), t.catalog!.map((p) => [p.image, p.gtin]), old);
    assert.ok(!JSON.stringify(saved).includes(`/brands/${old}/`), old);
  }
});
