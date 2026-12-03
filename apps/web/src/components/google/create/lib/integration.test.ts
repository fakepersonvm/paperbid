// Contract test: wizard/editor payloads go through the real engine commands (google-commands team).
// Run: node --test apps/web/src/components/google/create/lib/integration.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, createWorkspace, query, type SimState } from "@paperbid/engine";
import { applyType, buildCampaignPayload, initialDraft, emptyCreative, type WizardDraft } from "./wizard.ts";
import { brandImageChoices, simulatedYouTubeVideos } from "./images.ts";
import type { Brand } from "./engine.ts";

function setup(): { s: SimState; customerId: string; brand: Brand } {
  let s = createWorkspace({ seed: 7 });
  let r = apply(s, { type: "brand.addFictional", payload: { templateId: "northloop" } });
  assert.ok(r.ok, JSON.stringify(r.error));
  s = r.state;
  r = apply<{ id: string }>(s, { type: "account.create", payload: { platform: "google", name: "Northloop", brandId: "northloop", startingFunds: 5000 } });
  assert.ok(r.ok, JSON.stringify(r.error));
  const customerId = (r.data as { id: string }).id;
  s = r.state;
  const brand = s.brands.northloop as Brand;
  return { s, customerId, brand };
}

function base(brand: Brand, today: string): WizardDraft {
  return initialDraft({ today, website: brand.website, businessName: brand.identity?.businessName ?? brand.name });
}

// actor "api" turns on the engine's strict unknown-field check, so any field the UI sends that the engine would
// ignore fails here (the browser's "ui" actor is lenient).
const ok = (s: SimState, type: string, payload: unknown) => {
  const r = apply<{ id: string }>(s, { type, payload, actor: "api" });
  assert.ok(r.ok, `${type}: ${JSON.stringify(r.error)}`);
  return r;
};

test("Search wizard payload publishes", () => {
  const { s, customerId, brand } = setup();
  const today = s.now.slice(0, 10);
  let d = applyType({ ...base(brand, today), objective: "SALES", name: "Search-Sales-1" }, "SEARCH");
  d = {
    ...d,
    dailyBudget: "40",
    sitelinks: [
      { linkText: "Shop Women", description1: "", description2: "", finalUrl: `${brand.website}/women` },
      { linkText: "Shop Men", description1: "", description2: "", finalUrl: `${brand.website}/men` },
    ],
    callouts: ["Free Returns", "Ships Fast"],
    adGroups: [
      {
        name: "Running shoes",
        keywordsText: 'running shoes\n"trail running shoes"\n[womens running shoes]',
        cpcBid: "",
        ads: [
          {
            headlines: ["Lightweight Running Shoes", "Shop Northloop Today", "Free Returns On Orders"].map((t) => ({ text: t, pinnedField: null })),
            descriptions: ["Responsive cushioning for every run.", "Find your fit and get free returns."].map((t) => ({ text: t, pinnedField: null })),
            path1: "running",
            path2: "",
            finalUrl: brand.website,
          },
        ],
      },
    ],
  };
  const r = ok(s, "google.campaign.create", buildCampaignPayload(d, { customerId }));
  const c = r.state.google.campaigns[(r.data as { id: string }).id]!;
  assert.equal(c.type, "SEARCH");
  assert.equal(Object.values(r.state.google.ads).length, 1);
});

test("Performance Max wizard payload publishes with brand images", () => {
  const { s, customerId, brand } = setup();
  const today = s.now.slice(0, 10);
  const imgs = brandImageChoices(brand);
  let d = applyType({ ...base(brand, today), objective: "SALES", name: "PMax-1" }, "PERFORMANCE_MAX");
  d = {
    ...d,
    dailyBudget: "60",
    assetGroup: {
      ...d.assetGroup,
      headlines: ["Running Gear", "Northloop Shoes", "Free Returns"],
      longHeadlines: ["Running shoes and apparel designed for every mile you run"],
      descriptions: ["Shop running shoes.", "Lightweight gear with free returns on every order."],
      images: imgs.filter((i) => i.fieldType === "MARKETING_IMAGE" || i.fieldType === "SQUARE_MARKETING_IMAGE"),
      logos: imgs.filter((i) => i.fieldType === "LOGO"),
      videos: simulatedYouTubeVideos(brand).filter((v) => v.durationSeconds >= 10).slice(0, 1),
      searchThemes: ["running shoes"],
    },
  };
  ok(s, "google.campaign.create", buildCampaignPayload(d, { customerId }));
});

