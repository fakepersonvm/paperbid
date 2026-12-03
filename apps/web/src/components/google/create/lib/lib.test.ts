// node:test suite for the Google ui-create pure helpers. Run: node --test apps/web/src/components/google/create/lib/lib.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseKeywordBox, keywordsForPayload } from "./keywords.ts";
import { editorialIssues, rsaFieldErrors, previewCombination, renderDynamic, reviewText } from "./rsa.ts";
import { parseFeed, parsePrice } from "./feed.ts";
import { parseMoney, parsePercent, sizeLabel, displayUrl } from "./format.ts";
import { validateImage, parseYouTubeId, fieldForDimensions } from "./images.ts";
import {
  initialDraft,
  applyType,
  validateDraft,
  buildCampaignPayload,
  railSteps,
  resolvedBidType,
  scheduleIssues,
  assetGroupIssues,
  emptyAssetGroup,
  suggestedName,
  budgetOptions,
  type ValidationContext,
} from "./wizard.ts";

const ctx: ValidationContext = { today: "2026-11-30", existingCampaignNames: ["Search-Sales-1"], pmaxCount: 0, primaryConversionActions: 1, merchantLinked: true, hasPaymentMethod: true, accountBalance: 10_000 };

test("keyword box parses notation, validates and dedupes", () => {
  const k = parseKeywordBox('running shoes\n"trail shoes"\n[red shoe]\n+bmm style\nbad, keyword\nrunning shoes');
  assert.equal(k[0]!.matchType, "BROAD");
  assert.equal(k[1]!.matchType, "PHRASE");
  assert.equal(k[2]!.matchType, "EXACT");
  assert.equal(k[3]!.text, "bmm style");
  assert.match(k[4]!.error ?? "", /invalid characters/);
  assert.equal(k[5]!.duplicate, true);
  assert.equal(keywordsForPayload("a\na\n[b]").length, 2);
});

test("editorial pre-checks flag caps, punctuation and phone numbers", () => {
  assert.ok(editorialIssues("BEST SHOES EVER", "headline").some((i) => i.topic === "CAPITALIZATION"));
  assert.ok(editorialIssues("Great deals!", "headline").some((i) => i.topic === "PUNCTUATION"));
  assert.equal(editorialIssues("Great deals!", "description").length, 0);
  assert.ok(editorialIssues("Call 704-555-0134 today", "description").some((i) => i.topic === "PHONE_NUMBER_IN_TEXT"));
  assert.equal(editorialIssues("FREE shipping on USA orders", "headline").length, 0);
});

test("RSA field errors follow Google limits", () => {
  const e = rsaFieldErrors({
    headlines: [{ text: "x".repeat(31), pinnedField: null }, { text: "Same", pinnedField: null }, { text: "same", pinnedField: null }],
    descriptions: [{ text: "ok", pinnedField: null }],
    path1: "",
    path2: "shoes",
    finalUrl: "example.com",
  });
  assert.match(e["headlines.0.text"]!, /30 characters/);
  assert.match(e["headlines.2.text"]!, /unique/);
  assert.match(e.descriptions!, /at least 2/);
  assert.match(e.path2!, /first path/);
  assert.match(e.finalUrl!, /http/);
});

test("preview honors pins and keyword insertion", () => {
  const p = previewCombination(
    [{ text: "Pinned one", pinnedField: "HEADLINE_1" }, { text: "B", pinnedField: null }, { text: "C", pinnedField: null }],
    [{ text: "D1", pinnedField: null }, { text: "D2", pinnedField: null }],
    3,
  );
  assert.equal(p.headlines[0], "Pinned one");
  assert.equal(p.headlines.length, 3);
  assert.equal(renderDynamic("{KeyWord:Running Shoes} Sale", "trail shoes"), "Trail Shoes Sale");
});

