import { test } from "node:test";
import assert from "node:assert/strict";
import { world, withDataset, liveTraffic } from "./test-helpers.ts";
import { advance } from "../../core/engine.ts";

test("meta.creative.create makes a reusable ad creative; meta.ad.create {creativeId} uses it", () => {
  const w = world();
  const img = w.image();
  const c = w.ok<{ id: string; name: string }>("meta.creative.create", { accountId: w.accountId, name: "Jacket hero", creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Warm jackets"], headlines: ["Shop now"], destination: { url: "https://northloop.example.com/jackets" } } }, "api");
  assert.match(c.id, /^\d{18}$/);
  const cr = w.s.meta.creatives[c.id]!;
  assert.equal(cr.spec.format, "SINGLE_IMAGE");
  assert.deepEqual(cr.adIds, []);
  assert.equal(cr.identity.pageId, w.pageId);
  assert.equal(w.q<{ total: number }>("meta.creatives.list", { accountId: w.accountId, unusedOnly: true }).total, 1);

  const t = liveTraffic(w);
  const ad = w.ok<{ id: string }>("meta.ad.create", { adSetId: t.adSetId, name: "From creative", creativeId: c.id }, "api");
  const a = w.s.meta.ads[ad.id]!;
  assert.equal(a.creativeId, c.id, "published ad keeps the creative it was created from");
  assert.deepEqual(w.s.meta.creatives[c.id]!.adIds, [ad.id]);
  assert.equal(a.creative.primaryTexts[0], "Warm jackets");
  assert.equal(w.q<{ inUse: boolean }>("meta.creative.get", { creativeId: c.id }).inUse, true);

  assert.equal(w.bad("meta.ad.create", { adSetId: t.adSetId, creativeId: c.id, creative: { primaryTexts: ["x"] } }, "api").field, "creativeId");
  assert.equal(w.bad("meta.ad.create", { adSetId: t.adSetId, creativeId: "120200000000000000" }, "api").field, "creativeId");
  assert.equal(w.bad("meta.creative.create", { accountId: w.accountId, creative: { media: [{ kind: "image", id: "0".repeat(32) }] } }, "api").field, "creative.media.0");
});

test("meta.dataset.sendEvents: Conversions API ingestion with Graph-style validation", () => {
  const w = world();
  const ds = withDataset(w);
  const t = Math.floor(Date.parse(w.s.now) / 1000);
  const ev = (over: Record<string, unknown> = {}) => ({ event_name: "Purchase", event_time: t - 60, action_source: "website", event_source_url: "https://shop.example.com/thanks", event_id: "ord-1", user_data: { em: "a".repeat(64), client_user_agent: "Mozilla/5.0" }, custom_data: { value: 120, currency: "USD" }, ...over });
  const r = w.ok<{ events_received: number; messages: string[]; fbtrace_id: string }>("meta.dataset.sendEvents", { datasetId: ds, data: [ev(), ev({ event_id: "ord-2", custom_data: { value: 80, currency: "USD" } })] }, "api");
  assert.equal(r.events_received, 2);
  assert.deepEqual(r.messages, []);
  const row = w.s.meta.datasets[ds]!.eventStats.find((x) => x.eventName === "Purchase")!;
  assert.equal(row.server, 2);
  assert.equal(row.deduplicated, 2, "event_id + browser tracking dedups with the Pixel");
  assert.equal(row.value, 200);
  assert.equal(w.s.meta.datasets[ds]!.lastReceivedAt, w.s.now);

  // One stale event rejects the whole request.
  const before = w.s.meta.datasets[ds]!.eventStats.find((x) => x.eventName === "Purchase")!.server;
  const stale = w.bad("meta.dataset.sendEvents", { datasetId: ds, data: [ev(), ev({ event_time: t - 8 * 86_400 })] }, "api");
  assert.match(stale.message, /more than 7 days/);
  assert.equal(stale.field, "data.1.event_time");
  assert.equal(w.s.meta.datasets[ds]!.eventStats.find((x) => x.eventName === "Purchase")!.server, before);
  assert.match(w.bad("meta.dataset.sendEvents", { datasetId: ds, data: [ev({ user_data: { client_user_agent: "x" } })] }, "api").message, /customer information/);
  assert.match(w.bad("meta.dataset.sendEvents", { datasetId: ds, data: [ev({ event_source_url: undefined })] }, "api").message, /event_source_url/);
  // physical_store allows 62 days; untracked events come back as a message.
  const off = w.ok<{ messages: string[] }>("meta.dataset.sendEvents", { datasetId: ds, data: [{ event_name: "Lead", event_time: t - 30 * 86_400, action_source: "physical_store", user_data: { ph: "b".repeat(64) } }] }, "api");
  assert.ok(off.messages.some((m) => /Lead isn't set up/.test(m)));
  // test_event_code routes to the Test events tool.
  const { testEventCode } = w.ok<{ testEventCode: string }>("meta.dataset.testEvents.start", { datasetId: ds });
  assert.equal(w.bad("meta.dataset.sendEvents", { datasetId: ds, data: [ev()], testEventCode: "TEST00000" }, "api").field, "testEventCode");
  w.ok("meta.dataset.sendEvents", { datasetId: ds, data: [ev({ event_id: "ord-3" })], testEventCode }, "api");
  assert.equal(w.s.meta.datasets[ds]!.testEvents.received[0]!.source, "server");
  // Test events stay in the tool for 24 hours (Help Center 2040882565969969).
  w.ok("meta.dataset.testEvents.stop", { datasetId: ds });
  w.s = advance(w.s, 23);
  assert.ok(w.s.meta.datasets[ds]!.testEvents.received.some((e) => e.id && e.source === "server"), "still there after 23 hours");
  w.s = advance(w.s, 2);
  assert.equal(w.s.meta.datasets[ds]!.testEvents.received.length, 0, "gone after 24 hours");
});

test("lead retrieval: meta.lead.get and meta.form.leads return Marketing API field_data", () => {
  const w = world("scrivlane-academy");
  const f = w.ok<{ id: string }>("meta.leadForm.create", { pageId: w.pageId, accountId: w.accountId });
  w.ok("meta.leadForm.update", { formId: f.id, changes: { name: "Webinar", questions: [{ kind: "prefill", prefillType: "EMAIL" }, { kind: "custom", customType: "SHORT_ANSWER", label: "What's your goal?" }] } });
  const q = w.s.meta.leadForms[f.id]!.questions;
  w.s.meta.leads["2210000000000001"] = { id: "2210000000000001", formId: f.id, pageId: w.pageId, campaignId: null, adSetId: null, adId: null, createdAt: w.s.now, platform: "ig", isOrganic: false, answers: { [q[0]!.id]: "jo@example.com", [q[1]!.id]: "New job" }, stage: "new", quality: 0.5, notes: [] };
  const lead = w.q<{ id: string; form_id: string; platform: string; field_data: { name: string; values: string[] }[]; quality?: number }>("meta.lead.get", { leadId: "2210000000000001" });
  assert.equal(lead.form_id, f.id);
  assert.deepEqual(lead.field_data.map((x) => [x.name, x.values[0]]), [["email", "jo@example.com"], ["what_s_your_goal", "New job"]]);
  assert.equal((lead as { quality?: number }).quality, undefined, "hidden quality never exposed");
  const list = w.q<{ total: number; data: { id: string }[] }>("meta.form.leads", { formId: f.id });
  assert.equal(list.total, 1);
  assert.equal(list.data[0]!.id, "2210000000000001");
});

test("lead retrieval only serves leads from the last 90 days", () => {
  const w = world("scrivlane-academy");
  const f = w.ok<{ id: string }>("meta.leadForm.create", { pageId: w.pageId, accountId: w.accountId });
  const base = { formId: f.id, pageId: w.pageId, campaignId: null, adSetId: null, adId: null, platform: "fb" as const, isOrganic: false, answers: {}, stage: "new" as const, quality: 0.5, notes: [] };
  const daysAgo = (d: number) => new Date(Date.parse(w.s.now) - d * 86_400_000).toISOString();
  w.s.meta.leads["2210000000000002"] = { ...base, id: "2210000000000002", createdAt: daysAgo(89) };
  w.s.meta.leads["2210000000000003"] = { ...base, id: "2210000000000003", createdAt: daysAgo(91) };
  const list = w.q<{ total: number; data: { id: string }[] }>("meta.form.leads", { formId: f.id });
  assert.deepEqual(list.data.map((l) => l.id), ["2210000000000002"]);
  assert.equal(w.q<{ id: string }>("meta.lead.get", { leadId: "2210000000000002" }).id, "2210000000000002");
  assert.throws(() => w.q("meta.lead.get", { leadId: "2210000000000003" }));
});

test("meta.ad.reviewOutcome: cited policies for API/MCP users, coaching hint only with coaching on", () => {
  const w = world();
  const r = w.ok<{ adId: string }>("meta.campaign.createWithChildren", { accountId: w.accountId, asDraft: true, campaign: { objective: "OUTCOME_TRAFFIC" }, adSet: { budget: { type: "DAILY", amount: 20 } }, ad: { name: "Ad" } });
  assert.equal(w.q("meta.ad.reviewOutcome", { adId: r.adId }), null, "no review yet");
  // A clean ad rejected for personal attributes: a review mistake.
  const ad = w.s.meta.ads[r.adId]!;
  ad.creative.primaryTexts = ["Warm jackets for cold mornings."];
  ad.creative.headlines = ["Shop outerwear"];
  const reasons = [{ policy: "meta.personal_attributes", title: "Personal attributes", message: "Ads must not assert or imply personal attributes." }];
  ad.review = { status: "REJECTED", submittedAt: w.s.now, completesAt: w.s.now, decision: { status: "REJECTED", reasons }, reviewedAt: w.s.now, reasons, appeal: null, reviewCount: 1 };
  type Out = { status: string; appealable: boolean; findings: Array<{ policyName: string; helpUrl: string; coachingHint?: string; falsePositive?: boolean }> };
  w.s.settings.coaching = true;
  const on = w.q<Out>("meta.ad.reviewOutcome", { adId: r.adId });
  assert.equal(on.status, "REJECTED");
  assert.ok(on.appealable);
  assert.ok(on.findings[0]!.policyName && on.findings[0]!.helpUrl.startsWith("https://"));
  assert.match(on.findings.find((f) => f.coachingHint)!.coachingHint!, /Request review/);
  assert.ok(on.findings.every((f) => f.falsePositive === undefined), "the hidden truth isn't exposed");
  w.s.settings.coaching = false;
  assert.ok(w.q<Out>("meta.ad.reviewOutcome", { adId: r.adId }).findings.every((f) => !f.coachingHint));
});