test("Display, Demand Gen, Video and App payloads publish", () => {
  const { s, customerId, brand } = setup();
  const today = s.now.slice(0, 10);
  const imgs = brandImageChoices(brand);
  const land = imgs.filter((i) => i.fieldType === "MARKETING_IMAGE" || i.fieldType === "SQUARE_MARKETING_IMAGE");
  const logo = imgs.filter((i) => i.fieldType === "LOGO");
  const vid = simulatedYouTubeVideos(brand);
  // Display
  let d = applyType({ ...base(brand, today), objective: "SALES", name: "Display-1" }, "DISPLAY");
  d = { ...d, dailyBudget: "20", creatives: [{ ...emptyCreative("DISPLAY", brand.website, "Northloop"), headlines: ["Run Further"], longHeadlines: ["Running shoes made for every mile"], descriptions: ["Shop now with free returns."], images: land, logos: logo }] };
  ok(s, "google.campaign.create", buildCampaignPayload(d, { customerId }));
  // Demand Gen (image)
  d = applyType({ ...base(brand, today), objective: "SALES", name: "DG-1" }, "DEMAND_GEN");
  d = { ...d, dailyBudget: "50", creatives: [{ ...emptyCreative("IMAGE", brand.website, "Northloop"), headlines: ["Run Further"], descriptions: ["Shop now with free returns."], images: land, logos: logo }] };
  ok(s, "google.campaign.create", buildCampaignPayload(d, { customerId }));
  // Video (efficient reach)
  d = applyType({ ...base(brand, today), objective: "YOUTUBE_REACH_VIEWS_ENGAGEMENTS", name: "Video-1" }, "VIDEO");
  d = { ...d, dailyBudget: "30", targetCpm: "8", creatives: [{ ...emptyCreative("RESPONSIVE", brand.website, "Northloop"), headlines: ["Run Further"], longHeadlines: ["Running shoes made for every mile"], descriptions: ["Shop now"], videos: [vid[0]!] }] };
  ok(s, "google.campaign.create", buildCampaignPayload(d, { customerId }));
  // App
  d = applyType({ ...base(brand, today), objective: "APP_PROMOTION", name: "App-1" }, "APP");
  d = { ...d, dailyBudget: "100", targetCpa: "2", app: { appStore: "GOOGLE_PLAY", appId: "com.northloop.app", appName: "Northloop" }, creatives: [{ ...emptyCreative("APP", "", ""), headlines: ["Run with Northloop"], descriptions: ["Track runs and shop gear"] }] };
  ok(s, "google.campaign.create", buildCampaignPayload(d, { customerId }));
});

test("Demand Gen from the UI keeps campaign-level Display on before and after the week of Dec 1, 2026", () => {
  const { s: s0, customerId, brand } = setup();
  const imgs = brandImageChoices(brand);
  const land = imgs.filter((i) => i.fieldType === "MARKETING_IMAGE" || i.fieldType === "SQUARE_MARKETING_IMAGE");
  const logo = imgs.filter((i) => i.fieldType === "LOGO");
  for (const now of ["2026-11-15T18:00:00.000Z", "2026-12-03T18:00:00.000Z"]) {
    const s = { ...s0, now };
    const today = now.slice(0, 10);
    let d = applyType({ ...base(brand, today), objective: "SALES", name: `DG-${today}` }, "DEMAND_GEN");
    d = { ...d, dailyBudget: "50", creatives: [{ ...emptyCreative("IMAGE", brand.website, "Northloop"), headlines: ["Run Further"], descriptions: ["Shop now with free returns."], images: land, logos: logo }] };
    const payload = buildCampaignPayload(d, { customerId }) as { networkSettings?: { targetContentNetwork?: boolean } };
    assert.equal(payload.networkSettings?.targetContentNetwork, true, "the UI never sends false (refused from Dec 1, 2026)");
    const r = ok(s, "google.campaign.create", payload);
    const c = r.state.google.campaigns[(r.data as { id: string }).id]!;
    assert.equal(c.networkSettings.targetContentNetwork, true, `${today}: "All Google channels" can reach Display`);
  }
});

