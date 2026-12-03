// OWNER: meta ui-create. Integration test: drives the engine with the exact payloads the creation UI
// sends (Create campaign dialog, draft autosave, media library, Events Manager connect flow, publish)
// and checks the UI's pure helpers (validation mirror, estimates adapters, payload hygiene).
// Run: node --test apps/web/src/lib/meta/create/flow.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, createWorkspace, advance, type SimState } from "@paperbid/engine";
import { withDraft, CREATIVE_ENHANCEMENTS } from "./engine.ts";
import { sanitizeChanges } from "./payloads.ts";
import { normalizeField, errorFor, addError, sectionForField } from "./errors.ts";
import { estimateAudience, estimateDailyResults, resultLabelFor } from "./estimates.ts";
import { treeIds, validateEntities, validateEntitiesLocal } from "./validate.ts";
import { isValidUrl, domainOf } from "./format.ts";

function setup() {
  let s: SimState = createWorkspace({ seed: 42 });
  const run = (type: string, payload: unknown) => {
    const r = apply<Record<string, unknown>>(s, { type, payload, actor: "user" });
    s = r.state;
    return r;
  };
  const b = run("brand.addFictional", { templateId: "northloop" });
  assert.ok(b.ok, b.error?.message);
  const a = run("account.create", { platform: "meta", name: "Northloop US", brandId: b.data!.id });
  assert.ok(a.ok, a.error?.message);
  s = advance(s, 1);
  return { get s() { return s; }, run, accountId: a.data!.id as string };
}

/** The Create campaign dialog's payload (create-campaign-dialog.tsx). */
function dialogPayload(accountId: string, objective: string, advantage: boolean) {
  const label = objective === "OUTCOME_SALES" ? "Sales" : objective === "OUTCOME_TRAFFIC" ? "Traffic" : "Leads";
  return {
    accountId,
    asDraft: true,
    campaign: {
      name: `New ${label} Campaign`,
      objective,
      buyingType: "AUCTION",
      specialAdCategories: [],
      specialAdCategoryCountries: [],
      advantagePlusSetup: advantage,
      advantageCampaignBudget: advantage,
      ...(advantage ? { budget: { type: "DAILY", amount: 20 }, bidStrategy: "LOWEST_COST_WITHOUT_CAP" } : {}),
      status: "ACTIVE",
    },
    adSet: { name: `New ${label} Ad Set`, ...(advantage ? {} : { budget: { type: "DAILY", amount: 20 } }) },
    ad: { name: `New ${label} Ad` },
  };
}

test("pure helpers", () => {
  assert.equal(normalizeField("changes.budget.amount"), "budget.amount");
  assert.equal(normalizeField("adSet.audience.locations"), "audience.locations");
  assert.equal(normalizeField("creative.primaryTexts[2]"), "creative.primaryTexts.2");
  const m = addError({}, { field: "changes.audience.locations", message: "(#100) Add a location to your audience." });
  assert.equal(errorFor(m, "audience"), "Add a location to your audience.");
  assert.equal(sectionForField("adset", "audience.ageMin"), "audience");
  assert.equal(sectionForField("ad", "creative.destination.url"), "destination");
  assert.ok(isValidUrl("https://northloop.example/x"));
  assert.ok(!isValidUrl("northloop"));
  assert.equal(domainOf("https://www.northloop.example/a"), "northloop.example");
  const sc = sanitizeChanges("ad", { creative: { enhancements: { add_overlays: true }, placementCustomizations: {} } }) as { creative: { enhancements: Record<string, boolean>; placementCustomizations?: unknown } };
  assert.equal(Object.keys(sc.creative.enhancements).length, CREATIVE_ENHANCEMENTS.length);
  assert.equal(sc.creative.enhancements.add_overlays, true);
  assert.equal(sc.creative.enhancements.music, false);
  assert.ok(!("placementCustomizations" in sc.creative));
  assert.equal(resultLabelFor({ performanceGoal: "OFFSITE_CONVERSIONS", conversionEvent: { datasetId: "d", appId: null, eventName: "AddToCart", customConversionId: null } }), "Website adds to cart");
  assert.equal(resultLabelFor({ performanceGoal: "LINK_CLICKS", conversionEvent: null }), "Link clicks");
});