test("RSA editor: valid keyword insertion and customizers raise no editorial warnings; their default text is still checked", () => {
  for (const t of ["{KEYWORD:Running Shoes}", "{KeyWord:Trail Shoes} Sale", "Sale ends in {COUNTDOWN(2026-12-24 00:00:00,5)}", "Ends {GLOBAL_COUNTDOWN(2026-12-24 00:00:00)}", "Plumbers in {LOCATION(City):Houston}", "Only {CUSTOMIZER.Price:$49} Today"]) {
    assert.deepEqual(editorialIssues(t, "headline"), [], t);
    assert.deepEqual(editorialIssues(t, "description"), [], t);
  }
  assert.equal(reviewText("{KEYWORD:Running Shoes} | {LOCATION(City)} | {COUNTDOWN(2026-12-24 00:00:00)}"), "Running Shoes | Your City | 5 days", "same defaults as the engine's policy review");
  assert.ok(editorialIssues("{KeyWord:FREE SHOES}", "headline").some((i) => i.topic === "CAPITALIZATION"), "the default text is what gets reviewed");
  assert.ok(editorialIssues("{CUSTOMIZER.Deal:Huge sale!!}", "description").some((i) => i.topic === "PUNCTUATION"));
  assert.equal(renderDynamic("Only {CUSTOMIZER.Price:$49} Today"), "Only $49 Today");
});

test("format helpers", () => {
  assert.equal(parseMoney("$1,234.50"), 1234.5);
  assert.equal(parsePercent("400%"), 4);
  assert.equal(sizeLabel(800), "<1K");
  assert.equal(sizeLabel(4200), "4.2K");
  assert.equal(displayUrl("https://www.dustwrenclt.com/book", "deep", "clean"), "www.dustwrenclt.com/deep/clean");
  assert.equal(parsePrice("29.99 USD"), 29.99);
});

