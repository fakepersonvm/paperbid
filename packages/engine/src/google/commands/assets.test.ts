import { test } from "node:test";
import assert from "node:assert/strict";
import { ASSET_GROUP, img, linkedMerchant, searchCampaign, world } from "./test-helpers.ts";

const sitelink = (text: string, d1: string | null = "Free shipping on all orders", d2: string | null = "Easy 30-day returns") => ({ type: "SITELINK", linkText: text, description1: d1, description2: d2, finalUrls: [`https://northloop.example/${text.toLowerCase().replace(/\s/g, "-")}`] });

test("sitelinks: text 25, descriptions 35 both-or-none, final URL required", () => {
  const w = world();
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: sitelink("This sitelink text is far too long") }).field, "data.linkText");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: sitelink("Sale", "Only one line", null) }).platformCode, "ASSET_ERROR.SITELINK_DESCRIPTION_REQUIRED");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { ...sitelink("Sale"), finalUrls: [] } }).field, "data.finalUrls");
  const r = w.ok<{ id: string; reused: boolean }>("google.asset.create", { customerId: w.cid, data: sitelink("Women's Shoes") });
  assert.equal(r.reused, false);
  assert.equal(w.s.google.assets[r.id]!.policy.reviewStatus, "REVIEW_IN_PROGRESS");
});

test("callouts, structured snippets, prices, promotions, lead forms", () => {
  const w = world();
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "CALLOUT", calloutText: "This callout is too long to fit" } }).platformCode, "STRING_LENGTH_ERROR.TOO_LONG");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "STRUCTURED_SNIPPET", header: "Brands", values: ["A", "B"] } }).platformCode, "ASSET_ERROR.TOO_FEW_STRUCTURED_SNIPPET_VALUES");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "STRUCTURED_SNIPPET", header: "Flavors", values: ["A", "B", "C"] } }).field, "data.header");
  w.ok("google.asset.create", { customerId: w.cid, data: { type: "STRUCTURED_SNIPPET", header: "Styles", values: ["Trail", "Road", "Track"] } });
  const offer = (h: string) => ({ header: h, description: `${h} collection`, price: 89.99, finalUrl: "https://northloop.example/p" });
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "PRICE", priceType: "PRODUCT_CATEGORIES", offerings: [offer("A"), offer("B")] } }).platformCode, "ASSET_ERROR.TOO_FEW_PRICE_OFFERINGS");
  w.ok("google.asset.create", { customerId: w.cid, data: { type: "PRICE", priceType: "PRODUCT_CATEGORIES", priceQualifier: "FROM", offerings: [offer("Trail"), offer("Road"), offer("Kids")] } });
  const promo = { type: "PROMOTION", occasion: "BLACK_FRIDAY", promotionTarget: "Trail shoes", finalUrls: ["https://northloop.example/sale"] };
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: promo }).platformCode, "ASSET_ERROR.PROMOTION_MISSING_DISCOUNT");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { ...promo, percentOff: 20, moneyAmountOff: 10 } }).platformCode, "ASSET_ERROR.PROMOTION_MISSING_DISCOUNT");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { ...promo, percentOff: 20, occasion: "BIRTHDAY_PARTY" } }).field, "data.occasion");
  w.ok("google.asset.create", { customerId: w.cid, data: { ...promo, percentOff: 20, promotionCode: "BF2026" } });
  const lf = { type: "LEAD_FORM", businessName: "Northloop", headline: "Get a fitting", description: "Tell us about your runs.", callToActionType: "SIGN_UP", callToActionDescription: "Book a free fitting", fields: ["FULL_NAME", "EMAIL"], privacyPolicyUrl: "" };
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: lf }).platformCode, "ASSET_ERROR.LEAD_FORM_MISSING_PRIVACY_POLICY");
  w.ok("google.asset.create", { customerId: w.cid, data: { ...lf, privacyPolicyUrl: "https://northloop.example/privacy" } });
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "CALL", phoneNumber: "12345" } }).field, "data.phoneNumber");
  w.ok("google.asset.create", { customerId: w.cid, data: { type: "CALL", phoneNumber: "(555) 010-4477" } });
});

test("image assets: format, size, aspect ratio, file size", () => {
  const w = world();
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "IMAGE", image: { ...img(1200, 628), fileSizeBytes: 6_000_000 } } }).platformCode, "IMAGE_ERROR.FILE_TOO_LARGE");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "IMAGE", image: img(1000, 300) } }).platformCode, "IMAGE_ERROR.INVALID_ASPECT_RATIO");
  assert.equal(w.err("google.asset.create", { customerId: w.cid, data: { type: "IMAGE", image: img(100, 100) } }).platformCode, "IMAGE_ERROR.IMAGE_TOO_SMALL");
  w.ok("google.asset.create", { customerId: w.cid, data: { type: "IMAGE", image: img(1200, 1200) } });
});