test("create dialog -> draft edits -> validation -> publish, with the UI's payloads", () => {
  const w = setup();
  const r = w.run("meta.campaign.createWithChildren", dialogPayload(w.accountId, "OUTCOME_SALES", true));
  assert.ok(r.ok, r.error?.message);
  const { campaignId, adSetId, adId } = r.data as { campaignId: string; adSetId: string; adId: string };
  assert.ok(w.s.meta.campaigns[campaignId]!.advantagePlusSetup);
  assert.equal(w.s.meta.campaigns[campaignId]!.publishedAt, null);

  // Draft autosave (store.tsx): top-level keys with full nested objects.
  assert.ok(w.run("meta.campaign.update", { campaignId, changes: { name: "BFCM Prospecting" }, asDraft: true }).ok);
  const set0 = withDraft(w.s.meta.adSets[adSetId]!);
  assert.ok(w.run("meta.adset.update", { adSetId, changes: { audience: { ...set0.audience, minAgeControl: 21 } }, asDraft: true }).ok);

  // Media library: bundled brand asset (media-picker.tsx ensureBrandAssetUploaded).
  const brand = w.s.brands[w.s.accounts[w.accountId]!.brandId]!;
  const img = brand.creatives!.images[0]!;
  const up = w.run("meta.media.uploadImage", { accountId: w.accountId, name: img.alt.slice(0, 200), src: img.path, width: img.width, height: img.height, bytes: 180_000 });
  assert.ok(up.ok, up.error?.message);
  const hash = (up.data as { hash: string }).hash;

  // Ad creative edit (ad-form.tsx setCreative -> store sanitizeChanges).
  const ad0 = withDraft(w.s.meta.ads[adId]!);
  const changes = sanitizeChanges("ad", {
    creative: { ...ad0.creative, media: [{ kind: "image", id: hash }], primaryTexts: ["Cyber Monday: 30% off outerwear"], headlines: ["Shop the sale"], descriptions: ["Free returns"], callToAction: "SHOP_NOW", destination: { ...ad0.creative.destination, type: "WEBSITE", url: "https://northloop.example/sale" }, enhancements: { ...ad0.creative.enhancements, add_overlays: true } },
  });
  const upd = w.run("meta.ad.update", { adId, changes, asDraft: true });
  assert.ok(upd.ok, upd.error?.message);
  assert.equal(withDraft(w.s.meta.ads[adId]!).creative.media[0]!.id, hash);

  // Sales + conversions needs a dataset: Events Manager connect flow (events-manager.tsx ConnectFlow).
  const businessId = w.s.meta.accounts[w.accountId]!.businessId;
  const ds = w.run("meta.dataset.create", { businessId, name: "Northloop dataset", websiteUrl: "https://northloop.example", accountIds: [w.accountId] });
  assert.ok(ds.ok, ds.error?.message);
  const datasetId = (ds.data as { id: string }).id;
  for (const c of [{ method: "pixel", detail: "https://northloop.example" }, { method: "conversions_api", detail: "manual" }]) assert.ok(w.run("meta.dataset.setupConnection", { datasetId, ...c }).ok);
  const tracked = w.run("meta.dataset.setTrackedEvents", { datasetId, events: ["PageView", "AddToCart", "Purchase"].map((e) => ({ eventName: e, browser: true, server: true, deduplication: true, sendsValue: e !== "PageView", matchKeys: ["em", "ph", "client_ip_address", "client_user_agent", "fbp", "fbc", "external_id"] })) });
  assert.ok(tracked.ok, tracked.error?.message);
  const set1 = withDraft(w.s.meta.adSets[adSetId]!);
  assert.ok(w.run("meta.adset.update", { adSetId, changes: { conversionEvent: { datasetId, appId: null, eventName: "Purchase", customConversionId: null } }, asDraft: true }).ok);
  void set1;
  // Tracking section: website events with the dataset (ad-form.tsx).
  const adT = withDraft(w.s.meta.ads[adId]!);
  assert.ok(w.run("meta.ad.update", { adId, changes: { tracking: { ...adT.tracking, websiteEvents: true, datasetId } }, asDraft: true }).ok);

  // Validation (engine query) and the local mirror agree that it's publishable.
  const ids = treeIds(w.s, campaignId);
  assert.equal(ids.length, 3);
  const v = validateEntities(w.s, w.accountId, ids);
  assert.equal(v.source, "engine");
  assert.deepEqual(v.items.flatMap((i) => i.errors), [], JSON.stringify(v.items.flatMap((i) => i.errors)));
  const local = validateEntitiesLocal(w.s, ids);
  assert.deepEqual(local.items.flatMap((i) => i.errors), [], JSON.stringify(local.items.flatMap((i) => i.errors)));

  // Estimates (side-cards.tsx) via the delivery queries.
  const c = withDraft(w.s.meta.campaigns[campaignId]!);
  const s = withDraft(w.s.meta.adSets[adSetId]!);
  const aud = estimateAudience(w.s, w.accountId, s.audience, c.specialAdCategories, s.placements);
  assert.ok(aud && aud.upper > aud.lower && aud.lower > 1000, JSON.stringify(aud));
  const daily = estimateDailyResults(w.s, w.accountId, c, s, adSetId, aud);
  assert.ok(daily, "daily results");
  // Estimated daily results use Ads Manager names and show diminishing returns to budget.
  assert.equal(daily.source, "delivery");
  assert.match(daily.results?.label ?? "", /^Website purchases$/);
  const at = (amount: number) => estimateDailyResults(w.s, w.accountId, c.advantageCampaignBudget ? { ...c, budget: { type: "DAILY", amount } } : c, c.advantageCampaignBudget ? s : { ...s, budget: { type: "DAILY", amount } }, adSetId, aud)!;
  const lo = at(300).results!;
  const hi = at(3000).results!;
  assert.ok((hi.lower + hi.upper) / 3000 < (lo.lower + lo.upper) / 300, `results per dollar should fall as budget rises: ${JSON.stringify({ lo, hi })}`);

  // Review and publish (publish-dialog.tsx).
  const pub = w.run("meta.drafts.publish", { accountId: w.accountId, ids: ids.map((i) => i.id) });
  assert.ok(pub.ok, pub.error?.message);
  const ad = w.s.meta.ads[adId]!;
  assert.ok(ad.publishedAt);
  assert.equal(ad.review.status, "PENDING_REVIEW");
});