import { rsaPayload, emptyRsa, assetGroupPayload, emptyAssetGroup, demographicsPayload } from "./wizard.ts";
import { campaignToDraft, campaignSettingsCommands } from "./convert.ts";
import { parseFeed } from "./feed.ts";

test("UI command payloads match the engine schemas (tools, goals, billing, merchant, experiments)", () => {
  const { customerId, brand } = setup();
  let { s } = { s: setup().s };
  void s;
  const env = setup();
  s = env.s;
  const cid = env.customerId;
  void customerId;
  const run = (type: string, payload: unknown) => {
    const r = ok(s, type, payload);
    s = r.state;
    return r.data as Record<string, unknown> | undefined;
  };
  const today = s.now.slice(0, 10);
  // Search campaign, then entity edits
  let d = applyType({ ...base(brand, today), objective: "SALES", name: "S1", dailyBudget: "25" }, "SEARCH");
  d = { ...d, adGroups: [{ name: "AG", keywordsText: "running shoes", cpcBid: "", ads: [] }] };
  const camp = run("google.campaign.create", buildCampaignPayload(d, { customerId: cid })) as { id: string; adGroupIds?: string[] };
  const campaignId = camp.id;
  const agId = Object.values(s.google.adGroups).find((a) => a.campaignId === campaignId)!.id;
  // Ad create / update
  const rsa = { ...emptyRsa(brand.website), headlines: ["One Headline Here", "Second Headline", "Third Headline"].map((t) => ({ text: t, pinnedField: null })), descriptions: ["Description one is here.", "Description two is here."].map((t) => ({ text: t, pinnedField: null })) };
  const ad = run("google.ad.create", { adGroupId: agId, ad: rsaPayload(rsa) }) as { id: string };
  run("google.ad.update", { adId: ad.id, ad: rsaPayload({ ...rsa, path1: "shoes" }) });
  // Keywords
  run("google.keyword.add", { adGroupId: agId, keywords: [{ text: "trail shoes", matchType: "PHRASE" }] });
  const kw = Object.values(s.google.adGroupCriteria).find((k) => k.target.kind === "KEYWORD" && k.adGroupId === agId)!;
  run("google.keyword.update", { criterionId: kw.id, cpcBid: null, finalUrls: [] });
  run("google.negativeKeyword.add", { level: "CAMPAIGN", ownerId: campaignId, keywords: [{ text: "free", matchType: "BROAD" }] });
  run("google.negativeKeyword.add", { level: "ACCOUNT", ownerId: cid, keywords: [{ text: "jobs", matchType: "BROAD" }] });
  // Ad group (NewAdGroupPage shape) + edit form
  run("google.adGroup.create", { campaignId, name: "AG 2", type: "SEARCH_STANDARD", keywords: [{ text: "shoes", matchType: "BROAD" }], ads: [rsaPayload(rsa)] });
  run("google.adGroup.update", { adGroupId: agId, name: "AG renamed", adRotation: "OPTIMIZE", audienceTargetingMode: "OBSERVATION" });
  // Campaign settings round trip
  const c = s.google.campaigns[campaignId]!;
  const before = campaignToDraft(c, s.google, today, brand);
  const after = { ...before, dailyBudget: "30", networks: { ...before.networks, display: false }, locationPreset: "CUSTOM" as const, locations: [{ id: 21176, name: "Texas", negative: false }], schedule: [{ day: "WEEKDAYS" as const, start: "08:00", end: "20:00" }], targetCpa: "20", setTarget: true };
  for (const cmd of campaignSettingsCommands(c, before, after, s.google)) run(cmd.type, cmd.payload);
  run("google.campaign.setStatus", { ids: [campaignId], status: "PAUSED" });
  // Assets
  const img = brandImageChoices(brand).find((i) => i.fieldType === "SQUARE_MARKETING_IMAGE")!;
  run("google.asset.create", { customerId: cid, name: null, data: { type: "IMAGE", image: img.image } });
  run("google.asset.create", { customerId: cid, name: null, data: { type: "CALLOUT", calloutText: "Free shipping", startDate: null, endDate: null }, link: { level: "CAMPAIGN", ownerId: campaignId, fieldType: "CALLOUT" } });
  run("google.asset.create", { customerId: cid, name: null, data: { type: "SITELINK", linkText: "Sale", description1: null, description2: null, finalUrls: [brand.website + "/sale"], startDate: null, endDate: null }, link: { level: "CUSTOMER", ownerId: cid, fieldType: "SITELINK" } });
  // Shared library
  run("google.bidStrategy.create", { customerId: cid, name: "Portfolio tCPA", settings: { type: "TARGET_CPA", targetCpa: 25, targetRoas: null, targetImpressionShare: null, maxCpcBidLimit: null, minCpcBidLimit: null, enhancedCpcEnabled: false, targetCpm: null, targetCpv: null, targetCpc: null, exploration: null } });
  run("google.budget.create", { customerId: cid, name: "Shared 1", amount: 50, shared: true });
  run("google.negativeKeywordList.create", { customerId: cid, name: "Neg list", keywords: [{ text: "cheap", matchType: "BROAD" }] });
  run("google.brandList.create", { customerId: cid, name: "Competitors", brands: [{ brandName: "Gaitlark", entityId: null }] });
  run("google.placementExclusionList.create", { customerId: cid, name: "Bad sites", placements: ["example.com"] });
  run("google.label.create", { customerId: cid, name: "Top", backgroundColor: "#CF6A0C", description: "" });
  // Goals & conversions
  const ca = run("google.conversionAction.create", { customerId: cid, name: "Purchase", category: "PURCHASE", source: "WEBPAGE", primaryForGoal: true, countingType: "MANY_PER_CLICK", value: { mode: "DIFFERENT_VALUES", defaultValue: 50, alwaysUseDefault: false }, clickThroughLookbackWindowDays: 30, viewThroughLookbackWindowDays: 1, engagedViewLookbackWindowDays: 3, attributionModel: "DATA_DRIVEN", enhancedConversions: false }) as { id: string };
  run("google.conversionAction.update", { conversionActionId: ca.id, primaryForGoal: false });
  run("google.conversionGoal.setAccountDefault", { customerId: cid, goals: [{ category: "PURCHASE", origin: "WEBSITE", biddable: true }] });
  run("google.customGoal.create", { customerId: cid, name: "Custom", conversionActionIds: [ca.id] });
  run("google.tag.install", { customerId: cid, method: "MANUAL", coverage: 1 });
  run("google.customer.acceptCustomerDataTerms", { customerId: cid });
  run("google.measurement.update", { customerId: cid, consentMode: "ADVANCED" });
  run("google.customer.update", { customerId: cid, autoTaggingEnabled: true, trackingTemplate: "{lpurl}?src=g", finalUrlSuffix: null });
  // Audiences
  run("google.userList.create", { customerId: cid, name: "Cart visitors", type: "RULE_BASED", rule: { kind: "URL_CONTAINS", value: "/cart" }, membershipLifeSpanDays: 30 });
  run("google.customSegment.create", { customerId: cid, name: "Runners", type: "INTEREST", members: [{ kind: "KEYWORD", value: "marathon training" }] });
  run("google.audience.create", { customerId: cid, name: "Signal", description: "", userListIds: [], customSegmentIds: [], googleSegmentIds: ["affinity:80101"], demographics: { ageRanges: [], genders: [], parentalStatuses: [], incomeRanges: [] } });
  // Billing & access
  run("google.billing.addPromotion", { customerId: cid, code: "SPEND500GET500" });
  run("google.access.invite", { customerId: cid, email: "teammate@example.com", accessLevel: "STANDARD" });
  run("google.verification.submit", { customerId: cid, legalName: "Northloop LLC" });
  // Merchant Center
  const mc = run("google.merchant.account.create", { name: "Northloop", businessName: "Northloop", website: brand.website, countries: ["US"] }) as { id?: string; merchantId?: string };
  const merchantId = (mc.merchantId ?? mc.id)!;
  run("google.merchant.website.verifyAndClaim", { merchantId });
  run("google.merchant.businessInfo.update", { merchantId, shippingConfigured: true, returnPolicyConfigured: true, phoneVerified: true });
  const ds = run("google.merchant.dataSource.create", { merchantId, name: "Feed", type: "PRIMARY", input: "FILE_UPLOAD", feedLabel: "US", contentLanguage: "en", countries: ["US"], fileName: "feed.csv" }) as { dataSourceId: string };
  const csv = "id,title,description,link,image_link,availability,price,brand,gtin,condition\nX1,Shoe,Nice shoe,https://n.com/x1,https://n.com/x1.jpg,in_stock,99.00 USD,Northloop,0123456789012,new";
  assert.equal(parseFeed(csv).products.length, 1);
  run("google.merchant.dataSource.uploadFile", { dataSourceId: ds.dataSourceId, fileName: "feed.csv", content: csv });
  const manual = run("google.merchant.dataSource.create", { merchantId, name: "Manual", type: "PRIMARY", input: "MANUAL", feedLabel: "US", contentLanguage: "en", countries: ["US"] }) as { dataSourceId: string };
  run("google.merchant.product.insert", { merchantId, dataSourceId: manual.dataSourceId, products: parseFeed(csv.replace("X1", "X2")).products });
  const key = Object.keys(s.google.merchant.products)[0]!;
  run("google.merchant.product.update", { key, changes: { price: 89 } });
  const web = run("google.merchant.dataSource.create", { merchantId, name: "Web", type: "PRIMARY", input: "WEBSITE", feedLabel: "US", contentLanguage: "en", countries: ["US"] }) as { dataSourceId: string };
  run("google.merchant.product.importFromBrand", { merchantId, dataSourceId: web.dataSourceId, brandId: "northloop" });
  run("google.merchant.link.request", { merchantId, customerId: cid });
  run("google.merchant.link.accept", { customerId: cid, merchantId });
  // PMax asset group on a feed campaign + listing tree
  let p = applyType({ ...base(brand, today), objective: "SALES", name: "PMax feed", dailyBudget: "50", merchant: { merchantId, feedLabel: null, enableLocal: false } }, "PERFORMANCE_MAX");
  p = { ...p, assetGroup: { ...p.assetGroup, headlines: [], longHeadlines: [], descriptions: [], businessName: "" } };
  const pm = run("google.campaign.create", buildCampaignPayload(p, { customerId: cid })) as { id: string };
  const ag2 = { ...emptyAssetGroup(brand.website, "Northloop"), name: "Shoes", listing: { mode: "SELECTED" as const, dimension: "PRODUCT_BRAND" as const, values: ["Northloop"] } };
  run("google.assetGroup.create", { campaignId: pm.id, ...assetGroupPayload({ ...ag2, headlines: [], longHeadlines: [], descriptions: [], businessName: "" }, {}) });
  // Experiments & keyword plans
  run("google.experiment.create", { customerId: cid, type: "SEARCH_CUSTOM", name: "Exp", description: "", baseCampaignId: campaignId, trafficSplitPercent: 50, splitType: "SEARCH_BASED", syncEnabled: true, startDate: today, endDate: null, goals: [{ metric: "CONVERSIONS", direction: "INCREASE" }] });
  const plan = run("google.keywordPlan.create", { customerId: cid, name: "Plan", adGroups: [{ name: "AG", maxCpc: null, keywords: [{ text: "running shoes", matchType: "BROAD", maxCpc: null }] }], negativeKeywords: [], geoTargetConstantIds: [2840], languageConstantIds: [1000], network: "GOOGLE_SEARCH", bidStrategy: { type: "MAXIMIZE_CLICKS", maxCpc: null, dailyBudget: 20, targetCpa: null }, conversionRate: null, conversionValue: null }) as { id: string };
  run("google.keywordPlan.update", { planId: plan.id, name: "Plan 2", adGroups: [{ name: "AG", maxCpc: null, keywords: [{ text: "running shoes", matchType: "EXACT", maxCpc: null }] }], negativeKeywords: [], geoTargetConstantIds: [2840], languageConstantIds: [1000], network: "GOOGLE_SEARCH", bidStrategy: { type: "MAXIMIZE_CLICKS", maxCpc: null, dailyBudget: 20, targetCpa: null } });
  run("google.keywordPlan.createCampaign", { planId: plan.id, budgetAmount: 20, status: "ENABLED" });
  const exp = Object.values(s.google.experiments)[0]!;
  if (exp.status === "SETUP") run("google.experiment.schedule", { experimentId: exp.id });
  // Shared budget assignment, payment method, Customer Match
  const sb = Object.values(s.google.budgets).find((b) => b.explicitlyShared)!;
  const s2 = run("google.campaign.create", buildCampaignPayload({ ...d, name: "S2", bidType: "MANUAL_CPC", adGroups: [{ name: "AG", keywordsText: "shoes", cpcBid: "1", ads: [] }] }, { customerId: cid })) as { id: string };
  run("google.campaign.setBudget", { campaignId: s2.id, budgetId: sb.id });
  run("google.billing.setPaymentMethod", { customerId: cid, kind: "PAPER_MONEY", label: "Paper money card" });
  const crm = run("google.userList.create", { customerId: cid, name: "Customers", type: "CRM_BASED", membershipLifeSpanDays: 540 }) as { id: string };
  run("google.userList.upload", { userListId: crm.id, records: 2500, keyType: "CONTACT_INFO" });
  // Shopping on the linked Merchant Center account
  let sh = applyType({ ...base(brand, today), objective: "SALES", name: "Shopping-1", dailyBudget: "30", merchant: { merchantId, feedLabel: null, enableLocal: false } }, "SHOPPING");
  sh = { ...sh, bidType: "MANUAL_CPC", adGroup: { ...sh.adGroup, cpcBid: "0.8" } };
  run("google.campaign.create", buildCampaignPayload(sh, { customerId: cid }));
  // Asset group edits
  const agp = Object.values(s.google.assetGroups).find((a) => a.campaignId === pm.id && a.name === "Shoes")!;
  run("google.assetGroup.update", { assetGroupId: agp.id, name: "Shoes 2", finalUrls: [brand.website], path1: null, path2: null, addAssets: { headlines: [], longHeadlines: [], descriptions: [], images: [], logos: [], videos: [] }, removeAssetLinkIds: [] });
  run("google.assetGroup.setSearchThemes", { assetGroupId: agp.id, themes: ["trail shoes"] });
  const aud = Object.values(s.google.audiences)[0]!;
  run("google.assetGroup.setAudienceSignal", { assetGroupId: agp.id, audienceId: aud.id });
  run("google.listingGroup.setTree", { ownerKind: "ASSET_GROUP", ownerId: agp.id, tree: { type: "SUBDIVISION", children: [{ type: "UNIT_INCLUDED", dimension: { kind: "PRODUCT_BRAND", value: "Northloop" } }, { type: "UNIT_EXCLUDED", dimension: { kind: "PRODUCT_BRAND", value: null } }] } });
  assert.ok(demographicsPayload(["AGE_RANGE_25_34"], []));
});