test("images validate ratio and minimum size", () => {
  const img = { width: 600, height: 314, fileSizeBytes: 1000, mimeType: "image/png" as const, alt: "", placeholder: { background: "", foreground: "", glyph: "" } };
  assert.equal(validateImage(img, "MARKETING_IMAGE"), null);
  assert.match(validateImage({ ...img, width: 500, height: 262 }, "MARKETING_IMAGE") ?? "", /too small/);
  assert.match(validateImage({ ...img, width: 600, height: 600 }, "MARKETING_IMAGE") ?? "", /aspect ratio/);
  assert.equal(fieldForDimensions(1200, 628), "MARKETING_IMAGE");
  assert.equal(parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
});

test("feed parser validates required attributes and builds products", () => {
  const csv = [
    "id,title,description,link,image link,availability,price,brand,gtin,condition",
    'A1,"Mug, blue","Nice mug",https://x.com/a1,https://x.com/a1.jpg,in stock,12.00 USD,Acme,0123456789012,new',
    "A2,No price,desc,https://x.com/a2,https://x.com/a2.jpg,in_stock,,Acme,,new",
    "A3,Bad avail,desc,https://x.com/a3,https://x.com/a3.jpg,sometimes,5,Acme,,new",
  ].join("\n");
  const r = parseFeed(csv);
  assert.equal(r.products.length, 1);
  assert.equal(r.products[0]!.title, "Mug, blue");
  assert.equal(r.products[0]!.availability, "in_stock");
  assert.ok(r.errors.some((e) => e.row === 3 && e.attribute === "price"));
  assert.ok(r.errors.some((e) => e.row === 4 && e.attribute === "availability"));
  const tsv = parseFeed("id\ttitle\tdescription\tlink\timage_link\tavailability\tprice\tbrand\tcondition\nB1\tT\tD\thttps://a.b/c\thttps://a.b/c.jpg\tin_stock\t3\tX\tnew");
  assert.equal(tsv.delimiter, "\t");
  assert.equal(tsv.products.length, 1);
});

test("wizard: search defaults, steps and validation", () => {
  let d = initialDraft({ today: ctx.today, website: "https://www.dustwrenclt.com", businessName: "Dustwren" });
  d = applyType({ ...d, objective: "LEADS" }, "SEARCH");
  assert.deepEqual(railSteps("SEARCH"), ["bidding", "settings", "aiMax", "keywordsAndAds", "assets", "budget", "review"]);
  assert.equal(resolvedBidType(d), "MAXIMIZE_CONVERSIONS");
  assert.equal(d.aiMax.enabled, true);
  assert.equal(d.aiMax.textCustomization, true, "AI Max in the UI starts with text customization on");
  assert.equal(d.aiMax.finalUrlExpansion, true, "and final URL expansion on (the API default is off)");
  d = { ...d, name: "Search-Sales-1" };
  let issues = validateDraft(d, ctx).filter((i) => i.severity === "error");
  assert.ok(issues.some((i) => i.field === "name" && /already exists/.test(i.message)));
  assert.ok(issues.some((i) => i.field === "budget.amount"));
  d = {
    ...d,
    name: suggestedName(d, ctx.existingCampaignNames),
    dailyBudget: "50",
    adGroups: [
      {
        name: "Cleaning",
        keywordsText: "house cleaning\n[maid service]",
        cpcBid: "",
        ads: [
          {
            headlines: ["House Cleaning Charlotte", "Book Online in 60 Seconds", "Insured Cleaners"].map((text) => ({ text, pinnedField: null })),
            descriptions: ["Standard, deep and move-out cleans.", "Same team every visit."].map((text) => ({ text, pinnedField: null })),
            path1: "cleaning",
            path2: "",
            finalUrl: "https://www.dustwrenclt.com",
          },
        ],
      },
    ],
  };
  assert.equal(d.name, "Search-Leads-1");
  issues = validateDraft(d, ctx).filter((i) => i.severity === "error");
  assert.deepEqual(issues, []);
  const p = buildCampaignPayload(d, { customerId: "123-456-7890" });
  assert.deepEqual(p.budget, { amount: 50 });
  assert.equal((p.bidding as { type: string }).type, "MAXIMIZE_CONVERSIONS");
  const ag = (p.adGroups as Array<{ keywords: unknown[]; ads: Array<{ headlines: unknown[] }> }>)[0]!;
  assert.equal(ag.keywords.length, 2);
  assert.equal(ag.ads[0]!.headlines.length, 3);
  assert.deepEqual(p.locations, [{ geoTargetConstantId: 2840 }]);
});

test("wizard: AI Max and total budget rules", () => {
  let d = applyType({ ...initialDraft({ today: ctx.today }), objective: "SALES", name: "X" }, "SEARCH");
  d = { ...d, aiMax: { ...d.aiMax, textCustomization: false, finalUrlExpansion: true }, budgetMode: "TOTAL", totalBudget: "300", endDate: "2026-12-01" };
  const issues = validateDraft(d, ctx);
  assert.ok(issues.some((i) => /requires text customization/.test(i.message)));
  assert.ok(issues.some((i) => /between 3 and 90 days/.test(i.message)));
});

test("wizard: shopping requires merchant; app rejects schedule", () => {
  const s = applyType({ ...initialDraft({ today: ctx.today }), objective: "SALES", name: "Shop" }, "SHOPPING");
  assert.equal(resolvedBidType(s), "MAXIMIZE_CLICKS");
  assert.ok(validateDraft(s, ctx).some((i) => i.field === "merchantId"));
  const a = applyType({ ...initialDraft({ today: ctx.today }), objective: "APP_PROMOTION", name: "App" }, "APP");
  assert.equal(a.subtype, "APP_INSTALLS");
  const withSched = { ...a, schedule: [{ day: "MONDAY" as const, start: "09:00", end: "17:00" }] };
  assert.ok(validateDraft(withSched, ctx).some((i) => /ad scheduling/.test(i.message)));
});

test("schedule rules: overlap, increments, 6 per day", () => {
  assert.ok(scheduleIssues([{ day: "MONDAY", start: "09:00", end: "12:00" }, { day: "MONDAY", start: "11:00", end: "13:00" }]).some((m) => /overlap/.test(m)));
  assert.ok(scheduleIssues([{ day: "MONDAY", start: "09:10", end: "12:00" }]).some((m) => /15-minute/.test(m)));
  const many = Array.from({ length: 7 }, (_, i) => ({ day: "TUESDAY" as const, start: `${String(i * 2).padStart(2, "0")}:00`, end: `${String(i * 2 + 1).padStart(2, "0")}:00` }));
  assert.ok(scheduleIssues(many).some((m) => /6 time periods/.test(m)));
});

test("PMax asset group issues in Google's order; feed-only allowed", () => {
  const g = emptyAssetGroup("https://x.com", "Brand");
  const issues = assetGroupIssues(g, false).filter((i) => i.severity === "error").map((i) => i.message);
  assert.equal(issues[0], "Add at least 3 headlines");
  assert.ok(issues.includes("Add at least 1 landscape image"));
  const feedOnly = { ...g, headlines: [], longHeadlines: [], descriptions: [], businessName: "" };
  assert.deepEqual(assetGroupIssues(feedOnly, true).filter((i) => i.severity === "error"), []);
});

test("budget options produce three ascending choices", () => {
  const d = applyType({ ...initialDraft({ today: ctx.today }), objective: "SALES" }, "PERFORMANCE_MAX");
  const o = budgetOptions(d, null);
  assert.equal(o.length, 3);
  assert.ok(o[0]!.amount < o[1]!.amount && o[1]!.amount < o[2]!.amount);
  assert.equal(o[1]!.recommended, true);
});

test("Video budget options estimate impressions for Target CPM and views otherwise, never clicks", () => {
  const brand = FICTIONAL_BRANDS.find((b) => b.id === "northloop") ?? FICTIONAL_BRANDS[0]!;
  const base = applyType({ ...initialDraft({ today: ctx.today }), objective: "YOUTUBE_REACH_VIEWS_ENGAGEMENTS" }, "VIDEO");
  const cpm = budgetOptions({ ...base, bidType: "TARGET_CPM" }, brand);
  assert.ok(cpm.every((o) => o.weeklyVideo?.metric === "impressions" && o.weeklyVideo.value > 0));
  assert.ok(cpm[0]!.weeklyVideo!.value < cpm[2]!.weeklyVideo!.value);
  const cpv = budgetOptions({ ...base, bidType: "TARGET_CPV" }, brand);
  assert.ok(cpv.every((o) => o.weeklyVideo?.metric === "views"));
  assert.ok(cpm[1]!.weeklyVideo!.value > cpv[1]!.weeklyVideo!.value, "a dollar buys more impressions than views");
  const search = budgetOptions(applyType({ ...initialDraft({ today: ctx.today }), objective: "SALES" }, "SEARCH"), brand);
  assert.ok(search.every((o) => o.weeklyVideo === undefined));
});

import { FICTIONAL_BRANDS } from "@paperbid/engine";
import { ideaRows, forecastFromEngine, forecastQueryParams, seedsFromUrl } from "./planner.ts";
import { campaignSettingsCommands, campaignToDraft } from "./convert.ts";
import { emptyGoogleState } from "./engine.ts";

const brand = (FICTIONAL_BRANDS as unknown as Array<Parameters<typeof ideaRows>[0]>)[0]!;

test("keyword planner ideas: ranges for low-spend accounts, competition labels", () => {
  const rows = ideaRows(brand, [], { today: "2026-11-30", exactVolumes: false });
  assert.ok(rows.length > 10);
  assert.ok(rows.every((r) => /–|\+/.test(r.volumeLabel)));
  assert.ok(rows.every((r) => ["Low", "Medium", "High"].includes(r.competition)));
  assert.equal(rows[0]!.monthly.length, 12);
  const exact = ideaRows(brand, [], { today: "2026-11-30", exactVolumes: true });
  assert.ok(exact.every((r) => !/–/.test(r.volumeLabel)));
  assert.ok(seedsFromUrl(brand, brand.website).length > 0);
});

test("forecast: engine query params and mapping keep the plan's keyword order", () => {
  const kws = [{ text: "Running Shoes", matchType: "EXACT" as const, maxCpc: null }, { text: "trail shoes", matchType: "PHRASE" as const, maxCpc: 2 }];
  const params = forecastQueryParams({ customerId: "1", keywords: kws, bidStrategy: "MAXIMIZE_CLICKS", maxCpc: null, dailyBudget: 10, forecastStart: "2026-12-01", forecastEnd: "2026-12-31" });
  assert.deepEqual(params.bidStrategy, { type: "MAXIMIZE_CLICKS", maxCpc: null, dailyBudget: 10, targetCpa: null });
  assert.equal((params.keywords as unknown[]).length, 2);
  const t = { impressions: 100, clicks: 10, cost: 20, conversions: 1, convValue: 50, ctr: 0.1, avgCpc: 2, costPerConv: 20 };
  const r = forecastFromEngine({ forecastPeriod: { from: "2026-12-01", to: "2026-12-31", days: 31 }, keywords: [{ ...t, adGroup: "Ad group 1", keyword: "running shoes", matchType: "EXACT" }, { ...t, clicks: 0, ctr: null, avgCpc: null, adGroup: "Ad group 1", keyword: "trail shoes", matchType: "PHRASE" }], totals: t, bidCurve: [{ ...t, bidMultiplier: 1, maxCpc: 2.5, conversions: 1.04 }] }, kws)!;
  assert.equal(r.rows[0]!.text, "Running Shoes", "original keyword text");
  assert.equal(r.rows[1]!.avgCpc, null);
  assert.equal(r.days, 31);
  assert.deepEqual(r.curve, [{ maxCpc: 2.5, clicks: 10, cost: 20, conversions: 1 }]);
  assert.equal(forecastFromEngine({ error: "Plan or account not found", keywords: [], totals: null, bidCurve: [] }, kws), null);
});

test("campaign settings round trip produces no commands when unchanged, and targeted commands on edits", () => {
  const g = emptyGoogleState();
  const c = {
    id: "21007919411", customerId: "123-456-7890", name: "Search-Sales-1", status: "ENABLED", type: "SEARCH", subtype: "STANDARD", objective: "SALES", isDraft: false, budgetId: "b1",
    bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: null, targetRoas: null, targetImpressionShare: null, maxCpcBidLimit: null, minCpcBidLimit: null, enhancedCpcEnabled: false, targetCpm: null, targetCpv: null, targetCpc: null, exploration: null, portfolioId: null, focus: "CONVERSIONS", appBiddingFocus: null },
    conversionGoals: { useAccountDefault: true, goals: [], customGoalId: null, customerAcquisition: null },
    startDate: "2026-11-30", endDate: null,
    networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: true, targetYouTube: false },
    geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE_OR_INTEREST", negativeGeoTargetType: "PRESENCE" },
    adRotation: "OPTIMIZE", trackingTemplate: null, finalUrlSuffix: null, customParameters: [], frequencyCaps: [], inventoryType: null, sharedSetIds: [], labelIds: [], pageFeedAssetSetIds: [], seasonalityAdjustments: [],
    search: { aiMax: { enabled: true, textCustomization: true, finalUrlExpansion: true, urlExclusions: [], textGuidelines: { termExclusions: [], messagingRestrictions: [] }, brandInclusionSetIds: [], brandExclusionSetIds: [] }, dynamicSearchAds: null, broadMatchForAllKeywords: false },
    performanceMax: null, demandGen: null, shopping: null, video: null, display: null, app: null, experiment: null, createdAt: "", updatedAt: "",
    serving: { limitedByBudget: false, bidStrategy: { status: "ENABLED", reasons: [], learningStartedAt: null, learningEndsAt: null }, searchLostIsBudget: null, lastServedAt: null, optimizationScore: null, blockers: [], firstServedDate: null },
  } as unknown as Parameters<typeof campaignToDraft>[0];
  g.campaigns[c.id] = c;
  g.budgets.b1 = { id: "b1", customerId: c.customerId, name: "b", status: "ENABLED", period: "DAILY", amount: 50, totalAmount: null, explicitlyShared: false, deliveryMethod: "STANDARD", serving: { spentToday: 0, spentThisMonth: 0, spentTotal: 0, limited: false, recommendedAmount: null, recommendedImpact: null }, createdAt: "" };
  g.campaignCriteria["1"] = { id: "1", customerId: c.customerId, campaignId: c.id, negative: false, status: "ENABLED", target: { kind: "LOCATION", geoTargetConstantId: 2840 }, bidModifier: null, createdAt: "" };
  g.campaignCriteria["2"] = { id: "2", customerId: c.customerId, campaignId: c.id, negative: false, status: "ENABLED", target: { kind: "LANGUAGE", languageConstantId: 1000 }, bidModifier: null, createdAt: "" };
  const before = campaignToDraft(c, g, "2026-11-30");
  assert.equal(before.locationPreset, "US");
  assert.equal(before.dailyBudget, "50");
  assert.deepEqual(campaignSettingsCommands(c, before, before, g), []);
  const after = { ...before, dailyBudget: "75", networks: { ...before.networks, display: false }, aiMax: { ...before.aiMax, enabled: false } };
  const cmds = campaignSettingsCommands(c, before, after, g);
  assert.deepEqual(cmds.map((x) => x.type).sort(), ["google.budget.update", "google.campaign.update"]);
  assert.equal((cmds.find((x) => x.type === "google.budget.update")!.payload as { amount: number }).amount, 75);
  // Own budget -> shared budget, and back to an own (standalone) budget.
  g.budgets.s1 = { ...g.budgets.b1!, id: "s1", name: "Shared", explicitlyShared: true, amount: 120 };
  assert.deepEqual(campaignSettingsCommands(c, before, { ...before, budgetMode: "SHARED", sharedBudgetId: "s1" }, g), [{ type: "google.campaign.setBudget", payload: { campaignId: c.id, budgetId: "s1" } }]);
  const onShared = { ...before, budgetMode: "SHARED" as const, sharedBudgetId: "s1", dailyBudget: "120" };
  assert.deepEqual(campaignSettingsCommands(c, onShared, { ...onShared, budgetMode: "DAILY", dailyBudget: "40" }, g), [{ type: "google.campaign.setBudget", payload: { campaignId: c.id, amount: 40 } }]);
});