test("local validation catches the common publish blockers with platform copy", () => {
  const w = setup();
  const r = w.run("meta.campaign.createWithChildren", dialogPayload(w.accountId, "OUTCOME_TRAFFIC", false));
  assert.ok(r.ok, r.error?.message);
  const { campaignId, adSetId } = r.data as { campaignId: string; adSetId: string };
  const s0 = withDraft(w.s.meta.adSets[adSetId]!);
  // Hard limits are rejected even for drafts; the store shows them inline at the field.
  const low = w.run("meta.adset.update", { adSetId, changes: { budget: { type: "DAILY", amount: 0.5 } }, asDraft: true });
  assert.equal(low.ok, false);
  assert.equal(normalizeField(low.error?.field), "budget.amount");
  assert.match(low.error!.message, /at least \$1\.00/);
  const u = w.run("meta.adset.update", { adSetId, changes: { audience: { ...s0.audience, locations: { ...s0.audience.locations, include: [] } } }, asDraft: true });
  assert.ok(u.ok, JSON.stringify(u.error));
  const local = validateEntitiesLocal(w.s, treeIds(w.s, campaignId));
  const msgs = local.items.flatMap((i) => i.errors.map((e) => `${e.field}: ${e.message}`));
  assert.ok(msgs.some((m) => m.startsWith("audience.locations")), msgs.join("\n"));
  assert.ok(msgs.some((m) => m.startsWith("creative.media")), msgs.join("\n"));
  // The engine agrees (fields normalized the same way the UI maps them to inputs).
  const eng = validateEntities(w.s, w.accountId, treeIds(w.s, campaignId));
  if (eng.source === "engine") {
    const fields = eng.items.flatMap((i) => i.errors.map((e) => e.field ?? ""));
    assert.ok(fields.some((f) => f.startsWith("audience")), fields.join(","));
    assert.ok(fields.some((f) => f.startsWith("creative")), fields.join(","));
  }
});

test("billing, settings and assets payloads used by the setup pages", () => {
  const w = setup();
  const okRun = (type: string, payload: unknown) => {
    const r = w.run(type, payload);
    assert.ok(r.ok, `${type}: ${r.error?.message}`);
    return r;
  };
  okRun("meta.billing.addPaymentMethod", { accountId: w.accountId, type: "credit_card", last4: "4242", expires: "12/29", makePrimary: true, simulateFailure: true });
  okRun("meta.billing.setPaymentModel", { accountId: w.accountId, model: "automatic" });
  okRun("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 500 });
  assert.equal(w.s.accounts[w.accountId]!.spendCap, 500);
  okRun("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "remove" });
  okRun("meta.billing.setPaymentModel", { accountId: w.accountId, model: "manual" });
  assert.equal(w.run("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 500 }).error?.title, "Not available for prepaid accounts");
  const st = w.s.meta.accounts[w.accountId]!;
  okRun("meta.adAccount.updateSettings", { accountId: w.accountId, brandSafety: { ...st.brandSafety, inventoryFilter: "LIMITED" }, placementExclusions: ["audience_network:classic"] });
  assert.equal(w.s.meta.accounts[w.accountId]!.brandSafety.inventoryFilter, "LIMITED");
  const businessId = st.businessId;
  okRun("meta.business.addDomain", { businessId, domain: "northloop.example" });
  okRun("meta.business.verifyDomain", { businessId, domain: "northloop.example" });
  okRun("meta.business.createBlockList", { businessId, name: "Games", domains: ["games.example"] });
  okRun("account.addFunds", { accountId: w.accountId, amount: 250 });
});