function setupBrand(templateId: string): { s: SimState; customerId: string; brand: Brand } {
  let s = createWorkspace({ seed: 7 });
  let r = apply(s, { type: "brand.addFictional", payload: { templateId } });
  assert.ok(r.ok, JSON.stringify(r.error));
  s = r.state;
  const brandId = Object.keys(s.brands)[0]!;
  r = apply<{ id: string }>(s, { type: "account.create", payload: { platform: "google", name: "Local", brandId, startingFunds: 5000 } });
  assert.ok(r.ok, JSON.stringify(r.error));
  return { s: r.state, customerId: (r.data as { id: string }).id, brand: r.state.brands[brandId] as Brand };
}

test("Local Services wizard payload publishes (Business Profile, weekly budget, job types, target CPA)", async () => {
  const { localServicesCategory, simBusinessProfileId, validateDraft } = await import("./wizard.ts");
  const env = setupBrand("brazoswick-plumbing");
  let s = env.s;
  const category = localServicesCategory(env.brand);
  assert.equal(category, "Plumbing");
  const today = s.now.slice(0, 10);
  const d = {
    ...applyType({ ...base(env.brand, today), objective: "LEADS" as const, name: "Local Services-Leads-1", startDate: today }, "LOCAL_SERVICES"),
    localServices: { jobTypes: ["Drain cleaning", "Water heater repair"], messageLeads: true, bookingLeads: false, weeklyBudget: "700" },
    setTarget: true,
    targetCpa: "75",
  };
  const payload = buildCampaignPayload(d, { customerId: env.customerId });
  // Without a Business Profile, the engine refuses like the wizard does.
  const refused = apply(s, { type: "google.campaign.create", payload, actor: "api" });
  assert.equal(refused.ok, false);
  assert.match(refused.error!.message, /Business Profile/);
  s = ok(s, "google.linkedAccount.link", { customerId: env.customerId, kind: "BUSINESS_PROFILE", id: simBusinessProfileId(env.customerId) }).state;
  const vctx = { today, existingCampaignNames: [], pmaxCount: 0, primaryConversionActions: 0, merchantLinked: true, hasPaymentMethod: true, accountBalance: 5000, businessProfileLinked: true, localServicesCategory: category };
  assert.deepEqual(validateDraft(d, vctx).filter((i) => i.severity === "error"), []);
  const r = ok(s, "google.campaign.create", payload);
  const c = r.state.google.campaigns[(r.data as { id: string }).id]!;
  assert.equal(c.type, "LOCAL_SERVICES");
  assert.deepEqual(c.localServices?.jobTypes, ["Drain cleaning", "Water heater repair"]);
  assert.equal(r.state.google.budgets[c.budgetId]!.amount, 100, "weekly $700 / 7");
  assert.equal(c.bidding.targetCpa, 75);
  assert.ok(Object.values(r.state.google.conversionActions).some((a) => a.name === "Local Services leads"));
});