test("text assets are deduplicated", () => {
  const w = world();
  const a = w.ok<{ id: string; reused: boolean }>("google.asset.create", { customerId: w.cid, data: { type: "TEXT", text: "Free returns" } });
  const b = w.ok<{ id: string; reused: boolean }>("google.asset.create", { customerId: w.cid, data: { type: "TEXT", text: "Free returns" } });
  assert.equal(a.id, b.id);
  assert.equal(b.reused, true);
});

test("asset links: level, campaign type, per-level max, duplicates, unlink, pause", () => {
  const w = world();
  const s = searchCampaign(w);
  const ids: string[] = [];
  for (let i = 0; i < 20; i++) ids.push(w.ok<{ id: string }>("google.asset.create", { customerId: w.cid, data: sitelink(`Link ${i}`), link: { level: "CAMPAIGN", ownerId: s.id } }).id);
  const extra = w.ok<{ id: string }>("google.asset.create", { customerId: w.cid, data: sitelink("Link 21") });
  assert.equal(w.err("google.asset.link", { assetId: extra.id, level: "CAMPAIGN", ownerId: s.id }).message, "You can add up to 20 sitelinks");
  assert.equal(w.err("google.asset.link", { assetId: ids[0], level: "CAMPAIGN", ownerId: s.id }).platformCode, "ASSET_ERROR.DUPLICATE_ASSET");
  const lf = w.ok<{ id: string }>("google.asset.create", { customerId: w.cid, data: { type: "LEAD_FORM", businessName: "Northloop", headline: "Get a fitting", description: "Tell us.", callToActionType: "SIGN_UP", callToActionDescription: "Book now", fields: ["EMAIL"], privacyPolicyUrl: "https://northloop.example/privacy" } });
  assert.equal(w.err("google.asset.link", { assetId: lf.id, level: "AD_GROUP", ownerId: s.adGroupIds[0] }).field, "level");
  const disp = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "DISPLAY", name: "D", budget: { amount: 20 }, bidding: { type: "MAXIMIZE_CLICKS" } });
  assert.equal(w.err("google.asset.link", { assetId: extra.id, level: "CAMPAIGN", ownerId: disp.id }).platformCode, "ASSET_LINK_ERROR.FIELD_TYPE_INCOMPATIBLE_WITH_CAMPAIGN_TYPE");
  const links = w.q<Array<{ links: Array<{ id: string }> }>>("google.assets.list", { customerId: w.cid, level: "CAMPAIGN", ownerId: s.id });
  assert.equal(links.length, 20);
  const linkId = links[0]!.links[0]!.id;
  w.ok("google.asset.setLinkStatus", { linkIds: [linkId], status: "PAUSED" });
  assert.equal(w.s.google.assetLinks[linkId]!.status, "PAUSED");
  w.ok("google.asset.unlink", { assetId: ids[1], level: "CAMPAIGN", ownerId: s.id });
  w.ok("google.asset.link", { assetId: extra.id, level: "CAMPAIGN", ownerId: s.id });
  w.ok("google.asset.remove", { ids: [extra.id] });
  assert.equal(Object.values(w.s.google.assetLinks).filter((l) => l.assetId === extra.id && l.status !== "REMOVED").length, 0);
});

test("asset.update: sitelinks editable and re-reviewed; text/image immutable", () => {
  const w = world();
  const sl = w.ok<{ id: string }>("google.asset.create", { customerId: w.cid, data: sitelink("Sale") });
  w.ok("google.asset.update", { assetId: sl.id, data: sitelink("Winter Sale") });
  assert.equal(w.s.google.assets[sl.id]!.data.type === "SITELINK" && (w.s.google.assets[sl.id]!.data as { linkText: string }).linkText, "Winter Sale");
  const t = w.ok<{ id: string }>("google.asset.create", { customerId: w.cid, data: { type: "TEXT", text: "Hello" } });
  assert.equal(w.err("google.asset.update", { assetId: t.id, data: { type: "TEXT", text: "Bye" } }).platformCode, "FIELD_ERROR.IMMUTABLE_FIELD");
  assert.equal(w.err("google.asset.update", { assetId: sl.id, data: { type: "CALLOUT", calloutText: "x" } }).field, "data.type");
});

test("location assets need a linked Business Profile", () => {
  const w = world();
  assert.match(w.err("google.asset.create", { customerId: w.cid, data: { type: "LOCATION", businessProfileLocationId: "loc1", businessName: "N", address: "1 Main" } }).message, /Business Profile/);
  w.ok("google.linkedAccount.link", { customerId: w.cid, kind: "BUSINESS_PROFILE", id: "bp-123" });
  w.ok("google.asset.create", { customerId: w.cid, data: { type: "LOCATION", businessProfileLocationId: "loc1", businessName: "N", address: "1 Main" } });
});