test("wizard: Local Services steps, validation and weekly-budget payload", async () => {
  const { localServicesCategory, localServicesIssues, lsaDailyFromWeekly } = await import("./wizard.ts");
  assert.deepEqual(railSteps("LOCAL_SERVICES"), ["businessProfile", "serviceArea", "jobTypes", "budgetAndBidding", "review"]);
  const { campaignTypesFor } = await import("./wizard.ts");
  assert.ok(campaignTypesFor("LEADS").includes("LOCAL_SERVICES"), "Leads offers a Local Services card");
  assert.ok(campaignTypesFor("NONE").includes("LOCAL_SERVICES"));
  assert.ok(!campaignTypesFor("SALES").includes("LOCAL_SERVICES"));
  assert.equal(campaignTypesFor("LEADS")[0], "PERFORMANCE_MAX");
  assert.equal(localServicesCategory({ vertical: "home_services", businessModel: "local_service" }), "Plumbing");
  assert.equal(localServicesCategory({ vertical: "apparel", businessModel: "ecommerce" }), null);
  let d = applyType({ ...initialDraft({ today: ctx.today }), objective: "LEADS", name: "Local Services-Leads-1", locationPreset: "US_CA" }, "LOCAL_SERVICES");
  assert.equal(d.locationPreset, "US", "US/Canada preset narrows to the US");
  assert.equal(resolvedBidType(d), "MAXIMIZE_CONVERSIONS");
  const lctx = { ...ctx, businessProfileLinked: false, localServicesCategory: "Plumbing" };
  let errs = validateDraft(d, lctx).filter((i) => i.severity === "error");
  assert.ok(errs.some((i) => i.step === "businessProfile"), "needs a Business Profile");
  assert.ok(errs.some((i) => i.field === "localServices.weeklyBudget"), "needs a weekly budget");
  assert.ok(!errs.some((i) => i.field === "budget.amount"), "no daily budget for Local Services");
  assert.ok(!validateDraft(d, lctx).some((i) => i.field === "bidding.type" && i.severity === "warning"), "no conversion tracking warning: the lead action is automatic");
  assert.ok(localServicesIssues(d, { ...lctx, localServicesCategory: null }).some((i) => i.step === "type"));
  assert.ok(localServicesIssues({ ...d, locationPreset: "CUSTOM", locations: [{ id: 2124, name: "Canada", negative: false }] }, lctx).some((i) => i.step === "serviceArea"));
  d = { ...d, localServices: { jobTypes: ["Drain cleaning", "Roof repair"], messageLeads: true, bookingLeads: true, weeklyBudget: "700" }, setTarget: true, targetCpa: "70" };
  errs = validateDraft(d, { ...lctx, businessProfileLinked: true }).filter((i) => i.severity === "error");
  assert.deepEqual(errs.map((i) => i.field), ["localServices.jobTypes.1"], "only the job type outside Plumbing");
  d = { ...d, localServices: { ...d.localServices!, jobTypes: ["Drain cleaning"] } };
  assert.deepEqual(validateDraft(d, { ...lctx, businessProfileLinked: true }).filter((i) => i.severity === "error"), []);
  const p = buildCampaignPayload(d, { customerId: "123-456-7890" });
  assert.equal(p.type, "LOCAL_SERVICES");
  assert.equal(p.budget, undefined);
  assert.equal(p.adGroups, undefined);
  assert.equal(p.networkSettings, undefined);
  assert.deepEqual(p.localServices, { jobTypes: ["Drain cleaning"], messageLeads: true, bookingLeads: true, weeklyBudget: 700 });
  assert.deepEqual(p.bidding, { type: "MAXIMIZE_CONVERSIONS", focus: "CONVERSIONS", targetCpa: 70 });
  assert.equal(lsaDailyFromWeekly(700), 100);
  assert.equal(lsaDailyFromWeekly(100), 14.29);
});