test("Financial services verification card payload passes strict validation", async () => {
  const { fsvPayload } = await import("./verification.ts");
  const env = setupBrand("mesavane-home-lending");
  const r = ok(env.s, "google.verification.submitFinancialServices", fsvPayload(env.customerId, { legalName: "Mesavane Home Lending LLC", regulator: "Financial Conduct Authority", licenseNumber: "FRN 123456", countries: ["GB"] }));
  assert.equal(r.state.google.customers[env.customerId]!.financialServicesVerification!.status, "UNDER_REVIEW");
});

test("Advanced controls, budget switching and alert dismiss payloads go through the engine (strict)", async () => {
  const ba = await import("./bidding-adjustments.ts");
  const { s: s0, customerId, brand } = setup();
  let s = s0;
  const today = s.now.slice(0, 10);
  const d = applyType({ ...base(brand, today), objective: "SALES", name: "S-tCPA", dailyBudget: "50", setTarget: true, targetCpa: "40", adGroups: [{ name: "AG", keywordsText: "running shoes", cpcBid: "", ads: [] }] }, "SEARCH");
  const r = ok(s, "google.campaign.create", buildCampaignPayload(d, { customerId }));
  s = r.state;
  const campaignId = (r.data as { id: string }).id;
  const next = new Date(Date.parse(s.now) + 3 * 86_400_000).toISOString().slice(0, 10);
  const sea = { ...ba.emptyAdjustment("SEASONALITY_ADJUSTMENT", next), name: "Flash sale", campaignIds: [campaignId], changePct: "40" };
  const created = ok(s, ba.commandFor("SEASONALITY_ADJUSTMENT", "create"), ba.adjustmentCreatePayload(customerId, sea));
  s = created.state;
  const id = (created.data as { id: string }).id;
  const rows = query<Array<{ id: string; uiStatus: string; conversionRateChangePercent: number }>>(s, "google.biddingAdjustments.list", { customerId });
  assert.equal(rows[0]!.uiStatus, "Upcoming");
  assert.equal(rows[0]!.conversionRateChangePercent, 40);
  const form = ba.formFromRow(rows[0] as never);
  assert.equal(form.changePct, "40");
  s = ok(s, ba.commandFor("SEASONALITY_ADJUSTMENT", "update"), ba.adjustmentUpdatePayload(id, { ...form, changePct: "60" })).state;
  const ex = { ...ba.emptyAdjustment("DATA_EXCLUSION", today), name: "Tag outage", scope: "CHANNEL" as const, channelTypes: ["SEARCH" as const] };
  const exr = ok(s, ba.commandFor("DATA_EXCLUSION", "create"), ba.adjustmentCreatePayload(customerId, ex));
  s = exr.state;
  s = ok(s, ba.commandFor("DATA_EXCLUSION", "remove"), ba.removePayload({ id: (exr.data as { id: string }).id, kind: "DATA_EXCLUSION" })).state;
  s = ok(s, ba.commandFor("SEASONALITY_ADJUSTMENT", "remove"), ba.removePayload({ id, kind: "SEASONALITY_ADJUSTMENT" })).state;
  // Campaign settings: move to a shared budget, then back to its own standalone budget (campaignSettingsCommands).
  const { campaignSettingsCommands, campaignToDraft } = await import("./convert.ts");
  const shared = ok(s, "google.budget.create", { customerId, name: "Shared pool", amount: 120, shared: true });
  s = shared.state;
  const sharedId = (shared.data as unknown as { id: string }).id;
  let c = s.google.campaigns[campaignId]!;
  let before = campaignToDraft(c, s.google, today, brand);
  for (const cmd of campaignSettingsCommands(c, before, { ...before, budgetMode: "SHARED", sharedBudgetId: sharedId }, s.google)) s = ok(s, cmd.type, cmd.payload).state;
  assert.equal(s.google.campaigns[campaignId]!.budgetId, sharedId);
  c = s.google.campaigns[campaignId]!;
  before = campaignToDraft(c, s.google, today, brand);
  assert.equal(before.budgetMode, "SHARED");
  for (const cmd of campaignSettingsCommands(c, before, { ...before, budgetMode: "DAILY", dailyBudget: "45" }, s.google)) s = ok(s, cmd.type, cmd.payload).state;
  const own = s.google.budgets[s.google.campaigns[campaignId]!.budgetId]!;
  assert.equal(own.explicitlyShared, false);
  assert.equal(own.amount, 45);
  // Notifications page: dismiss one alert, or all.
  ok(s, "google.alert.dismiss", { customerId });
  ok(s, "google.alert.dismiss", { customerId, ids: ["missing-alert"] });
  // A standalone (non-shared) budget can also be created on its own.
  ok(s, "google.budget.create", { customerId, name: "Standalone", amount: 30, shared: false });
});