test("asset group requirements in Google's order, short description, Ad Strength", () => {
  const w = world();
  const base = { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "PMax", budget: { amount: 80 } };
  const withAssets = (a: Record<string, unknown>) => ({ ...base, assetGroups: [{ ...ASSET_GROUP, assets: { ...ASSET_GROUP.assets, ...a } }] });
  assert.equal(w.err("google.campaign.create", withAssets({ headlines: ["One", "Two"] })).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_HEADLINE_ASSET");
  assert.equal(w.err("google.campaign.create", withAssets({ longHeadlines: [] })).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_LONG_HEADLINE_ASSET");
  assert.equal(w.err("google.campaign.create", withAssets({ descriptions: ["Only one description that is fine."] })).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_DESCRIPTION_ASSET");
  const longD = "This description is quite long and deliberately goes beyond sixty characters.";
  assert.equal(w.err("google.campaign.create", withAssets({ descriptions: [longD, longD + " Again here"] })).platformCode, "ASSET_GROUP_ERROR.SHORT_DESCRIPTION_REQUIRED");
  assert.equal(w.err("google.campaign.create", withAssets({ businessName: undefined })).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_BUSINESS_NAME_ASSET");
  assert.equal(w.err("google.campaign.create", withAssets({ images: [ASSET_GROUP.assets.images[1]] })).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_MARKETING_IMAGE_ASSET");
  assert.equal(w.err("google.campaign.create", withAssets({ images: [ASSET_GROUP.assets.images[0]] })).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_SQUARE_MARKETING_IMAGE_ASSET");
  assert.equal(w.err("google.campaign.create", withAssets({ logos: [] })).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_LOGO_ASSET");
  assert.equal(w.err("google.campaign.create", withAssets({ videos: [{ youtubeVideoId: "dQw4w9WgXcQ", durationSeconds: 6 }] })).field, "assetGroups.0.assets.videos.0");
  const r = w.ok<{ id: string; assetGroupIds: string[]; warnings: string[] }>("google.campaign.create", withAssets({}));
  const ag = w.s.google.assetGroups[r.assetGroupIds[0]!]!;
  assert.ok(["POOR", "AVERAGE"].includes(ag.adStrength));
  assert.ok(ag.adStrengthActionItems.includes("Add a video"));
  assert.ok(r.warnings.some((x) => x.includes("15 characters")) === false, "has a short headline already");
  const det = w.q<{ assets: Record<string, unknown[]>; counts: { headlines: number } }>("google.assetGroup.get", { assetGroupId: ag.id });
  assert.equal(det.counts.headlines, 3);
  assert.equal(det.assets.LOGO!.length, 1);
});

test("asset group update, search themes (≤50), audience signal, duplicate names", () => {
  const w = world();
  const r = w.ok<{ id: string; assetGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "PMax", budget: { amount: 80 }, assetGroups: [ASSET_GROUP] });
  const id = r.assetGroupIds[0]!;
  const before = w.s.google.assetGroups[id]!.adStrength;
  const upd = w.ok<{ adStrength: string }>("google.assetGroup.update", { assetGroupId: id, addAssets: { headlines: ["Shop New Arrivals", "Free Returns", "Built For Trails", "Runner Approved", "Shop Trail Shoes"], videos: [{ youtubeVideoId: "dQw4w9WgXcQ", durationSeconds: 30 }], images: [{ fieldType: "PORTRAIT_MARKETING_IMAGE", image: img(960, 1200) }] } });
  assert.notEqual(upd.adStrength, before);
  const headlineLinks = Object.values(w.s.google.assetLinks).filter((l) => l.ownerId === id && l.fieldType === "HEADLINE");
  assert.equal(w.err("google.assetGroup.update", { assetGroupId: id, removeAssetLinkIds: headlineLinks.slice(0, 7).map((l) => l.id) }).platformCode, "ASSET_GROUP_ERROR.NOT_ENOUGH_HEADLINE_ASSET");
  assert.equal(w.err("google.assetGroup.update", { assetGroupId: id, addAssets: { headlines: ["Trail Shoes"] } }).field, "assets.headlines.0");
  const themes = Array.from({ length: 51 }, (_, i) => `trail shoe theme ${i}`);
  assert.equal(w.err("google.assetGroup.setSearchThemes", { assetGroupId: id, themes }).platformCode, "RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR.LIMIT");
  w.ok("google.assetGroup.setSearchThemes", { assetGroupId: id, themes: themes.slice(0, 50) });
  const ul = Object.values(w.s.google.userLists).find((u) => u.type === "ALL_VISITORS")!;
  const aud = w.ok<{ id: string }>("google.audience.create", { customerId: w.cid, name: "Site visitors + runners", userListIds: [ul.id], googleSegmentIds: ["affinity:80101"] });
  w.ok("google.assetGroup.setAudienceSignal", { assetGroupId: id, audienceId: aud.id });
  assert.equal(w.err("google.audience.remove", { audienceId: aud.id }).platformCode, "OPERATION_ACCESS_DENIED_ERROR.OPERATION_NOT_PERMITTED_FOR_CONTEXT");
  assert.equal(w.err("google.assetGroup.create", { campaignId: r.id, ...ASSET_GROUP }).platformCode, "ASSET_GROUP_ERROR.DUPLICATE_NAME");
  w.ok("google.assetGroup.setStatus", { ids: [id], status: "PAUSED" });
  assert.equal(w.q<Array<{ statusLabel: string }>>("google.assetGroups.list", { customerId: w.cid })[0]!.statusLabel, "Paused");
});

test("retail PMax: feed-only asset groups and listing group validation", () => {
  const w = world();
  const { merchantId } = linkedMerchant(w);
  const r = w.ok<{ id: string; assetGroupIds: string[]; warnings: string[] }>("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "Retail", budget: { amount: 80 }, bidding: { type: "MAXIMIZE_CONVERSION_VALUE", targetRoas: 4 }, performanceMax: { merchant: { merchantId } }, assetGroups: [{ name: "Feed only", finalUrls: ["https://northloop.example"] }] });
  assert.ok(r.warnings.some((x) => x.includes("only show Shopping ads")));
  const ag = r.assetGroupIds[0]!;
  const bad = { type: "SUBDIVISION", children: [{ type: "UNIT_INCLUDED", dimension: { kind: "PRODUCT_BRAND", value: "Northloop" } }] };
  assert.equal(w.err("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: ag, tree: bad }).platformCode, "ASSET_GROUP_LISTING_GROUP_FILTER_ERROR.TREE_WAS_INVALID_BEFORE_MUTATION");
  const mixed = { type: "SUBDIVISION", children: [{ type: "UNIT_INCLUDED", dimension: { kind: "PRODUCT_BRAND", value: "Northloop" } }, { type: "UNIT_EXCLUDED", dimension: { kind: "PRODUCT_CONDITION", value: null } }] };
  assert.equal(w.err("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: ag, tree: mixed }).platformCode, "ASSET_GROUP_LISTING_GROUP_FILTER_ERROR.MULTIPLE_LISTING_DIMENSION_TYPES_PER_LEVEL");
  const bid = { type: "SUBDIVISION", children: [{ type: "UNIT_INCLUDED", cpcBid: 1, dimension: { kind: "PRODUCT_BRAND", value: "Northloop" } }, { type: "UNIT_EXCLUDED", dimension: { kind: "PRODUCT_BRAND", value: null } }] };
  assert.equal(w.err("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: ag, tree: bid }).platformCode, "FIELD_ERROR.VALUE_MUST_BE_UNSET");
  let deep: Record<string, unknown> = { type: "UNIT_INCLUDED", dimension: { kind: "PRODUCT_CUSTOM_ATTRIBUTE_0", value: "x" } };
  for (let i = 0; i < 8; i++) deep = { type: "SUBDIVISION", dimension: i === 7 ? null : { kind: "PRODUCT_CUSTOM_ATTRIBUTE_0", value: `v${i}` }, children: [deep, { type: "UNIT_INCLUDED", dimension: { kind: "PRODUCT_CUSTOM_ATTRIBUTE_0", value: null } }] };
  assert.equal(w.err("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: ag, tree: deep }).platformCode, "ASSET_GROUP_LISTING_GROUP_FILTER_ERROR.TREE_TOO_DEEP");
  const good = { type: "SUBDIVISION", children: [{ type: "UNIT_INCLUDED", dimension: { kind: "PRODUCT_BRAND", value: "Northloop" } }, { type: "UNIT_EXCLUDED", dimension: { kind: "PRODUCT_BRAND", value: null } }] };
  w.ok("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: ag, tree: good });
  const tree = w.q<{ label: string; children: Array<{ label: string }> }>("google.listingGroups.get", { ownerKind: "ASSET_GROUP", ownerId: ag });
  assert.equal(tree.label, "All products");
  assert.deepEqual(tree.children.map((c) => c.label), ["Northloop", "Everything else in 'All products'"]);
  // Non-retail PMax can't use listing groups.
  const plain = w.ok<{ assetGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "Plain", budget: { amount: 80 }, assetGroups: [ASSET_GROUP] });
  assert.match(w.err("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: plain.assetGroupIds[0], tree: good }).message, /Merchant Center/);
});
