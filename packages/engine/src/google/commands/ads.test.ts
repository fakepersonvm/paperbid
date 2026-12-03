import { test } from "node:test";
import assert from "node:assert/strict";
import { RSA, img, searchCampaign, world } from "./test-helpers.ts";
import type { GoogleResponsiveSearchAd } from "../types.ts";

const h = (n: number) => Array.from({ length: n }, (_, i) => `Unique Headline Number ${i + 1}`);

test("RSA counts, character limits and paths", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w);
  const ag = adGroupIds[0]!;
  const mk = (ad: Record<string, unknown>) => w.err("google.ad.create", { adGroupId: ag, ad: { ...RSA, ...ad } });
  assert.equal(mk({ headlines: ["One", "Two"] }).field, "ad.headlines");
  assert.equal(mk({ headlines: h(16) }).platformCode, "COLLECTION_SIZE_ERROR.TOO_MANY");
  assert.equal(mk({ descriptions: ["Only one description here."] }).field, "ad.descriptions");
  assert.equal(mk({ descriptions: ["a1 desc", "b2 desc", "c3 desc", "d4 desc", "e5 desc"] }).platformCode, "COLLECTION_SIZE_ERROR.TOO_MANY");
  const long = mk({ headlines: ["Trail Running Shoes", "Free Shipping Over $50", "This headline is longer than thirty"] });
  assert.equal(long.field, "ad.headlines.2.text");
  assert.equal(long.platformCode, "STRING_LENGTH_ERROR.TOO_LONG");
  assert.equal(mk({ descriptions: ["x".repeat(91), "Order today and get free returns."] }).field, "ad.descriptions.0.text");
  assert.equal(mk({ path1: "this-path-is-way-too-long" }).platformCode, "STRING_LENGTH_ERROR.TOO_LONG");
  assert.equal(mk({ path1: null, path2: "deals" }).platformCode, "AD_ERROR.CANNOT_SET_PATH2_WITHOUT_PATH1");
  assert.equal(mk({ headlines: ["Trail Running Shoes", "trail running shoes", "Shop Today"] }).field, "ad.headlines.1.text");
  assert.equal(mk({ finalUrls: ["northloop.example"] }).platformCode, "URL_FIELD_ERROR.MISSING_PROTOCOL");
  assert.equal(mk({ finalUrls: [] }).platformCode, "FIELD_ERROR.REQUIRED_NONEMPTY_LIST");
  // CJK characters count double.
  assert.equal(mk({ headlines: ["ランニングシューズ通販サイトです", "Free Shipping Over $50", "Shop Today"] }).field, "ad.headlines.0.text");
});

test("keyword insertion default text counts; broken syntax is rejected", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w);
  const ok = w.ok<{ id: string }>("google.ad.create", { adGroupId: adGroupIds[0], ad: { ...RSA, headlines: ["{KeyWord:Trail Shoes} Sale", "Free Shipping Over $50", "Shop Northloop Today"] } });
  assert.ok(ok.id);
  assert.equal(w.err("google.ad.create", { adGroupId: adGroupIds[0], ad: { ...RSA, headlines: ["{KeyWord:} Sale", "Free Shipping Over $50", "Shop Today Now"] } }).field, "ad.headlines.0.text");
  assert.equal(w.err("google.ad.create", { adGroupId: adGroupIds[0], ad: { ...RSA, headlines: ["{KeyWord:Shoes Sale", "Free Shipping Over $50", "Shop Today Now"] } }).field, "ad.headlines.0.text");
  // Customizers reach policy review as typed (no ads.ts rewrite): valid tokens pass, their default text is reviewed.
  const shout = w.err("google.ad.create", { adGroupId: adGroupIds[0], ad: { ...RSA, headlines: ["{KeyWord:BUY NOW CHEAP} Sale", "Free Shipping Over $50", "Shop Today Now"] } });
  assert.equal(shout.field, "ad.headlines.0.text", `default text is still reviewed (${shout.platformCode})`);
  const caps = w.ok<{ id: string }>("google.ad.create", { adGroupId: adGroupIds[0], ad: { ...RSA, headlines: ["{KEYWORD:Trail Shoes} Deals", "{CUSTOMIZER.Brand:Northloop}", "Ships in {LOCATION(City):Your Area}"] } });
  assert.equal((w.s.google.ads[caps.id] as GoogleResponsiveSearchAd).headlines[0]!.text, "{KEYWORD:Trail Shoes} Deals", "stored as typed");
  assert.notEqual(w.s.google.ads[caps.id]!.policy.approvalStatus, "DISAPPROVED");
});

