// At-rest encoding round-trips exactly, and a busy 90-day workspace stays under the 3 MB architecture target.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace } from "./engine.ts";
import { isPackedState, packState, unpackState } from "./pack.ts";
import type { SimState } from "./types.ts";
import { asFullBrand } from "../market/index.ts";

function busy(nCampaigns: number): SimState {
  let s: SimState = createWorkspace({ seed: 7 });
  const ok = <T = unknown>(type: string, payload: unknown): T => {
    const r = apply<T>(s, { type, payload, actor: "system" });
    assert.equal(r.ok, true, `${type}: ${r.error?.message}`);
    s = r.state;
    return r.data as T;
  };
  ok("settings.update", { chaosLevel: 1 });
  ok("brand.addFictional", { templateId: "northloop" });
  const brand = asFullBrand(s.brands.northloop!);
  const meta = ok<{ id: string }>("account.create", { platform: "meta", name: "M", brandId: "northloop", startingFunds: 200_000 }).id;
  const ms = s.meta.accounts[meta]!;
  const ds = ok<{ id: string }>("meta.dataset.create", { businessId: ms.businessId, name: "ds", websiteUrl: brand.website, accountIds: [meta] }).id;
  ok("meta.dataset.setupConnection", { datasetId: ds, method: "pixel" });
  ok("meta.dataset.setTrackedEvents", { datasetId: ds, events: ["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"].map((e) => ({ eventName: e, browser: true, server: false, deduplication: false, sendsValue: e === "Purchase", matchKeys: ["em", "fbp"] })) });
  const img = ok<{ hash: string }>("meta.media.uploadImage", { accountId: meta, name: "hero", src: brand.creatives.images[0]!.path, width: 1080, height: 1080, bytes: 60000 }).hash;
  const safe = (xs: Array<{ text: string; policyRisk?: boolean }>) => xs.filter((x) => !x.policyRisk).map((x) => x.text);
  const creative = { media: [{ kind: "image", id: img }], primaryTexts: [safe(brand.creatives.primaryTexts)[0]], headlines: [safe(brand.creatives.headlines)[0]], destination: { url: brand.website } };
  for (let c = 0; c < nCampaigns; c++) {
    const r = ok<{ adSetId: string }>("meta.campaign.createWithChildren", { accountId: meta, campaign: { objective: "OUTCOME_SALES", name: `Sales ${c}`, advantagePlusSetup: true, budget: { type: "DAILY", amount: 50 } }, adSet: { name: "AS", conversionEvent: { datasetId: ds, eventName: "Purchase" } }, ad: { name: "A1", creative } });
    for (let a = 0; a < 4; a++) ok("meta.ad.create", { adSetId: r.adSetId, name: `A${a}`, creative });
  }
  const g = ok<{ id: string }>("account.create", { platform: "google", name: "G", brandId: "northloop", startingFunds: 200_000 }).id;
  ok("google.tag.install", { customerId: g, method: "MANUAL" });
  s.google.customers[g]!.advertiserVerification = { status: "VERIFIED", dueAt: null, verifiedName: "Northloop" };
  ok("google.conversionAction.create", { customerId: g, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  const kws = brand.google.keywords.slice(0, 60).map((k) => k.text);
  for (let c = 0; c < nCampaigns; c++)
    ok("google.campaign.create", {
      customerId: g, type: "SEARCH", objective: "SALES", name: `S${c}`, budget: { amount: 50 }, bidding: { type: "MAXIMIZE_CONVERSIONS" },
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false },
      adGroups: [0, 1, 2].map((i) => ({ name: `AG${i}`, keywordText: kws.slice(i * 20, i * 20 + 20).join("\n"), ads: [{ type: "RESPONSIVE_SEARCH_AD", finalUrls: [brand.website], headlines: ["Northloop Outerwear", "Shop Rain Shells", "Free Returns Always", "Recycled Puffer Jackets"], descriptions: ["Weatherproof outerwear made from recycled fabrics.", "Free returns on every order."] }] })),
    });
  return s;
}

test("packState/unpackState round-trip exactly", () => {
  // States are persisted as JSON; compare with the JSON form (undefined-valued keys drop out either way).
  const s = JSON.parse(JSON.stringify(advance(busy(1), 24 * 10))) as SimState;
  const packed = JSON.parse(JSON.stringify(packState(s)));
  assert.ok(isPackedState(packed));
  assert.deepStrictEqual(unpackState(packed), s);
  assert.equal(unpackState(s), s, "an unpacked state passes through");
  // The restored state keeps simulating identically.
  assert.deepStrictEqual(JSON.parse(JSON.stringify(advance(unpackState(packed), 30))), JSON.parse(JSON.stringify(advance(s, 30))));
});

test("a busy 90-day workspace (10 Meta + 10 Google campaigns) stays under 3 MB at rest and round-trips", () => {
  // The owner's reported case: 10 campaigns per platform for 90 days measured 4.4 MB packed in format @2.
  const s = advance(busy(10), 24 * 90);
  const plainJson = JSON.stringify(s);
  const packedJson = JSON.stringify(packState(s));
  const plain = plainJson.length;
  const packed = packedJson.length;
  assert.ok(packed < 3 * 1024 * 1024, `packed ${Math.round(packed / 1024)} KB (plain ${Math.round(plain / 1024)} KB)`);
  assert.ok(packed < plain * 0.25, "packing saves at least 75%");
  assert.deepStrictEqual(unpackState(JSON.parse(packedJson)), JSON.parse(plainJson), "entity tables, keysets and brand templates restore exactly");
});

test("format @3 entity tables keep odd keys, nested arrays and template edits exactly", () => {
  const s = JSON.parse(JSON.stringify(advance(busy(1), 24 * 2))) as SimState;
  const brand = s.brands.northloop! as unknown as Record<string, unknown>;
  (brand.identity as Record<string, unknown>).tagline = "Edited tagline";
  const crit = Object.values(s.google.adGroupCriteria);
  Object.defineProperty(crit[0]!, "__proto__", { value: { odd: true }, enumerable: true, configurable: true, writable: true });
  (crit[1] as unknown as Record<string, unknown>)["dotted.key"] = { "a.b": [1, { c: null }], empty: {} };
  const packed = JSON.parse(JSON.stringify(packState(s)));
  assert.equal(packed.format, "paperbid/packed-state@3");
  assert.deepEqual(packed.state.brands.northloop.google, { $tpl: "northloop" }, "unchanged template sections are not stored");
  assert.equal(packed.state.brands.northloop.identity.tagline, "Edited tagline", "edited sections are stored as is");
  assert.deepStrictEqual(unpackState(packed), JSON.parse(JSON.stringify(s)));
  assert.equal(Object.getPrototypeOf(unpackState(packed).google.adGroupCriteria[crit[0]!.id]), Object.prototype, "a __proto__ key never changes a prototype");
});

test("saves in the older @1 row format still load", () => {
  const s = createWorkspace({ seed: 2 });
  // [date, platform, accountId, campaignId, groupId, adId, availableAt, nKeys, k, v, nSeg, metric, value, ...]
  const v1 = {
    format: "paperbid/packed-state@1",
    state: (({ stats: _s, ...rest }) => rest)(s),
    dict: ["2026-11-30", "google", "123-456-7890", "2100", "grain", "keyword", "impressions", "spend", "2026-12-01T03:00:00.000Z"],
    rows: [[0, 1, 2, 3, -1, -1, 8, 1, 4, 5, -1, 6, 12, 7, 3.5]],
  };
  assert.ok(isPackedState(v1));
  const out = unpackState(v1 as never);
  assert.deepStrictEqual(out.stats, [{ date: "2026-11-30", platform: "google", accountId: "123-456-7890", campaignId: "2100", keys: { grain: "keyword" }, metrics: { impressions: 12, spend: 3.5 }, availableAt: "2026-12-01T03:00:00.000Z" }]);
  assert.equal(packState(out).format, "paperbid/packed-state@3");
});
