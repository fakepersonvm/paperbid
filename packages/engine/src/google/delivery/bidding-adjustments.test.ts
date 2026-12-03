// OWNER: google-features. Smart Bidding uses seasonality adjustments (higher predicted conversion rate during a sale)
// and data exclusions (ignores a conversion tracking outage in its CPA / ROAS feedback).
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { addSearchCampaign, workspaceWithGoogle } from "./fixtures.ts";
import { campaignRt } from "./util.ts";
import { accountDate, accountHour } from "../../core/clock.ts";
import { excludedShare, seasonalityModifiers, usesSeasonality } from "./bidding-adjustments.ts";

const days = (s: SimState, id: string, n: number) => campaignRt(s, id).hist.slice(-n);
const sum = (h: ReturnType<typeof days>, i: number) => h.reduce((a, d) => a + (d[i] as number), 0);
const isoDay = (s: SimState, plus: number) => new Date(Date.parse(s.now) + plus * 86_400_000).toISOString().slice(0, 10);

/** A Target CPA campaign at its historical CPA with a budget far above what it spends. */
function tcpaWorld(seed: number) {
  const { state, customerId } = workspaceWithGoogle({ seed, brand: "northloop" });
  const r = addSearchCampaign(state, customerId, { budget: 2000, bidding: "MAXIMIZE_CONVERSIONS", partners: false, keywords: [{ text: "rain jacket", matchType: "EXACT" }, { text: "puffer jacket", matchType: "EXACT" }] });
  let s = advance(state, 24 * 21);
  const h = days(s, r.campaignId, 14);
  const cpa = sum(h, 1) / Math.max(1, sum(h, 4));
  s.google.campaigns[r.campaignId]!.bidding = { ...s.google.campaigns[r.campaignId]!.bidding, type: "TARGET_CPA", targetCpa: Math.round(cpa * 100) / 100 };
  s = advance(s, 24 * 10);
  return { s, customerId, campaignId: r.campaignId };
}

for (const seed of [71, 72]) {
  test(`seasonality adjustment +100% raises Target CPA bids and spend during the event, then ends (seed ${seed})`, () => {
    const { s, customerId, campaignId } = tcpaWorld(seed);
    const r = apply(s, { type: "google.seasonalityAdjustment.create", payload: { customerId, name: "Flash sale", scope: "CAMPAIGN", campaignIds: [campaignId], start: isoDay(s, 0), end: isoDay(s, 2), conversionRateModifier: 2 } });
    assert.ok(r.ok, JSON.stringify(r.error));
    const c = r.state.google.campaigns[campaignId]!;
    assert.ok(usesSeasonality(c));
    assert.equal(seasonalityModifiers(r.state, c, r.state.now)?.MOBILE, 2);
    const control = advance(s, 24 * 3);
    const adjusted = advance(r.state, 24 * 3);
    const cs = sum(days(control, campaignId, 3), 1);
    const as = sum(days(adjusted, campaignId, 3), 1);
    assert.ok(as > cs * 1.15, `spend during the adjustment $${as.toFixed(0)} vs $${cs.toFixed(0)} without`);
    // After the window the modifier no longer applies.
    assert.equal(seasonalityModifiers(adjusted, adjusted.google.campaigns[campaignId]!, adjusted.now), undefined);
  });
}

