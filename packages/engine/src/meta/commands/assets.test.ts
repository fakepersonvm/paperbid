import { test } from "node:test";
import assert from "node:assert/strict";
import { addHours } from "../../core/time.ts";
import { advance } from "../../core/engine.ts";
import { world, withDataset, liveTraffic } from "./test-helpers.ts";
import { estimateTargetingSize } from "./audience-size.ts";
import { defaultAudience } from "../model.ts";

test("account settings: defaults, attribution, exclusions, brand safety, table prefs", () => {
  const w = world();
  const ds = withDataset(w);
  w.ok("meta.adAccount.updateSettings", { accountId: w.accountId, defaultDatasetId: ds, defaultAttribution: { clickThroughDays: 1, viewThroughDays: 0 }, placementExclusions: ["audience_network:classic"], brandSafety: { inventoryFilter: "LIMITED" }, tablePrefs: { columnPresetId: "delivery", datePreset: "last_30d" } });
  const s = w.s.meta.accounts[w.accountId]!;
  assert.deepEqual(s.defaultAttribution, { model: "STANDARD", clickThroughDays: 1, engageThroughDays: 1, viewThroughDays: 0 });
  assert.equal(s.brandSafety.inventoryFilter, "LIMITED");
  assert.equal(s.tablePrefs.columnPresetId, "delivery");
  assert.equal(w.bad("meta.adAccount.updateSettings", { accountId: w.accountId, defaultPageId: "999" }).field, "defaultPageId");
  assert.equal(w.bad("meta.adAccount.updateSettings", { accountId: w.accountId, tablePrefs: { datePreset: "forever" } }).field, "tablePrefs.datePreset");
  // New ad sets use the account default attribution
  const r = w.ok<{ adSetId: string }>("meta.campaign.createWithChildren", { accountId: w.accountId, campaign: { objective: "OUTCOME_SALES" } });
  assert.equal(w.s.meta.adSets[r.adSetId]!.attribution.clickThroughDays, 1);
  assert.equal(w.bad("meta.adAccount.updateSettings", { accountId: "act_404" }).code, "not_found");
});