test("Keyword Planner forecast comes from the engine query: budget-capped, higher bids buy more clicks", async () => {
  const { engineForecast } = await import("./planner.ts");
  const { s, customerId, brand } = setup();
  const kws = (brand.google?.keywords ?? []).filter((k) => !k.branded).slice(0, 5).map((k) => ({ text: k.text, matchType: "EXACT" as const, maxCpc: null }));
  const base = { customerId, keywords: kws, maxCpc: null, forecastStart: "2026-12-01", forecastEnd: "2026-12-31" };
  const capped = engineForecast(s, { ...base, bidStrategy: "MAXIMIZE_CLICKS", dailyBudget: 10 })!;
  assert.ok(capped, "engine forecast available");
  assert.equal(capped.days, 31);
  assert.ok(capped.totals.cost <= 10 * 31 + 0.05, `cost ${capped.totals.cost} within budget`);
  assert.equal(capped.rows.length, kws.length);
  assert.ok(capped.curve.length >= 5);
  const lo = engineForecast(s, { ...base, bidStrategy: "MANUAL_CPC", maxCpc: 0.3, dailyBudget: null })!;
  const hi = engineForecast(s, { ...base, bidStrategy: "MANUAL_CPC", maxCpc: 6, dailyBudget: null })!;
  assert.ok(hi.totals.clicks > lo.totals.clicks, `${hi.totals.clicks} > ${lo.totals.clicks}`);
});

test("Saved draft publishes from the Campaigns page (google.campaign.publishDraft)", () => {
  const { s: s0, customerId, brand } = setup();
  const today = s0.now.slice(0, 10);
  const d = applyType({ ...base(brand, today), objective: "SALES", name: "Draft-1", dailyBudget: "", adGroups: [{ name: "AG", keywordsText: "running shoes", cpcBid: "", ads: [] }] }, "SEARCH");
  const payload = buildCampaignPayload(d, { customerId, asDraft: true });
  const r = apply<{ id: string }>(s0, { type: "google.campaign.create", payload, actor: "api" });
  if (!r.ok) return assert.fail(`draft create: ${JSON.stringify(r.error)}`);
  const id = (r.data as { id: string }).id;
  assert.equal(r.state.google.campaigns[id]!.isDraft, true);
  const pub = ok(r.state, "google.campaign.publishDraft", { campaignId: id, status: "ENABLED", budgetAmount: 25 });
  assert.equal(pub.state.google.campaigns[id]!.isDraft, false);
});