test("financial services verification: status view, field errors and payload", async () => {
  const { fsvView, fsvErrors, fsvPayload, countryName } = await import("./verification.ts");
  assert.equal(fsvView(null).status, "NOT_STARTED");
  assert.equal(fsvView({ financialServicesVerification: { status: "UNDER_REVIEW", submittedAt: "2026-11-30T00:00:00.000Z", resolvesAt: "2026-12-03T00:00:00.000Z", legalName: "Mesavane", countries: ["GB"] } }).canSubmit, false);
  assert.equal(fsvView({ financialServicesVerification: { status: "VERIFIED", submittedAt: "", resolvesAt: "", legalName: "Mesavane", countries: ["GB"] } }).label, "Verified");
  assert.deepEqual(Object.keys(fsvErrors({ legalName: " ", regulator: "", licenseNumber: "", countries: [] })).sort(), ["countries", "legalName", "licenseNumber", "regulator"]);
  assert.deepEqual(fsvErrors({ legalName: "Mesavane Home Lending LLC", regulator: "FCA", licenseNumber: "123456", countries: ["GB"] }), {});
  assert.deepEqual(fsvPayload("1", { legalName: " K ", regulator: " FCA ", licenseNumber: " 9 ", countries: ["GB", "GB", "AU"] }), { customerId: "1", legalName: "K", regulator: "FCA", licenseNumber: "9", countries: ["GB", "AU"] });
  assert.equal(countryName("GB"), "United Kingdom");
});