test("pins: valid positions only, warnings when everything is pinned", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w, { search: { aiMax: { enabled: false } } });
  assert.equal(w.err("google.ad.create", { adGroupId: adGroupIds[0], ad: { ...RSA, headlines: [{ text: "Trail Running Shoes", pinnedField: "DESCRIPTION_1" }, "Free Shipping Over $50", "Shop Today"] } }).platformCode, "ASSET_LINK_ERROR.INVALID_PINNED_FIELD");
  const r = w.ok<{ warnings: string[]; id: string }>("google.ad.create", {
    adGroupId: adGroupIds[0],
    ad: { ...RSA, headlines: [{ text: "Trail Running Shoes", pinnedField: "HEADLINE_1" }, { text: "Free Shipping Over $50", pinnedField: "HEADLINE_2" }, { text: "Shop Northloop Today", pinnedField: "HEADLINE_3" }, "Rated By Runners"] },
  });
  assert.ok(r.warnings.some((x) => x.includes("every headline position is pinned")));
  const ad = w.s.google.ads[r.id] as GoogleResponsiveSearchAd;
  assert.ok(ad.adStrengthActionItems.includes("Use fewer pins"));
});

test("at most 3 enabled RSAs per ad group (create and enable)", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w);
  const ag = adGroupIds[0]!;
  w.ok("google.ad.create", { adGroupId: ag, ad: { ...RSA, path1: "two" } });
  w.ok("google.ad.create", { adGroupId: ag, ad: { ...RSA, path1: "three" } });
  const e = w.err("google.ad.create", { adGroupId: ag, ad: { ...RSA, path1: "four" } });
  assert.equal(e.message, "Ad groups can have up to 3 enabled responsive search ads. Pause or remove an ad to add a new one.");
  const paused = w.ok<{ id: string }>("google.ad.create", { adGroupId: ag, ad: { ...RSA, path1: "five" }, status: "PAUSED" });
  assert.equal(w.s.google.ads[paused.id]!.status, "PAUSED");
});

test("expanded text ads can't be created", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w);
  assert.equal(w.err("google.ad.create", { adGroupId: adGroupIds[0], ad: { type: "EXPANDED_TEXT_AD", finalUrls: ["https://northloop.example"] } }).platformCode, "AD_ERROR.CANNOT_CREATE_DEPRECATED_ADS");
});

test("editorial problems are rejected at submit with POLICY_FINDING_ERROR and the field", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w);
  const ag = adGroupIds[0]!;
  const caps = w.err("google.ad.create", { adGroupId: ag, ad: { ...RSA, headlines: ["Trail Running Shoes", "HUGE SALE TODAY", "Shop Northloop Today"] } });
  assert.equal(caps.platformCode, "POLICY_FINDING_ERROR.POLICY_FINDING");
  assert.equal(caps.field, "ad.headlines.1.text");
  const excl = w.err("google.ad.create", { adGroupId: ag, ad: { ...RSA, headlines: ["Trail Running Shoes", "Shop Now!", "Shop Northloop Today"] } });
  assert.match(excl.message, /Exclamation marks aren't allowed in headlines|Punctuation/);
  const phone = w.err("google.ad.create", { adGroupId: ag, ad: { ...RSA, descriptions: ["Call us at (555) 123-4567 to order today.", "Order today and get free returns for 30 days."] } });
  assert.equal(phone.field, "ad.descriptions.0.text");
});

test("ads are pre-reviewed: under review with a pending outcome and RSA text assets", () => {
  const w = world();
  const { adIds } = searchCampaign(w);
  const ad = w.s.google.ads[adIds[0]!] as GoogleResponsiveSearchAd;
  assert.equal(ad.policy.reviewStatus, "REVIEW_IN_PROGRESS");
  assert.equal(ad.policy.approvalStatus, "UNKNOWN");
  assert.ok(ad.policy.pendingOutcome, "outcome decided up front");
  assert.ok(ad.policy.reviewCompletesAt! > w.s.now);
  assert.ok(ad.policy.review?.reviewId);
  assert.ok(ad.headlines.every((x) => x.assetId && w.s.google.assets[x.assetId]?.type === "TEXT"));
  assert.ok(["POOR", "AVERAGE", "GOOD", "EXCELLENT"].includes(ad.adStrength));
});

