// Run: node --test apps/web/src/components/shell/helpers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorkspace } from "@paperbid/engine";
import { activityLabel, collapseActivity, platformOf } from "./activity.ts";
import { rangeCaption, rangeDates } from "./ranges.ts";
import { refHref } from "./deep-link.ts";
import { activeIncidentsFor, stableRoll, uiGlitchFor, type Incident } from "./engine-compat.ts";
import { fmtSimAgo, simDayNumber } from "./format.ts";

test("activity labels read like a history", () => {
  assert.equal(activityLabel({ type: "meta.campaign.create", payload: { name: "Prospecting" } }), 'Created campaign "Prospecting"');
  assert.equal(activityLabel({ type: "google.adGroup.pause", payload: {} }), "Paused ad group");
  assert.equal(activityLabel({ type: "account.addFunds", payload: { amount: 1500 } }), "Added $1,500 in paper money");
  assert.equal(platformOf("google.keyword.add"), "google");
  assert.equal(platformOf("account.create"), "system");
});

test("deep links mirror platform URL shapes", () => {
  assert.equal(
    refHref("meta", { kind: "adset", id: "120200000000000001" }, "act_123"),
    "/meta/adsmanager/manage/adsets?act=123&selected_adset_ids=120200000000000001",
  );
  assert.equal(refHref("google", { kind: "ad_group", id: "555" }), "/google/aw/adgroups?adGroupId=555");
  assert.equal(refHref("system"), "/home");
});

test("incidents filter by sim time and platform; glitches respect chaos level", () => {
  const s = createWorkspace({ seed: 3 });
  const inc: Incident = {
    id: "inc_1",
    kind: "ui_stale_data",
    platform: "meta",
    startsAt: s.now,
    endsAt: new Date(new Date(s.now).getTime() + 3_600_000).toISOString(),
    title: "Delayed",
    message: "Some numbers may be delayed.",
  };
  s.chaos = { ...s.chaos, incidents: [inc] } as typeof s.chaos;
  assert.equal(activeIncidentsFor(s, "meta").length, 1);
  assert.equal(activeIncidentsFor(s, "google").length, 0);
  // Deterministic across calls.
  assert.deepEqual(uiGlitchFor(s, "meta.campaigns.table", "k"), uiGlitchFor(s, "meta.campaigns.table", "k"));
  s.settings.chaosLevel = 0;
  assert.equal(uiGlitchFor(s, "meta.campaigns.table", "k"), null);
  const r = stableRoll("a", "b");
  assert.ok(r >= 0 && r < 1);
});

test("sim time helpers", () => {
  assert.equal(simDayNumber("2026-11-30T09:00:00.000Z", "2026-12-02T01:00:00.000Z"), 3);
  assert.equal(fmtSimAgo("2026-11-30T09:00:00.000Z", "2026-11-30T12:00:00.000Z"), "3 hours ago");
});

test("explicit activity labels for commands with odd names; identical entries collapse", () => {
  assert.equal(
    activityLabel({ type: "meta.campaign.createWithChildren", payload: { accountId: "act_1", campaign: { name: "Spring sale" } } }),
    'Created campaign "Spring sale" with ad set and ad',
  );
  const state = { meta: { datasets: { "123": { name: "Acme dataset" } } } } as never;
  assert.equal(activityLabel({ type: "meta.dataset.setupConnection", payload: { datasetId: "123", method: "pixel" } }, state), 'Connected Meta Pixel to dataset "Acme dataset"');
  assert.equal(activityLabel({ type: "meta.dataset.setupConnection", payload: { datasetId: "123", method: "conversions_api" } }, state), 'Connected Conversions API to dataset "Acme dataset"');
  assert.match(activityLabel({ type: "meta.dataset.setTrackedEvents", payload: { datasetId: "123", events: [{}, {}] } }, state), /^Updated tracked events \(2 events\)/);
  assert.equal(activityLabel({ type: "meta.media.uploadImage", payload: { name: "hero.jpg" } }), 'Uploaded image "hero.jpg"');
  const items = collapseActivity([
    { type: "meta.media.uploadImage", payload: { name: "a" }, ok: true },
    { type: "meta.media.uploadImage", payload: { name: "a" }, ok: true },
    { type: "meta.media.uploadImage", payload: { name: "b" }, ok: true },
  ]);
  assert.deepEqual(
    items.map((i) => [i.label, i.count]),
    [
      ['Uploaded image "a"', 2],
      ['Uploaded image "b"', 1],
    ],
  );
});

test("home date presets exclude today like Ads Manager and Google Ads", () => {
  const s = { startedAt: "2026-11-01T09:00:00.000Z", now: "2026-12-07T15:00:00.000Z" };
  assert.deepEqual(rangeDates(s, "7d"), { from: "2026-11-30", to: "2026-12-06" });
  assert.deepEqual(rangeDates(s, "30d"), { from: "2026-11-07", to: "2026-12-06" });
  assert.deepEqual(rangeDates(s, "today"), { from: "2026-12-07", to: "2026-12-07" });
  assert.deepEqual(rangeDates(s, "all"), { from: "2026-11-01", to: "2026-12-07" });
  assert.equal(rangeCaption("2026-11-30", "2026-12-06"), "Nov 30 - Dec 6");
  // Day 1: no complete day yet.
  const d1 = rangeDates({ startedAt: "2026-11-30T09:00:00.000Z", now: "2026-11-30T12:00:00.000Z" }, "7d");
  assert.ok(d1.from > d1.to);
  assert.equal(rangeCaption(d1.from, d1.to), "No complete days yet");
});