test("advanced controls: seasonality / exclusion form checks and payloads", async () => {
  const m = await import("./bidding-adjustments.ts");
  const now = "2026-11-30T10:00:00.000Z";
  const f = { ...m.emptyAdjustment("SEASONALITY_ADJUSTMENT", "2026-12-04"), name: "Flash sale", campaignIds: ["c1"], endDate: "2026-12-05", changePct: "50" };
  assert.deepEqual(m.adjustmentErrors(f, now), {});
  assert.deepEqual(m.adjustmentCreatePayload("123", f), { customerId: "123", name: "Flash sale", description: "", scope: "CAMPAIGN", campaignIds: ["c1"], devices: [], start: "2026-12-04 00:00", end: "2026-12-05 23:59", conversionRateModifier: 1.5 });
  assert.ok(m.adjustmentErrors({ ...f, changePct: "950" }, now).changePct);
  assert.ok(m.adjustmentErrors({ ...f, changePct: "-91" }, now).changePct);
  assert.ok(m.adjustmentErrors({ ...f, startDate: "2026-11-01", endDate: "2026-11-02" }, now).endDate, "seasonality is for upcoming events");
  assert.ok(m.adjustmentErrors({ ...f, campaignIds: [] }, now).campaignIds);
  assert.ok(m.adjustmentErrors({ ...f, scope: "CHANNEL" }, now).channelTypes);
  const ex = { ...m.emptyAdjustment("DATA_EXCLUSION", "2026-11-20"), name: "Tag outage", scope: "CHANNEL" as const, channelTypes: ["SEARCH" as const], devices: ["MOBILE" as const] };
  assert.deepEqual(m.adjustmentErrors(ex, now), {}, "past dates are fine for exclusions");
  assert.deepEqual(m.adjustmentUpdatePayload("9", ex), { dataExclusionId: "9", name: "Tag outage", description: "", scope: "CHANNEL", channelTypes: ["SEARCH"], devices: ["MOBILE"], start: "2026-11-20 00:00", end: "2026-11-20 23:59" });
  assert.equal(m.commandFor("DATA_EXCLUSION", "remove"), "google.dataExclusion.remove");
  assert.ok(Math.abs(m.adjustmentDays({ startDate: "2026-12-01", startTime: "00:00", endDate: "2026-12-16", endTime: "00:00" }) - 15) < 1e-9);
  assert.ok(!m.supportedTypes("DATA_EXCLUSION").includes("DEMAND_GEN"));
});

test("leads inbox summary: cost per charged lead, invalid leads not charged", async () => {
  const { leadSummary } = await import("./leads.ts");
  let n = 0;
  const lead = (charged: boolean, cost: number, status: "NEW" | "BOOKED" = "NEW") => ({ id: String(++n), customerId: "1", campaignId: "c", campaignName: "LSA", at: "2026-11-30T10:00:00.000Z", type: "PHONE_CALL" as const, jobType: "Drain cleaning", charged, cost, status });
  assert.deepEqual(leadSummary([lead(true, 60.5), lead(true, 70, "BOOKED"), lead(false, 0)]), { leads: 3, charged: 2, notCharged: 1, cost: 130.5, costPerLead: 65.25, booked: 1 });
  assert.equal(leadSummary([]).costPerLead, null);
});