test("ad.update creates a new ad, removes the old one, keeps labels and status", () => {
  const w = world();
  const { adIds } = searchCampaign(w);
  const old = adIds[0]!;
  const r = w.ok<{ id: string; replacedAdId: string }>("google.ad.update", { adId: old, ad: { headlines: [...RSA.headlines, "New Arrivals Weekly"] } });
  assert.notEqual(r.id, old);
  assert.equal(r.replacedAdId, old);
  assert.equal(w.s.google.ads[old]!.status, "REMOVED");
  assert.equal(w.s.google.ads[r.id]!.replacedAdId, old);
  assert.equal((w.s.google.ads[r.id] as GoogleResponsiveSearchAd).headlines.length, 6);
  const same = w.ok<{ id: string; unchanged?: boolean }>("google.ad.update", { adId: r.id, ad: {} });
  assert.equal(same.unchanged, true);
  assert.equal(w.err("google.ad.update", { adId: r.id, ad: { type: "RESPONSIVE_DISPLAY_AD" } }).platformCode, "FIELD_ERROR.IMMUTABLE_FIELD");
});

test("ad type must fit the campaign; DSA needs DSA settings", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w);
  assert.equal(w.err("google.ad.create", { adGroupId: adGroupIds[0], ad: { type: "RESPONSIVE_DISPLAY_AD", finalUrls: ["https://northloop.example"] } }).platformCode, "AD_ERROR.INVALID_AD_TYPE");
  const c = searchCampaign(w, { name: "DSA", search: { dynamicSearchAds: { domainName: "northloop.example" } }, adGroups: [] });
  const ag = w.ok<{ id: string }>("google.adGroup.create", { campaignId: c.id, name: "Dynamic", type: "SEARCH_DYNAMIC_ADS" });
  const dsa = w.ok<{ id: string }>("google.ad.create", { adGroupId: ag.id, ad: { type: "DYNAMIC_SEARCH_AD", description: "Find trail shoes for every runner at Northloop." } });
  assert.equal(w.s.google.ads[dsa.id]!.type, "DYNAMIC_SEARCH_AD");
});

test("responsive display ad requires landscape + square images, long headline, business name", () => {
  const w = world();
  const c = w.ok<{ id: string; adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "DISPLAY", name: "Disp", budget: { amount: 20 }, bidding: { type: "MAXIMIZE_CLICKS" }, adGroups: [{ name: "AG" }] });
  const ag = c.adGroupIds[0]!;
  const base = { type: "RESPONSIVE_DISPLAY_AD", finalUrls: ["https://northloop.example"], headlines: ["Trail Shoes"], longHeadline: "Lightweight trail shoes for every runner", descriptions: ["Free shipping on orders over $50."], businessName: "Northloop" };
  assert.equal(w.err("google.ad.create", { adGroupId: ag, ad: { ...base, images: [{ fieldType: "MARKETING_IMAGE", image: img(1200, 628) }] } }).message, "Add at least 1 square image (1:1)");
  assert.equal(w.err("google.ad.create", { adGroupId: ag, ad: { ...base, images: [{ fieldType: "MARKETING_IMAGE", image: img(1200, 1200) }] } }).platformCode, "IMAGE_ERROR.INVALID_ASPECT_RATIO");
  assert.equal(w.err("google.ad.create", { adGroupId: ag, ad: { ...base, images: [{ fieldType: "SQUARE_MARKETING_IMAGE", image: img(200, 200) }] } }).platformCode, "IMAGE_ERROR.IMAGE_TOO_SMALL");
  const r = w.ok<{ id: string; adStrength: string }>("google.ad.create", { adGroupId: ag, ad: { ...base, images: [{ fieldType: "MARKETING_IMAGE", image: img(1200, 628) }, { fieldType: "SQUARE_MARKETING_IMAGE", image: img(1200, 1200) }] } });
  assert.ok(w.s.google.ads[r.id]);
  assert.equal(w.err("google.ad.create", { adGroupId: ag, ad: { ...base, longHeadline: undefined, images: [{ fieldType: "MARKETING_IMAGE", image: img(1200, 628) }, { fieldType: "SQUARE_MARKETING_IMAGE", image: img(1200, 1200) }] } }).field, "ad.longHeadline");
});