test("data exclusion: a tracking outage doesn't drag Target CPA bids down when it is excluded", () => {
  const { s, customerId, campaignId } = tcpaWorld(71);
  // Simulate a 4-day conversion tracking outage in the history Smart Bidding learns from.
  const outage = (x: SimState) => {
    const y = structuredClone(x);
    for (const d of campaignRt(y, campaignId).hist.slice(-4)) d[4] = 0;
    return y;
  };
  const broken = outage(s);
  const outageDays = days(broken, campaignId, 4).map((d) => d[0]);
  const ex = apply(broken, { type: "google.dataExclusion.create", payload: { customerId, name: "Tag outage", scope: "CHANNEL", channelTypes: ["SEARCH"], start: outageDays[0], end: outageDays[3] } });
  assert.ok(ex.ok, JSON.stringify(ex.error));
  const c = ex.state.google.campaigns[campaignId]!;
  assert.equal(excludedShare(ex.state, c, outageDays[1]!), 1);
  assert.equal(excludedShare(ex.state, c, isoDay(ex.state, 1)), 0);
  const tkBefore = campaignRt(broken, campaignId).tk ?? 1;
  const noEx = advance(broken, 24);
  const withEx = advance(ex.state, 24);
  const tkNo = campaignRt(noEx, campaignId).tk ?? 1;
  const tkEx = campaignRt(withEx, campaignId).tk ?? 1;
  assert.ok(tkNo < tkBefore, `without an exclusion the outage lowers bids (${tkBefore} -> ${tkNo})`);
  assert.ok(tkEx > tkNo, `with the exclusion bids stay higher (${tkEx} vs ${tkNo})`);
});

test("device-scoped exclusions remove only that device's share of the day", () => {
  const { s, customerId, campaignId } = tcpaWorld(72);
  const day = days(s, campaignId, 1)[0]![0];
  const ex = apply(s, { type: "google.dataExclusion.create", payload: { customerId, name: "Mobile app tag bug", scope: "CAMPAIGN", campaignIds: [campaignId], devices: ["MOBILE"], start: `${day} 00:00`, end: `${day} 12:00` } });
  assert.ok(ex.ok, JSON.stringify(ex.error));
  const share = excludedShare(ex.state, ex.state.google.campaigns[campaignId]!, day, { MOBILE: 0.6, DESKTOP: 0.3, TABLET: 0.1 });
  assert.ok(Math.abs(share - 0.3) < 1e-9, `half a day of 60% mobile traffic = 30% (${share})`);
});

test("seasonality windows are UTC instants: a Chicago account's adjustment applies in its local hours, not shifted by the offset", () => {
  const { state, customerId } = workspaceWithGoogle({ seed: 73, brand: "northloop", timezone: "America/Chicago", funds: 2_000_000 });
  const r0 = addSearchCampaign(state, customerId, { budget: 5000, bidding: "MAXIMIZE_CONVERSIONS", partners: false, keywords: [{ text: "rain jacket", matchType: "EXACT" }, { text: "puffer jacket", matchType: "EXACT" }] });
  let s = advance(state, 24 * 21);
  const h = days(s, r0.campaignId, 14);
  const cpa = sum(h, 1) / Math.max(1, sum(h, 4));
  s.google.campaigns[r0.campaignId]!.bidding = { ...s.google.campaigns[r0.campaignId]!.bidding, type: "TARGET_CPA", targetCpa: Math.round(cpa * 100) / 100 };
  s = advance(s, 24 * 3);
  while (accountHour(s, customerId) !== 8) s = advance(s, 1);
  const today = accountDate(s, customerId);
  const r = apply(s, { type: "google.seasonalityAdjustment.create", payload: { customerId, name: "Morning sale", scope: "CAMPAIGN", campaignIds: [r0.campaignId], start: `${today} 08:00`, end: `${today} 14:00`, conversionRateModifier: 2 } });
  assert.ok(r.ok, JSON.stringify(r.error));
  const adj = Object.values(r.state.google.biddingAdjustments ?? {}).at(-1)!;
  assert.equal(Date.parse(adj.start), Date.parse(s.now), "08:00 Chicago is stored as the UTC instant");
  const spent = (x: SimState) => x.accounts[customerId]!.amountSpent;
  const control = advance(s, 6);
  const adjusted = advance(r.state, 6);
  const dc = spent(control) - spent(s);
  const da = spent(adjusted) - spent(s);
  // Before the fix the window was checked against a fake UTC time built from the local hour, so 08:00-14:00 local
  // read as 08:00Z-14:00Z, before the stored 14:00Z start, and the adjustment did nothing during its own hours.
  assert.ok(da > dc * 1.1, `08:00-14:00 local: $${da.toFixed(2)} with the adjustment vs $${dc.toFixed(2)} without`);
});
