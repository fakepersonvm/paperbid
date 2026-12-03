// OWNER: meta ui-create. Test events > Server events against the real engine.
// Run: node --test apps/web/src/lib/meta/create/capi.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, type SimState } from "@paperbid/engine";
import { capiTestPayload, parseCapiPayload } from "./capi.ts";

function setup() {
  let s: SimState = createWorkspace({ seed: 9 });
  const run = (type: string, payload: unknown) => {
    const r = apply<Record<string, unknown>>(s, { type, payload, actor: "user" });
    if (r.ok) s = r.state;
    return r;
  };
  const b = run("brand.addFictional", { templateId: "northloop" });
  const a = run("account.create", { platform: "meta", name: "Northloop US", brandId: b.data!.id });
  s = advance(s, 1);
  const accountId = a.data!.id as string;
  const ds = run("meta.dataset.create", { businessId: s.meta.accounts[accountId]!.businessId, name: "Northloop dataset", websiteUrl: "https://northloop.example", accountIds: [accountId] });
  assert.ok(ds.ok, ds.error?.message);
  const datasetId = (ds.data as { id: string }).id;
  assert.ok(run("meta.dataset.testEvents.start", { datasetId }).ok);
  return { get s() { return s; }, run, datasetId };
}

test("Server events: the prefilled Conversions API payload is accepted and lands in Test events", () => {
  const w = setup();
  const code = w.s.meta.datasets[w.datasetId]!.testEvents.testEventCode!;
  const text = JSON.stringify(capiTestPayload({ eventName: "Purchase", url: "https://northloop.example/thanks", value: 49.99, eventId: "order_1001", testEventCode: code, now: w.s.now }), null, 2);
  const parsed = parseCapiPayload(text);
  assert.ok(parsed.ok);
  const r = w.run("meta.dataset.sendEvents", { datasetId: w.datasetId, data: parsed.data, testEventCode: parsed.testEventCode });
  assert.ok(r.ok, r.error?.message);
  assert.equal((r.data as { events_received: number }).events_received, 1);
  const got = w.s.meta.datasets[w.datasetId]!.testEvents.received[0]!;
  assert.equal(got.eventName, "Purchase");
  assert.equal(got.source, "server");
});

test("Server events: Graph-style errors for a bad payload (JSON, missing data, stale event, wrong code)", () => {
  const w = setup();
  assert.match((parseCapiPayload("{") as { message: string }).message, /valid JSON/);
  assert.match((parseCapiPayload('{"data":[]}') as { message: string }).message, /data is required/);
  const old = capiTestPayload({ eventName: "Purchase", url: "https://northloop.example", value: 10, eventId: "", testEventCode: null, now: new Date(Date.parse(w.s.now) - 9 * 86_400_000).toISOString() });
  const r = w.run("meta.dataset.sendEvents", { datasetId: w.datasetId, data: (old as { data: unknown[] }).data });
  assert.equal(r.ok, false);
  assert.equal(r.error?.field, "data.0.event_time");
  const wrong = w.run("meta.dataset.sendEvents", { datasetId: w.datasetId, data: (old as { data: unknown[] }).data, testEventCode: "TEST00000" });
  assert.equal(wrong.ok, false);
  assert.match(wrong.error!.message, /test_event_code/);
});