test("Demand Gen carousel: 2-10 cards, logo required; video ads: bumper ≤ 6s", () => {
  const w = world();
  const dg = w.ok<{ adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG", budget: { amount: 50 }, adGroups: [{ name: "AG" }] });
  const card = (n: number) => ({ headline: `Card ${n}`, finalUrl: "https://northloop.example/c", image: { fieldType: "SQUARE_MARKETING_IMAGE", image: img(1080, 1080) } });
  const ad = { type: "DEMAND_GEN_CAROUSEL_AD", finalUrls: ["https://northloop.example"], headline: "Trail season is here", description: "New shoes for every trail.", businessName: "Northloop", images: [{ fieldType: "LOGO", image: img(400, 400) }] };
  assert.equal(w.err("google.ad.create", { adGroupId: dg.adGroupIds[0], ad: { ...ad, cards: [card(1)] } }).field, "ad.cards");
  assert.equal(w.err("google.ad.create", { adGroupId: dg.adGroupIds[0], ad: { ...ad, images: [], cards: [card(1), card(2)] } }).field, "ad.images");
  w.ok("google.ad.create", { adGroupId: dg.adGroupIds[0], ad: { ...ad, cards: [card(1), card(2), card(3)] } });
  const v = w.ok<{ adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "VIDEO", subtype: "VIDEO_REACH_EFFICIENT", name: "V", budget: { amount: 30 }, bidding: { type: "TARGET_CPM", targetCpm: 6 }, adGroups: [{ name: "AG" }] });
  assert.match(w.err("google.ad.create", { adGroupId: v.adGroupIds[0], ad: { type: "BUMPER_AD", finalUrls: ["https://northloop.example"], videos: [{ youtubeVideoId: "dQw4w9WgXcQ", durationSeconds: 15 }] } }).message, /6 seconds or less/);
  w.ok("google.ad.create", { adGroupId: v.adGroupIds[0], ad: { type: "BUMPER_AD", finalUrls: ["https://northloop.example"], videos: [{ youtubeVideoId: "dQw4w9WgXcQ", durationSeconds: 6 }] } });
});

test("ad status changes, remove, and the 3-RSA limit on re-enable", () => {
  const w = world();
  const { adGroupIds, adIds } = searchCampaign(w);
  const ag = adGroupIds[0]!;
  w.ok("google.ad.setStatus", { ids: adIds, status: "PAUSED" });
  w.ok("google.ad.create", { adGroupId: ag, ad: { ...RSA, path1: "b" } });
  w.ok("google.ad.create", { adGroupId: ag, ad: { ...RSA, path1: "c" } });
  w.ok("google.ad.create", { adGroupId: ag, ad: { ...RSA, path1: "d" } });
  assert.equal(w.err("google.ad.setStatus", { ids: adIds, status: "ENABLED" }).platformCode, "RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR.ADGROUP_LIMIT");
  w.ok("google.ad.remove", { ids: adIds });
  assert.equal(w.err("google.ad.setStatus", { ids: adIds, status: "ENABLED" }).platformCode, "OPERATION_ACCESS_DENIED_ERROR.OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE");
});

test("adStrength.preview and ad.preview queries", () => {
  const w = world();
  const { adGroupIds, adIds } = searchCampaign(w);
  const weak = w.q<{ strength: string; actionItems: string[] }>("google.adStrength.preview", { ad: { headlines: ["Shoes", "Shoes Sale", "Shoes Shop"], descriptions: ["Buy shoes.", "Buy shoes now."] }, adGroupId: adGroupIds[0] });
  assert.ok(["POOR", "AVERAGE"].includes(weak.strength));
  assert.ok(weak.actionItems.includes("Add more headlines"));
  const strong = w.q<{ strength: string }>("google.adStrength.preview", { ad: { headlines: h(15).map((x, i) => (i < 3 ? `Trail Running Shoes ${i}` : x)), descriptions: ["Built for long trail runs and rough terrain.", "Free returns within 30 days on all orders.", "Rated 4.8 stars by thousands of runners.", "Breathable mesh keeps your feet cool."] }, keywords: ["trail running shoes"] });
  assert.ok(["GOOD", "EXCELLENT"].includes(strong.strength));
  const pv = w.q<{ combinations: Array<{ displayUrl: string; headline: string }> }>("google.ad.preview", { adId: adIds[0], combinations: 3 });
  assert.equal(pv.combinations.length, 3);
  assert.equal(pv.combinations[0]!.displayUrl, "northloop.example/shoes");
  const ins = w.q<{ combinations: Array<{ headline: string }> }>("google.ad.preview", { ad: { headlines: [{ text: "{KeyWord:Shoes} Sale", pinnedField: "HEADLINE_1" }, "Two", "Three"], descriptions: ["d1", "d2"] }, keyword: "trail shoes" });
  assert.ok(ins.combinations[0]!.headline.startsWith("Trail Shoes Sale"));
});