test("account spending limit: not available while prepaid", () => {
  const w = world();
  assert.equal(w.bad("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 500 }).title, "Not available for prepaid accounts");
});

test("account spending limit: change, reset, remove", () => {
  const w = world();
  // Spending limits need automatic payments with a card (not prepaid funds).
  w.ok("meta.billing.addPaymentMethod", { accountId: w.accountId, type: "credit_card", last4: "4242", expires: "12/29", makePrimary: true });
  w.ok("meta.billing.setPaymentModel", { accountId: w.accountId, model: "automatic" });
  // No fixed minimum (neither the Help Center nor the Ad Account reference states one): $50 is fine.
  w.ok("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 50 });
  w.ok("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 500 });
  assert.equal(w.s.accounts[w.accountId]!.spendCap, 500);
  w.s.accounts[w.accountId]!.amountSpent = 320;
  assert.match(w.bad("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 300 }).message, /\$320\.00/);
  const r = w.ok<{ spentSinceReset: number; remaining: number }>("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "reset" });
  assert.equal(r.spentSinceReset, 0);
  assert.equal(r.remaining, 500);
  assert.equal(w.s.accounts[w.accountId]!.spendCap, 820);
  w.ok("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "remove" });
  assert.equal(w.s.accounts[w.accountId]!.spendCap, null);
  assert.equal(w.bad("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "reset" }).title, "No spending limit");
});

test("billing: payment methods (never real card numbers), pay now restores unsettled account", () => {
  const w = world();
  assert.equal(w.bad("meta.billing.addPaymentMethod", { accountId: w.accountId, type: "credit_card", last4: "4242424242424242", expires: "12/29" }).title, "Only enter the last 4 digits");
  assert.equal(w.bad("meta.billing.addPaymentMethod", { accountId: w.accountId, type: "credit_card", last4: "4242", expires: "01/20" }).title, "Card expired");
  const pm = w.ok<{ paymentMethod: { id: string; label: string; isPrimary: boolean } }>("meta.billing.addPaymentMethod", { accountId: w.accountId, type: "credit_card", last4: "4242", expires: "12/29", makePrimary: true, simulateFailure: true });
  assert.match(pm.paymentMethod.label, /···· 4242$/);
  const b = w.s.meta.accounts[w.accountId]!.billing;
  assert.equal(b.paymentMethods.filter((m) => m.isPrimary).length, 1);
  b.failedPayment = { amount: 25, at: w.s.now };
  w.s.accounts[w.accountId]!.status = "unsettled";
  assert.equal(w.bad("meta.billing.payNow", { accountId: w.accountId }).code, "payment_failed");
  const other = b.paymentMethods.find((m) => !m.simulateFailure)!.id;
  const paid = w.ok<{ paid: number; accountStatus: string }>("meta.billing.payNow", { accountId: w.accountId, paymentMethodId: other });
  assert.equal(paid.paid, 25);
  assert.equal(paid.accountStatus, "active");
  assert.equal(w.s.meta.accounts[w.accountId]!.billing.transactions[0]!.kind, "manual_payment");
  const sum = w.q<{ paymentMethods: unknown[]; failedPayment: unknown }>("meta.billing.summary", { accountId: w.accountId });
  assert.equal(sum.failedPayment, null);
  // Can't remove the only method while campaigns run
  liveTraffic(w);
  for (const m of [...w.s.meta.accounts[w.accountId]!.billing.paymentMethods].slice(1)) w.ok("meta.billing.removePaymentMethod", { accountId: w.accountId, paymentMethodId: m.id });
  assert.equal(w.bad("meta.billing.removePaymentMethod", { accountId: w.accountId, paymentMethodId: w.s.meta.accounts[w.accountId]!.billing.paymentMethods[0]!.id }).code, "payment_method_required");
});

test("business portfolio: domains, block lists, political authorization, pages, Instagram, apps", () => {
  const w = world();
  assert.equal(w.bad("meta.business.addDomain", { businessId: w.businessId, domain: "not a domain" }).message, "Enter a valid domain, like example.com.");
  w.ok("meta.business.addDomain", { businessId: w.businessId, domain: "https://www.Northloop.example.com/shop" });
  assert.equal(w.s.meta.businesses[w.businessId]!.domains[0]!.domain, "northloop.example.com");
  assert.equal(w.bad("meta.business.addDomain", { businessId: w.businessId, domain: "northloop.example.com" }).code, "already_exists");
  w.ok("meta.business.verifyDomain", { businessId: w.businessId, domain: "northloop.example.com" });
  assert.equal(w.s.meta.businesses[w.businessId]!.domains[0]!.verified, true);
  const bl = w.ok<{ id: string }>("meta.business.createBlockList", { businessId: w.businessId, name: "Unsafe", domains: ["badsite.example", "spam.example"] });
  w.ok("meta.adAccount.updateSettings", { accountId: w.accountId, brandSafety: { blockListIds: [bl.id] } });
  w.ok("meta.business.deleteBlockList", { businessId: w.businessId, blockListId: bl.id });
  assert.deepEqual(w.s.meta.accounts[w.accountId]!.brandSafety.blockListIds, []);
  assert.equal(w.bad("meta.business.addDisclaimer", { businessId: w.businessId, paidForBy: "Me" }).code, "authorization_required");
  w.ok("meta.business.requestPoliticalAuthorization", { businessId: w.businessId });
  assert.equal(w.s.meta.businesses[w.businessId]!.politicalAuthorization.status, "pending");
  assert.equal(w.bad("meta.business.addDisclaimer", { businessId: w.businessId, paidForBy: "me" }).title, "Disclaimer not accepted");
  w.ok("meta.business.addDisclaimer", { businessId: w.businessId, paidForBy: "Friends of Northloop Park" });
  w.ok("meta.business.update", { businessId: w.businessId, verificationStatus: "pending" });
  assert.equal(w.bad("meta.business.update", { businessId: w.businessId, verificationStatus: "pending" }).title, "Verification already started");
  const page = w.ok<{ id: string }>("meta.page.create", { businessId: w.businessId, name: "Northloop Outlet", category: "Clothing store", username: "northloop.outlet" });
  assert.equal(w.bad("meta.page.create", { businessId: w.businessId, name: "Northloop Facebook", category: "x" }).title, "Page name not allowed");
  assert.equal(w.bad("meta.page.create", { businessId: w.businessId, name: "Other", category: "x", username: "northloop.outlet" }).code, "already_exists");
  w.ok("meta.page.update", { pageId: page.id, whatsappNumber: "+1 555 010 2000" });
  w.ok("meta.instagram.connect", { businessId: w.businessId, pageId: page.id, username: "northloop_outlet" });
  assert.equal(w.bad("meta.instagram.connect", { businessId: w.businessId, username: "bad username!" }).title, "Invalid username");
  assert.equal(w.bad("meta.app.create", { businessId: w.businessId, name: "App", stores: [{ store: "google_play", storeUrl: "https://example.com/app" }] }).field, "stores.0.storeUrl");
  const app = w.ok<{ id: string }>("meta.app.create", { businessId: w.businessId, name: "Northloop", stores: [{ store: "google_play", storeUrl: "https://play.google.com/store/apps/details?id=com.northloop.app" }, { store: "itunes", storeUrl: "https://apps.apple.com/us/app/northloop/id1234567890" }], sdkInstalled: true });
  assert.deepEqual(w.s.meta.apps[app.id]!.stores.map((s) => s.storeId), ["com.northloop.app", "1234567890"]);
  const biz = w.q<{ pages: unknown[]; apps: unknown[] }>("meta.business.get", { businessId: w.businessId });
  assert.equal(biz.pages.length, 2);
  assert.equal(biz.apps.length, 1);
});

test("media library: upload limits, processing videos, delete protection", () => {
  const w = world();
  assert.equal(w.bad("meta.media.uploadImage", { accountId: w.accountId, name: "tiny", src: "/x.png", width: 400, height: 400, bytes: 1000 }).message, "Your image must be at least 600 pixels wide.");
  assert.equal(w.bad("meta.media.uploadImage", { accountId: w.accountId, name: "big", src: "data:image/png;base64," + "A".repeat(300_000), width: 1080, height: 1080, bytes: 225_000 }).code, "invalid_parameter");
  assert.equal(w.bad("meta.media.uploadImage", { accountId: w.accountId, name: "doc", src: "data:application/pdf;base64,AAAA", width: 1080, height: 1080, bytes: 100 }).title, "Unsupported file");
  const v = w.ok<{ id: string; status: string; readyAt: string }>("meta.media.uploadVideo", { accountId: w.accountId, title: "clip", src: "/v.mp4", width: 1080, height: 1920, durationSec: 20, bytes: 5_000_000 });
  assert.equal(v.status, "processing");
  assert.equal(v.readyAt, addHours(w.s.now, 1));
  const t = liveTraffic(w);
  const hash = w.s.meta.ads[t.adId]!.creative.media[0]!.id;
  assert.equal(w.bad("meta.media.delete", { accountId: w.accountId, kind: "image", id: hash }).code, "in_use");
  w.ok("meta.media.rename", { accountId: w.accountId, kind: "image", id: hash, name: "Hero v2" });
  const list = w.q<{ id: string; usedInAds: string[] }[]>("meta.media.list", { accountId: w.accountId });
  assert.deepEqual(list.find((x) => x.id === hash)!.usedInAds, [t.adId]);
  const post = w.ok<{ id: string }>("meta.post.create", { pageId: w.pageId, message: "New arrivals", media: [{ kind: "image", id: hash }] });
  assert.ok(post.id.startsWith(`${w.pageId}_`));
  assert.equal(w.q<unknown[]>("meta.posts.list", { pageId: w.pageId }).length, 1);
  assert.equal(w.bad("meta.post.create", { instagramAccountId: w.s.meta.accounts[w.accountId]!.defaultInstagramAccountId, message: "no media" }).title, "Add a photo or video");
});

test("custom audiences, lookalikes and saved audiences", () => {
  const w = world();
  const ds = withDataset(w);
  assert.equal(w.bad("meta.audience.createCustom", { accountId: w.accountId, name: "List", source: "CUSTOMER_LIST", rule: { customerList: { rows: 5000, identifiers: ["email"] } } }).message, "Accept the Custom Audience terms to continue.");
  const list = w.ok<{ id: string; status: string }>("meta.audience.createCustom", { accountId: w.accountId, name: "Customers", source: "CUSTOMER_LIST", rule: { customerList: { rows: 5000, identifiers: ["email", "phone"] } }, acceptTerms: true });
  assert.equal(list.status, "populating");
  assert.equal(w.bad("meta.audience.createCustom", { accountId: w.accountId, name: "Visitors", source: "WEBSITE", rule: { sourceIds: [ds], retentionDays: 365 } }).message, "Retention can be up to 180 days for this source.");
  assert.equal(w.bad("meta.audience.createCustom", { accountId: w.accountId, name: "Visitors", source: "WEBSITE", rule: { sourceIds: ["nope"] } }).code, "not_found");
  assert.equal(w.bad("meta.audience.createCustom", { accountId: w.accountId, name: "Visitors", source: "WEBSITE", rule: { option: "people_who_visited_specific_pages", sourceIds: [ds] } }).title, "Add a URL rule");
  const web = w.ok<{ id: string }>("meta.audience.createCustom", { accountId: w.accountId, name: "Site visitors 30d", source: "WEBSITE", rule: { sourceIds: [ds] } });
  const eng = w.ok<{ id: string }>("meta.audience.createCustom", { accountId: w.accountId, name: "Page engagers", source: "FACEBOOK_PAGE", rule: { sourceIds: [w.pageId], retentionDays: 365 } });
  assert.equal(w.s.meta.customAudiences[eng.id]!.rule!.option, "everyone_who_engaged");
  // Lookalike needs a ready source
  assert.equal(w.bad("meta.audience.createLookalike", { accountId: w.accountId, sourceAudienceId: list.id, countries: ["US"], percents: [1] }).message, "Your source audience must contain at least 100 people from a single country.");
  const src = w.s.meta.customAudiences[list.id]!;
  src.status = "ready";
  src.size = { lower: 3200, upper: 3800 };
  const lal = w.ok<{ ids: string[] }>("meta.audience.createLookalike", { accountId: w.accountId, sourceAudienceId: list.id, countries: ["US"], percentRanges: [[0, 1], [1, 3]] });
  assert.deepEqual(lal.ids.map((id) => w.s.meta.customAudiences[id]!.name), ["Lookalike (US, 1%) - Customers", "Lookalike (US, 1% to 3%) - Customers"]);
  // New lookalikes don't pick a country (they use the ad set's locations) and can take up to 3 days to populate.
  const modern = w.ok<{ ids: string[] }>("meta.audience.createLookalike", { accountId: w.accountId, sourceAudienceId: list.id, percents: [2] });
  const m = w.s.meta.customAudiences[modern.ids[0]!]!;
  assert.equal(m.name, "Lookalike (2%) - Customers");
  assert.deepEqual(m.lookalike!.countries, []);
  const hours = (Date.parse(m.populateCompletesAt!) - Date.parse(w.s.now)) / 3_600_000;
  assert.ok(hours >= 6 && hours <= 72, `populates in ${hours.toFixed(1)} h`);
  assert.equal(w.bad("meta.audience.createLookalike", { accountId: w.accountId, sourceAudienceId: lal.ids[0], countries: ["US"] }).title, "Choose another source");
  assert.equal(w.bad("meta.audience.createLookalike", { accountId: w.accountId, sourceAudienceId: list.id, countries: ["US"], percentRanges: [[0, 2], [1, 3]] }).title, "Overlapping sizes");
  // Using a populating audience: draft OK, publish not
  const t = liveTraffic(w);
  assert.equal(w.bad("meta.adset.update", { adSetId: t.adSetId, changes: { audience: { advantageAudience: false, customAudienceIds: [web.id] } } }, "api").message, "(#100) The audience 'Site visitors 30d' is too small or still being populated and can't be used yet.");
  w.ok("meta.adset.update", { adSetId: t.adSetId, changes: { audience: { advantageAudience: false, customAudienceIds: [web.id] } } });
  w.ok("meta.drafts.discard", { accountId: w.accountId });
  w.ok("meta.adset.update", { adSetId: t.adSetId, changes: { audience: { excludedCustomAudienceIds: [list.id] } } }, "api");
  assert.equal(w.bad("meta.audience.delete", { audienceIds: [list.id] }).code, "invalid_parameter");
  w.ok("meta.audience.delete", { audienceIds: [eng.id] });
  w.ok("meta.audience.addCustomerList", { audienceId: list.id, rows: 1000 });
  assert.equal(w.s.meta.customAudiences[list.id]!.rule!.customerList!.rows, 6000);
  assert.equal(w.s.meta.customAudiences[list.id]!.status, "populating");
  const rows = w.q<{ id: string; availability: string; usedIn: { excluded: boolean }[] }[]>("meta.audiences.list", { accountId: w.accountId });
  assert.equal(rows.find((r) => r.id === list.id)!.usedIn[0]!.excluded, true);
  assert.equal(rows.some((r) => r.id === eng.id), false);
  const sv = w.ok<{ id: string; size: { upper: number } }>("meta.savedAudience.create", { accountId: w.accountId, name: "Texas 25-44", targeting: { locations: { include: [{ key: "US-TX" }] }, ageMin: 25, ageMax: 44 } });
  assert.equal(w.s.meta.savedAudiences[sv.id]!.targeting.advantageAudience, false);
  assert.ok(sv.size.upper > 100_000 && sv.size.upper < 20_000_000, `size ${sv.size.upper}`);
});

test("audience size estimate responds to targeting", () => {
  const w = world();
  const us = estimateTargetingSize(w.s, w.accountId, defaultAudience("US"));
  const tx = estimateTargetingSize(w.s, w.accountId, { ...defaultAudience("US"), locations: { include: [{ key: "US-TX", name: "Texas", type: "region", countryCode: "US", radius: null, radiusUnit: null }], exclude: [], locationType: "home_and_recent" } });
  const narrow = estimateTargetingSize(w.s, w.accountId, { ...defaultAudience("US"), advantageAudience: false, ageMin: 25, ageMax: 34, gender: "women", detailedTargeting: [[{ id: "6003305411689", name: "Yoga", type: "interests" }]] });
  assert.ok(us.upper > tx.upper && tx.upper > 1_000_000, `${us.upper} ${tx.upper}`);
  assert.ok(narrow.upper < us.upper / 5);
  assert.ok(us.lower < us.upper);
});

test("Events Manager: connections, event setup, test events with deduplication, offline uploads", () => {
  const w = world();
  const { id } = w.ok<{ id: string }>("meta.dataset.create", { businessId: w.businessId, name: "Site", accountIds: [w.accountId] });
  assert.equal(w.s.meta.accounts[w.accountId]!.defaultDatasetId, id);
  assert.equal(w.bad("meta.dataset.setupConnection", { datasetId: id, method: "pixel" }).field, "detail");
  w.ok("meta.dataset.setupConnection", { datasetId: id, method: "pixel", detail: "https://shop.example.com" });
  assert.equal(w.bad("meta.dataset.setTrackedEvents", { datasetId: id, events: [{ eventName: "Purchase", server: true }] }).title, "Set up the Conversions API");
  const capi = w.ok<{ accessToken: string }>("meta.dataset.setupConnection", { datasetId: id, method: "conversions_api" });
  assert.match(capi.accessToken, /^EAAPAPERBID\d{24}$/);
  assert.equal(w.bad("meta.dataset.setupConnection", { datasetId: id, method: "partner_integration", detail: "Shopify" }).title, "Choose a partner");
  const set = w.ok<{ warnings: string[] }>("meta.dataset.setTrackedEvents", { datasetId: id, events: [{ eventName: "Purchase", browser: true, server: true, deduplication: false, sendsValue: false, matchKeys: ["em"] }, { eventName: "Signup Started", browser: true }] });
  assert.equal(set.warnings.length, 2);
  assert.equal(w.bad("meta.dataset.setTrackedEvents", { datasetId: id, events: [{ eventName: "9bad!" }] }).title, "Invalid event name");
  assert.equal(w.bad("meta.dataset.testEvents.send", { datasetId: id, eventName: "Purchase", source: "browser" }).title, "Open the Test events tool");
  const code = w.ok<{ testEventCode: string }>("meta.dataset.testEvents.start", { datasetId: id }).testEventCode;
  assert.match(code, /^TEST\d{5}$/);
  const b = w.ok<{ deduplicated: boolean; warnings: string[] }>("meta.dataset.testEvents.send", { datasetId: id, eventName: "Purchase", source: "browser", parameters: { value: 49.99, currency: "USD", event_id: "order-1" } });
  assert.equal(b.deduplicated, false);
  assert.equal(w.bad("meta.dataset.testEvents.send", { datasetId: id, eventName: "Purchase", source: "server", testEventCode: "TEST00000", parameters: {} }).title, "Invalid test event code");
  const sv = w.ok<{ deduplicated: boolean }>("meta.dataset.testEvents.send", { datasetId: id, eventName: "Purchase", source: "server", testEventCode: code, parameters: { value: 49.99, currency: "USD", event_id: "order-1" }, matchKeys: ["em", "ph"] });
  assert.equal(sv.deduplicated, true, "same event_name + event_id from browser and server");
  const nov = w.ok<{ warnings: string[] }>("meta.dataset.testEvents.send", { datasetId: id, eventName: "Purchase", source: "browser", parameters: {} });
  assert.ok(nov.warnings.some((x) => /value or currency/.test(x)));
  assert.ok(nov.warnings.some((x) => /event_id/.test(x)));
  assert.equal(w.bad("meta.dataset.testEvents.send", { datasetId: id, eventName: "Purchase", source: "browser", parameters: { currency: "dollars" } }).title, "Invalid currency");
  w.ok("meta.dataset.testEvents.stop", { datasetId: id });
  const up = w.ok<{ uploaded: number }>("meta.dataset.uploadOfflineEvents", { datasetId: id, eventName: "Purchase", rows: 120, totalValue: 6000 });
  assert.equal(up.uploaded, 120);
  assert.equal(w.s.meta.datasets[id]!.eventStats[0]!.server, 120);
  w.ok("meta.dataset.updateSettings", { datasetId: id, automaticAdvancedMatching: false, trafficPermissions: { block: ["staging.example.com"] } });
  assert.equal(w.bad("meta.dataset.updateSettings", { datasetId: id, trafficPermissions: { allow: ["staging.example.com"] } }).title, "Conflicting domains");
  w.s.meta.datasets[id]!.diagnostics.push({ code: "low_emq", firstSeenAt: w.s.now, dismissed: false });
  w.ok("meta.dataset.dismissDiagnostic", { datasetId: id, code: "low_emq" });
  assert.equal(w.s.meta.datasets[id]!.diagnostics[0]!.dismissed, true);
});

test("custom conversions: rules, limits, immutable rules, in-use protection", () => {
  const w = world();
  const ds = withDataset(w);
  assert.equal(w.bad("meta.customConversion.create", { accountId: w.accountId, datasetId: ds, name: "Thank you", baseEvent: "all_url_traffic", rules: [{ operator: "event_param_equals", field: "content_type", value: "x" }], category: "Purchase" }).title, "Invalid rule");
  const cc = w.ok<{ id: string }>("meta.customConversion.create", { accountId: w.accountId, datasetId: ds, name: "Thank-you page", baseEvent: "all_url_traffic", rules: [{ operator: "url_contains", value: "/thank-you" }], category: "Purchase", defaultValue: 60 });
  const c = w.s.meta.customConversions[cc.id]!;
  assert.ok(c.matchShare > 0 && c.matchShare < 1);
  assert.equal(w.bad("meta.customConversion.update", { customConversionId: cc.id, rules: [] }).title, "Rules can't be edited");
  w.ok("meta.customConversion.update", { customConversionId: cc.id, name: "Order confirmed" });
  // Use it in a live ad set, then deletion is blocked
  const img = w.image();
  const r = w.ok<{ adSetId: string }>(
    "meta.campaign.createWithChildren",
    {
      accountId: w.accountId,
      campaign: { objective: "OUTCOME_SALES", name: "CC", advantagePlusSetup: false, advantageCampaignBudget: false },
      adSet: { budget: { type: "DAILY", amount: 30 }, conversionEvent: { datasetId: ds, eventName: "custom_conversion", customConversionId: cc.id } },
      ad: { creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Shop"], destination: { url: "https://northloop.example.com" } } },
    },
    "api",
  );
  assert.ok(r.adSetId);
  assert.equal(w.bad("meta.customConversion.delete", { customConversionId: cc.id }).code, "in_use");
  for (let i = 0; i < 99; i++) w.ok("meta.customConversion.create", { accountId: w.accountId, datasetId: ds, name: `CC ${i}`, baseEvent: "Purchase", rules: [{ operator: "event_param_greater_than", field: "value", value: String(i) }], category: "Purchase" });
  assert.equal(w.bad("meta.customConversion.create", { accountId: w.accountId, datasetId: ds, name: "One too many", baseEvent: "Purchase", rules: [{ operator: "url_contains", value: "/x" }], category: "Purchase" }).code, "limit_reached");
});

test("catalogs: required fields, brand import, upsert, product sets and catalog ads", () => {
  const w = world();
  const { id } = w.ok<{ id: string }>("meta.catalog.create", { businessId: w.businessId, name: "Northloop products" });
  const e = w.bad("meta.catalog.addProducts", { catalogId: id, products: [{ retailerId: "SKU1", title: "Jacket", price: 120 }] });
  assert.equal(e.message, "Item 'SKU1' is missing required fields: description, availability, condition, link, image_link, brand.");
  const imp = w.ok<{ added: number; total: number }>("meta.catalog.addProducts", { catalogId: id, generateFromBrand: { count: 50 } });
  assert.ok(imp.added > 3);
  const one = { retailerId: "CUSTOM-1", title: "Gift card", description: "Digital gift card", availability: "in stock", condition: "new", price: 50, link: "https://northloop.example.com/gift", imageSrc: "/brands/northloop/logo.svg", brand: "Northloop", customLabels: ["gifts"] };
  w.ok("meta.catalog.addProducts", { catalogId: id, products: [one] });
  const again = w.ok<{ added: number; updated: number }>("meta.catalog.addProducts", { catalogId: id, products: [{ ...one, price: 45 }] });
  assert.deepEqual([again.added, again.updated], [0, 1]);
  assert.equal(w.bad("meta.catalog.addProducts", { catalogId: id, products: [{ ...one, retailerId: "X", salePrice: 60 }] }).title, "Invalid sale price");
  const ps = w.ok<{ id: string }>("meta.productSet.create", { catalogId: id, name: "Gifts", filters: [{ field: "custom_label_0", operator: "is", value: "gifts" }] });
  assert.equal(w.q<{ count: number }>("meta.productSet.preview", { productSetId: ps.id }).count, 1);
  assert.equal(w.q<{ count: number }>("meta.productSet.preview", { catalogId: id, filters: [{ field: "price", operator: "is_less_than", value: 46 }] }).count >= 1, true);
  assert.equal(w.bad("meta.productSet.create", { catalogId: id, name: "Bad", filters: [{ field: "brand", operator: "is_greater_than", value: 3 }] }).title, "Invalid filter");
  const feed = w.ok<{ id: string }>("meta.catalog.addFeed", { catalogId: id, name: "Daily feed", type: "scheduled_feed", url: "https://northloop.example.com/feed.csv", schedule: "daily" });
  assert.equal(w.bad("meta.catalog.addFeed", { catalogId: id, name: "Bad feed", type: "scheduled_feed", url: "https://northloop.example.com/feed.pdf", schedule: "daily" }).title, "Unsupported file");
  w.ok("meta.catalog.updateFeed", { catalogId: id, feedId: feed.id, schedule: "hourly" });
  const ds = withDataset(w);
  w.ok("meta.catalog.connectDataset", { catalogId: id, datasetId: ds });
  // Advantage+ catalog ads: campaign catalog + ad set product set + CATALOG format
  const r = w.ok<{ adSetId: string; adId: string }>(
    "meta.campaign.createWithChildren",
    { accountId: w.accountId, campaign: { objective: "OUTCOME_SALES", name: "Catalog", catalogId: id, advantagePlusSetup: false, advantageCampaignBudget: false }, adSet: { budget: { type: "DAILY", amount: 25 }, productSetId: ps.id }, ad: { creative: { headlines: ["{{product.name}}"] } } },
    "api",
  );
  assert.equal(w.s.meta.ads[r.adId]!.creative.format, "CATALOG");
  assert.equal(w.bad("meta.productSet.delete", { productSetId: ps.id }).code, "in_use");
  const gift = Object.values(w.s.meta.products).find((p) => p.retailerId === "CUSTOM-1")!;
  w.ok("meta.catalog.deleteProducts", { productIds: [gift.id] });
  assert.equal(w.q<{ itemCount: number }>("meta.catalog.get", { catalogId: id }).itemCount, imp.added);
});

test("instant forms: draft vs publish validation, immutability, duplicate, leads center", () => {
  const w = world("scrivlane-academy");
  const f = w.ok<{ id: string; status: string }>("meta.leadForm.create", { pageId: w.pageId, accountId: w.accountId });
  assert.equal(f.status, "draft");
  assert.match(w.s.meta.leadForms[f.id]!.name, /^Untitled form \d+\/\d+\/2026/);
  assert.equal(w.bad("meta.leadForm.publish", { formId: f.id }).message, "Add at least one question to your form.");
  w.ok("meta.leadForm.update", { formId: f.id, changes: { name: "Webinar signup", questions: [{ kind: "prefill", prefillType: "EMAIL" }, { kind: "prefill", prefillType: "FULL_NAME" }, { kind: "custom", customType: "MULTIPLE_CHOICE", label: "What's your goal?", choices: ["Career change", "Side income"] }] } });
  assert.equal(w.bad("meta.leadForm.publish", { formId: f.id }).message, "Add a link to your privacy policy.");
  assert.equal(w.bad("meta.leadForm.update", { formId: f.id, changes: { questions: [{ kind: "prefill", prefillType: "EMAIL" }, { kind: "prefill", prefillType: "EMAIL" }] } }).title, "Duplicate question");
  w.ok("meta.leadForm.update", { formId: f.id, changes: { privacyPolicy: { url: "https://scrivlane.example.com/privacy", linkText: "Privacy policy" } } });
  w.ok("meta.leadForm.publish", { formId: f.id });
  assert.equal(w.bad("meta.leadForm.update", { formId: f.id, changes: { name: "x" } }).message, "Published forms can't be edited. Duplicate the form to make changes.");
  const dup = w.ok<{ id: string }>("meta.leadForm.duplicate", { formId: f.id });
  assert.equal(w.s.meta.leadForms[dup.id]!.name, "Webinar signup (copy)");
  assert.equal(w.s.meta.leadForms[dup.id]!.status, "draft");
  // Lead ad using the form
  const img = w.image();
  const r = w.ok<{ adId: string }>(
    "meta.campaign.createWithChildren",
    { accountId: w.accountId, campaign: { objective: "OUTCOME_LEADS", name: "Leads", advantagePlusSetup: false, advantageCampaignBudget: false }, adSet: { conversionLocation: "INSTANT_FORMS", budget: { type: "DAILY", amount: 20 } }, ad: { creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Free webinar"], destination: { type: "INSTANT_FORM", leadFormId: f.id } } } },
    "api",
  );
  assert.equal(w.s.meta.ads[r.adId]!.creative.callToAction, "SIGN_UP");
  assert.equal(w.bad("meta.leadForm.archive", { formId: f.id }).code, "in_use");
  w.s.meta.leads["111"] = { id: "111", formId: f.id, pageId: w.pageId, campaignId: null, adSetId: null, adId: r.adId, createdAt: w.s.now, platform: "fb", isOrganic: false, answers: { [w.s.meta.leadForms[f.id]!.questions[0]!.id]: "jo@example.com" }, stage: "new", quality: 0.5, notes: [] };
  w.ok("meta.lead.updateStage", { leadIds: ["111"], stage: "qualified" });
  w.ok("meta.lead.addNote", { leadId: "111", note: "Called, interested" });
  const leads = w.q<{ total: number; leads: { stage: string; fields: { label: string }[]; quality?: number }[] }>("meta.leads.list", { accountId: w.accountId });
  assert.equal(leads.total, 1);
  assert.equal(leads.leads[0]!.stage, "qualified");
  assert.equal(leads.leads[0]!.fields[0]!.label, "Email");
  assert.equal(leads.leads[0]!.quality, undefined, "hidden quality never exposed");
  w.ok("meta.leadForm.connectCrm", { formId: f.id, connected: true });
});

test("instant forms: the last leads download lives on the form in the workspace, not in one browser", () => {
  const w = world("scrivlane-academy");
  const f = w.ok<{ id: string }>("meta.leadForm.create", { pageId: w.pageId, accountId: w.accountId });
  assert.equal(w.s.meta.leadForms[f.id]!.lastDownloadAt, null, "new forms haven't been downloaded");
  const r = w.ok<{ id: string; lastDownloadAt: string }>("meta.leadForm.recordDownload", { formId: f.id });
  assert.equal(r.lastDownloadAt, w.s.now);
  assert.equal(w.s.meta.leadForms[f.id]!.lastDownloadAt, w.s.now, "saved in SimState, so export / import and other clients see it");
  const dup = w.ok<{ id: string }>("meta.leadForm.duplicate", { formId: f.id });
  assert.equal(w.s.meta.leadForms[dup.id]!.lastDownloadAt, null, "a duplicate starts with no download history");
  assert.equal(w.bad("meta.leadForm.recordDownload", { formId: "999999999999999" }).code, "not_found");
});

test("experiments: A/B test setup, duplicate-into-cells, lift holdout, conflicts", () => {
  const w = world();
  const a = liveTraffic(w);
  const b = liveTraffic(w);
  const start = w.s.now;
  const end = addHours(start, 24 * 14);
  assert.equal(w.bad("meta.experiment.create", { accountId: w.accountId, name: "T", type: "AB_TEST", variable: "CREATIVE", cells: [{ adSetIds: [a.adSetId] }], keyMetric: "cost_per_result", startTime: start, endTime: end }).message, "A/B tests need at least 2 versions and can have up to 5.");
  assert.equal(w.bad("meta.experiment.create", { accountId: w.accountId, name: "T", type: "AB_TEST", variable: "CREATIVE", cells: [{ adSetIds: [a.adSetId] }, { adSetIds: [b.adSetId] }], keyMetric: "cost_per_result", startTime: start, endTime: addHours(start, 24 * 40) }).message, "Tests must run for at least 1 day and no longer than 30 days.");
  const ex = w.ok<{ id: string; status: string }>("meta.experiment.create", { accountId: w.accountId, name: "Creative test", type: "AB_TEST", variable: "CREATIVE", cells: [{ adSetIds: [a.adSetId] }, { adSetIds: [b.adSetId] }], keyMetric: "cost_per_result", startTime: start, endTime: end });
  assert.equal(ex.status, "running");
  assert.equal(w.s.meta.adSets[a.adSetId]!.experimentId, ex.id);
  assert.deepEqual(w.s.meta.experiments[ex.id]!.cells.map((c) => [c.name, c.share]), [["Version A", 0.5], ["Version B", 0.5]]);
  assert.equal(w.bad("meta.experiment.create", { accountId: w.accountId, name: "Again", type: "AB_TEST", variable: "AUDIENCE", cells: [{ adSetIds: [a.adSetId] }, { adSetIds: [b.adSetId] }], keyMetric: "cost_per_result", startTime: start, endTime: end }).message, "One or more of the selected campaigns or ad sets is already part of a test.");
  w.ok("meta.experiment.end", { experimentId: ex.id });
  assert.equal(w.s.meta.experiments[ex.id]!.status, "completed");
  assert.equal(w.s.meta.adSets[a.adSetId]!.experimentId, null);
  const dup = w.ok<{ id: string; createdAdSetIds: string[] }>("meta.experiment.create", { accountId: w.accountId, name: "Audience test", type: "AB_TEST", variable: "AUDIENCE", sourceAdSetId: a.adSetId, versions: 3, cells: [], keyMetric: "cost_per_result", startTime: start, endTime: end }, "api");
  assert.equal(dup.createdAdSetIds.length, 2);
  assert.equal(w.s.meta.experiments[dup.id]!.cells.length, 3);
  assert.equal(w.s.meta.adSets[dup.createdAdSetIds[0]!]!.name, "US broad - Copy");
  const c = liveTraffic(w);
  const lift = w.ok<{ id: string }>("meta.experiment.create", { accountId: w.accountId, name: "Lift", type: "CONVERSION_LIFT", cells: [{ campaignIds: [c.campaignId] }], keyMetric: "purchases", startTime: start, endTime: end, holdoutPercent: 20 });
  const cells = w.s.meta.experiments[lift.id]!.cells;
  assert.deepEqual(cells.map((x) => [x.isHoldout, x.share]), [[false, 0.8], [true, 0.2]]);
  assert.equal(w.bad("meta.experiment.create", { accountId: w.accountId, name: "Lift2", type: "BRAND_LIFT", cells: [{ campaignIds: [b.campaignId] }], keyMetric: "purchases", startTime: start, endTime: end }).title, "Choose a metric");
  w.ok("meta.experiment.update", { experimentId: lift.id, endTime: addHours(start, 24 * 20) });
  w.ok("meta.experiment.delete", { experimentId: lift.id });
  assert.equal(w.s.meta.campaigns[c.campaignId]!.experimentId, null);
});

test("automated rules: validation, run now, status", () => {
  const w = world();
  const t = liveTraffic(w);
  const base = { accountId: w.accountId, name: "Pause expensive", applyTo: { level: "adset", mode: "all_active" }, action: { type: "TURN_OFF" }, conditions: [{ metric: "cost_per_result", operator: "GREATER_THAN", value: 30 }], timeRange: "LAST_7_DAYS" };
  assert.equal(w.bad("meta.rule.create", { ...base, conditions: [] }).message, "Add at least one condition to your rule.");
  assert.equal(w.bad("meta.rule.create", { ...base, applyTo: { level: "ad" }, action: { type: "INCREASE_DAILY_BUDGET", amount: 20, unit: "PERCENT" } }).title, "Action unavailable");
  assert.equal(w.bad("meta.rule.create", { ...base, action: { type: "INCREASE_DAILY_BUDGET", amount: 20, unit: "PERCENT", frequencyHours: 1 } }).title, "Invalid frequency");
  assert.equal(w.bad("meta.rule.create", { ...base, conditions: [{ metric: "cpm", operator: "IN_RANGE", value: 10, value2: 5 }] }).title, "Invalid range");
  const r = w.ok<{ id: string }>("meta.rule.create", base);
  const budget = w.ok<{ id: string }>("meta.rule.create", { ...base, name: "Scale winners", applyTo: { level: "adset", mode: "selected", entityIds: [t.adSetId] }, action: { type: "INCREASE_DAILY_BUDGET", amount: 20, unit: "PERCENT", maxBudget: 200 } });
  assert.equal(w.s.meta.rules[budget.id]!.action.frequencyHours, 12);
  w.ok("meta.rule.runNow", { ruleId: r.id });
  assert.equal(w.s.meta.rules[r.id]!.runRequestedAt, w.s.now);
  w.ok("meta.rule.setStatus", { ruleIds: [r.id], status: "INACTIVE" });
  assert.equal(w.q<unknown[]>("meta.rules.list", { accountId: w.accountId }).length, 2);
  w.ok("meta.rule.delete", { ruleIds: [r.id] });
  assert.equal(w.q<unknown[]>("meta.rules.list", { accountId: w.accountId }).length, 1);
});

test("recommendations apply in-process and live; dismiss; columns and reports", () => {
  const w = world();
  const t = liveTraffic(w);
  w.ok("meta.adset.update", { adSetId: t.adSetId, changes: { placements: { mode: "manual", positions: ["facebook:feed"] } } }, "api");
  w.s.meta.recommendations["rec_1"] = {
    id: "rec_1", accountId: w.accountId, type: "ADVANTAGE_PLUS_PLACEMENTS", level: "adset", entityId: t.adSetId, title: "Use Advantage+ placements", body: "", points: 6, estimatedImpact: null,
    apply: { command: "meta.adset.update", payload: { adSetId: t.adSetId, changes: { placements: { mode: "advantage" } } } }, status: "active", createdAt: w.s.now, expiresAt: addHours(w.s.now, 24 * 7), dismissReason: null,
  };
  w.ok("meta.recommendation.apply", { recommendationId: "rec_1" });
  assert.equal(w.s.meta.adSets[t.adSetId]!.placements.mode, "advantage", "applied live, not as a draft");
  assert.equal(w.s.meta.recommendations["rec_1"]!.status, "applied");
  assert.match(w.bad("meta.recommendation.apply", { recommendationId: "rec_1" }).message, /already applied/);
  w.s.meta.recommendations["rec_2"] = { ...w.s.meta.recommendations["rec_1"]!, id: "rec_2", status: "active", apply: null };
  assert.equal(w.bad("meta.recommendation.apply", { recommendationId: "rec_2" }).title, "Apply manually");
  w.ok("meta.recommendation.dismiss", { recommendationId: "rec_2", reason: "Not relevant" });
  const cp = w.ok<{ id: string }>("meta.columns.savePreset", { accountId: w.accountId, name: "My columns", columns: ["name", "delivery", "spend", "purchase_roas"] });
  assert.equal(w.bad("meta.columns.savePreset", { accountId: w.accountId, name: "Bad", columns: ["not_a_column"] }).title, "Invalid column");
  w.ok("meta.adAccount.updateSettings", { accountId: w.accountId, tablePrefs: { columnPresetId: cp.id } });
  const presets = w.q<{ builtIn: unknown[]; saved: unknown[]; selected: string }>("meta.columnPresets.list", { accountId: w.accountId });
  assert.equal(presets.selected, cp.id);
  w.ok("meta.columns.deletePreset", { presetId: cp.id });
  assert.equal(w.s.meta.accounts[w.accountId]!.tablePrefs.columnPresetId, "performance");
  const rep = w.ok<{ id: string }>("meta.report.save", { accountId: w.accountId, name: "Weekly", level: "campaign", breakdowns: ["age"], columns: ["spend", "results"], schedule: { frequency: "weekly" } });
  assert.equal(w.bad("meta.report.save", { accountId: w.accountId, name: "Bad", level: "ad", breakdowns: ["zodiac"], columns: ["spend"] }).title, "Invalid breakdown");
  w.ok("meta.report.update", { reportId: rep.id, dateRange: { from: "2026-11-01", to: "2026-11-29" } });
  assert.equal(w.s.meta.savedReports[rep.id]!.datePreset, "custom");
  w.ok("meta.report.delete", { reportId: rep.id });
});

test("ad library search includes approved workspace ads with transparency for EU", () => {
  const w = world();
  const t = liveTraffic(w);
  const ad = w.s.meta.ads[t.adId]!;
  ad.review.status = "APPROVED";
  let res = w.q<{ results: { adId: string | null; transparency: unknown }[] }>("meta.adLibrary.search", { q: "jackets" });
  assert.equal(res.results.find((r) => r.adId === t.adId)?.transparency, null);
  w.s.meta.adSets[t.adSetId]!.audience.locations.include = [{ key: "DE", name: "Germany", type: "country", countryCode: "DE", radius: null, radiusUnit: null }];
  res = w.q("meta.adLibrary.search", { q: "jackets" });
  assert.ok(res.results.find((r) => r.adId === t.adId)?.transparency);
});

test("account spending limit: at most 10 changes a day (Graph), counted on the account's local day", () => {
  const w = world();
  w.ok("meta.billing.addPaymentMethod", { accountId: w.accountId, type: "credit_card", last4: "4242", expires: "12/29", makePrimary: true });
  w.ok("meta.billing.setPaymentModel", { accountId: w.accountId, model: "automatic" });
  for (let i = 0; i < 10; i++) w.ok("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 200 + i });
  const e = w.bad("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 300 });
  assert.equal(e.title, "Too many changes");
  w.ok("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "remove" });
  w.s = advance(w.s, 24);
  w.ok("meta.adAccount.setSpendingLimit", { accountId: w.accountId, action: "change", amount: 300 });
});
