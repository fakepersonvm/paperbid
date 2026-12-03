// OWNER: google-delivery. Test fixtures: build Google Ads entities directly in a SimState (independent of the
// google-commands team) so delivery and reporting can be tested end to end. Not used at runtime.

import { apply, createWorkspace } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { accountDate } from "../../core/clock.ts";
import { approvedPolicy, defaultBidding, defaultCampaignServing, defaultTypeSettings, ensureCustomer, googleId } from "../model.ts";
import type { GoogleAdGroupCriterion, GoogleBidStrategyType, GoogleCampaign, GoogleCampaignType, KeywordMatchType } from "../types.ts";

const ctxOf = (s: SimState) => ({
  nextId(key: string) {
    const n = (s.counters[key] ?? 0) + 1;
    s.counters[key] = n;
    return n;
  },
});

/** `timezone` defaults to UTC so fixtures that reason about "midnight" read sim UTC days; pass an IANA zone to
 * test account-local days. */
export function workspaceWithGoogle(opts: { seed?: number; brand?: string; funds?: number; timezone?: string; start?: string } = {}): { state: SimState; customerId: string } {
  let s = createWorkspace({ seed: opts.seed ?? 7, ...(opts.start ? { start: opts.start } : {}) });
  const b = apply(s, { type: "brand.addFictional", payload: { templateId: opts.brand ?? "northloop" }, actor: "system" });
  if (!b.ok) throw new Error(`brand: ${b.error?.message}`);
  s = b.state;
  const brandId = Object.keys(s.brands)[0]!;
  const a = apply<{ id: string }>(s, { type: "account.create", payload: { platform: "google", name: "Test Ads", brandId, startingFunds: opts.funds ?? 100_000, timezone: opts.timezone ?? "UTC" }, actor: "system" });
  if (!a.ok) throw new Error(`account: ${a.error?.message}`);
  s = a.state;
  const customerId = a.data!.id;
  const c = ensureCustomer(s, customerId);
  c.googleTag.installed = true;
  c.googleTag.installedAt = s.now;
  c.googleTag.coverage = 1;
  c.advertiserVerification = { status: "VERIFIED", dueAt: null, verifiedName: "Test Ads LLC" };
  c.conversionGoals = [{ category: "PURCHASE", origin: "WEBSITE", biddable: true }];
  const caId = googleId(ctxOf(s), "conversionAction");
  s.google.conversionActions[caId] = {
    id: caId, customerId, name: "Purchase", category: "PURCHASE", origin: "WEBSITE", source: "WEBPAGE", status: "ENABLED", primaryForGoal: true, countingType: "MANY_PER_CLICK",
    value: { mode: "DIFFERENT_VALUES", defaultValue: 1, currencyCode: "USD", alwaysUseDefault: false }, clickThroughLookbackWindowDays: 30, engagedViewLookbackWindowDays: 3, viewThroughLookbackWindowDays: 1,
    attributionModel: "DATA_DRIVEN", enhancedConversions: false, reportsNewCustomers: false, phoneCallDurationSeconds: null, tagSnippetLabel: null, trackingStatus: "UNVERIFIED", lastConversionAt: null, createdAt: s.now, updatedAt: s.now,
  };
  return { state: s, customerId };
}

export interface SearchCampaignOpts {
  name?: string;
  type?: GoogleCampaignType;
  budget?: number;
  bidding?: GoogleBidStrategyType;
  targetCpa?: number | null;
  targetRoas?: number | null;
  keywords?: Array<{ text: string; matchType: KeywordMatchType; cpcBid?: number | null }>;
  negatives?: Array<{ text: string; matchType: KeywordMatchType }>;
  adGroupCpc?: number;
  aiMax?: boolean;
  partners?: boolean;
  learning?: boolean;
  sharedBudgetId?: string;
}

export function addSearchCampaign(s: SimState, customerId: string, o: SearchCampaignOpts = {}): { campaignId: string; adGroupId: string; budgetId: string; keywordIds: string[]; adId: string } {
  const ctx = ctxOf(s);
  const type = o.type ?? "SEARCH";
  const budgetId = o.sharedBudgetId ?? googleId(ctx, "budget");
  if (!o.sharedBudgetId)
    s.google.budgets[budgetId] = { id: budgetId, customerId, name: `Budget ${budgetId}`, status: "ENABLED", period: "DAILY", amount: o.budget ?? 50, totalAmount: null, explicitlyShared: false, deliveryMethod: "STANDARD", serving: { spentToday: 0, spentThisMonth: 0, spentTotal: 0, limited: false, recommendedAmount: null, recommendedImpact: null }, createdAt: s.now };
  const id = googleId(ctx, "campaign");
  const bidding = defaultBidding(o.bidding ?? "MANUAL_CPC");
  bidding.targetCpa = o.targetCpa ?? null;
  bidding.targetRoas = o.targetRoas ?? null;
  const ts = defaultTypeSettings(type, "STANDARD");
  if (ts.search) ts.search.aiMax.enabled = o.aiMax ?? false;
  if (o.partners === false) ts.networkSettings.targetSearchNetwork = false;
  ts.networkSettings.targetContentNetwork = false;
  const serving = defaultCampaignServing();
  if (o.learning) serving.bidStrategy.status = "LEARNING_NEW";
  const c: GoogleCampaign = {
    id, customerId, name: o.name ?? `Search ${id}`, status: "ENABLED", type, subtype: "STANDARD", objective: "SALES", isDraft: false, budgetId, bidding,
    conversionGoals: { useAccountDefault: true, goals: [], customGoalId: null, customerAcquisition: null }, startDate: accountDate(s, customerId), endDate: null,
    networkSettings: ts.networkSettings, geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE_OR_INTEREST", negativeGeoTargetType: "PRESENCE" }, adRotation: "OPTIMIZE", trackingTemplate: null, finalUrlSuffix: null,
    customParameters: [], frequencyCaps: [], inventoryType: null, sharedSetIds: [], labelIds: [], pageFeedAssetSetIds: [], seasonalityAdjustments: [],
    search: ts.search, performanceMax: ts.performanceMax, demandGen: ts.demandGen, shopping: ts.shopping, video: ts.video, display: ts.display, app: ts.app, experiment: null, createdAt: s.now, updatedAt: s.now, serving,
  };
  s.google.campaigns[id] = c;
  const loc = googleId(ctx, "campaignCriterion");
  s.google.campaignCriteria[loc] = { id: loc, customerId, campaignId: id, negative: false, status: "ENABLED", target: { kind: "LOCATION", geoTargetConstantId: 2840 }, bidModifier: null, createdAt: s.now };
  const adGroupId = googleId(ctx, "adGroup");
  s.google.adGroups[adGroupId] = {
    id: adGroupId, customerId, campaignId: id, name: "Ad group 1", status: "ENABLED", type: "SEARCH_STANDARD", cpcBid: o.adGroupCpc ?? 1.5, cpmBid: null, cpvBid: null, targetCpa: null, targetRoas: null, adRotation: "OPTIMIZE",
    trackingTemplate: null, finalUrlSuffix: null, audienceTargetingMode: "OBSERVATION", optimizedTargeting: false, aiMax: o.aiMax ? { searchTermMatching: true, brandInclusionSetIds: [], locationsOfInterest: [], urlInclusions: [] } : null, demandGen: null, labelIds: [], createdAt: s.now, updatedAt: s.now, serving: { lastServedAt: null },
  };
  const brand = s.brands[s.accounts[customerId]!.brandId]!;
  const adId = googleId(ctx, "ad");
  s.google.ads[adId] = {
    id: adId, customerId, campaignId: id, adGroupId, type: "RESPONSIVE_SEARCH_AD", status: "ENABLED", name: null, finalUrls: [brand.website], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null,
    policy: approvedPolicy(), adStrength: "GOOD", adStrengthActionItems: [], labelIds: [], replacedAdId: null, createdAt: s.now, updatedAt: s.now,
    headlines: ["Puffer Jackets For Winter", "Recycled Rain Jackets", "Shop Northloop Outerwear", "Free Returns On All Orders", "Waterproof Rain Shell"].map((text) => ({ text, pinnedField: null })),
    descriptions: ["Weatherproof jackets made from recycled fabrics. Free shipping and returns.", "Shop puffers, rain shells and fleece built to last. Order today."].map((text) => ({ text, pinnedField: null })),
    path1: "jackets", path2: null, generatedHeadlines: [], generatedDescriptions: [],
  };
  const keywordIds: string[] = [];
  const kws = o.keywords ?? [{ text: "puffer jacket", matchType: "PHRASE" }, { text: "rain jacket", matchType: "EXACT" }, { text: "winter jacket", matchType: "BROAD" }];
  const mk = (negative: boolean, text: string, matchType: KeywordMatchType, cpcBid: number | null = null): GoogleAdGroupCriterion => ({
    id: googleId(ctx, "criterion"), customerId, campaignId: id, adGroupId, negative, status: "ENABLED", target: { kind: "KEYWORD", text, matchType }, cpcBid, bidModifier: null, finalUrls: [], finalMobileUrls: [],
    trackingTemplate: null, finalUrlSuffix: null, labelIds: [], policy: null, quality: null, servingStatus: null, lastImpressionAt: null, source: "USER", createdAt: s.now, updatedAt: s.now,
  });
  for (const k of kws) {
    const crit = mk(false, k.text, k.matchType, k.cpcBid ?? null);
    s.google.adGroupCriteria[crit.id] = crit;
    keywordIds.push(crit.id);
  }
  for (const n of o.negatives ?? []) {
    const crit = mk(true, n.text, n.matchType);
    s.google.adGroupCriteria[crit.id] = crit;
  }
  return { campaignId: id, adGroupId, budgetId, keywordIds, adId };
}

/** Merchant Center account linked to the customer with the brand's catalog as approved products. */
export function addMerchant(s: SimState, customerId: string, opts: { disapproveFirst?: number } = {}): string {
  const ctx = ctxOf(s);
  const merchantId = googleId(ctx, "merchant");
  const brand = s.brands[s.accounts[customerId]!.brandId]!;
  s.google.merchant.accounts[merchantId] = {
    id: merchantId, name: brand.name, businessName: brand.name, website: brand.website, websiteVerified: true, websiteClaimed: true, shippingConfigured: true, returnPolicyConfigured: true, taxConfigured: true, phoneVerified: true,
    programs: { freeListings: true, shoppingAds: true, localInventoryAds: false }, linkedCustomerIds: [customerId], pendingLinkCustomerIds: [], status: "ACTIVE", accountIssues: [], reviewRequest: null, createdAt: s.now,
  };
  s.google.customers[customerId]!.links.merchantCenterIds.push(merchantId);
  const dsId = googleId(ctx, "dataSource");
  s.google.merchant.dataSources[dsId] = { id: dsId, merchantId, name: "Primary feed", type: "PRIMARY", input: "FILE_UPLOAD", feedLabel: "US", contentLanguage: "en", countries: ["US"], fetchSchedule: null, fileName: "products.xml", lastProcessedAt: s.now, lastProcessStatus: "SUCCESS", itemsTotal: 0, itemsWithIssues: 0, createdAt: s.now };
  (brand.catalog ?? []).forEach((p, i) => {
    const key = `${merchantId}:US:${p.sku}`;
    const bad = i < (opts.disapproveFirst ?? 0);
    s.google.merchant.products[key] = {
      key, merchantId, dataSourceId: dsId, offerId: p.sku, feedLabel: "US", contentLanguage: "en", channel: "ONLINE", title: p.title, description: p.description, link: `${brand.website}/products/${p.sku}`, imageLink: `${brand.website}/img/${p.sku}.jpg`, additionalImageLinks: [],
      image: { width: 1000, height: 1000, hasPromotionalOverlay: false }, price: p.price, salePrice: p.salePrice ?? null, landingPagePrice: null, availability: p.availability, condition: p.condition, brand: p.brand, gtin: p.gtin ?? null, mpn: null, identifierExists: true,
      googleProductCategory: p.googleProductCategory, productTypes: [p.productType], itemGroupId: null, color: null, size: null, gender: null, ageGroup: null, customLabels: [null, null, null, null, null], shippingPrice: null, costOfGoodsSold: null,
      status: { shoppingAds: bad ? "NOT_APPROVED" : "APPROVED", freeListings: bad ? "NOT_APPROVED" : "APPROVED" }, issues: bad ? [{ code: "price_mismatch", severity: "DISAPPROVED", attribute: "price", title: "Mismatched value (page crawl) [price]", detail: "", destinations: [], resolution: "MERCHANT_ACTION", documentationUrl: "", deadline: null }] : [],
      insights: null, expiresAt: new Date(Date.parse(s.now) + 90 * 86_400_000).toISOString(), createdAt: s.now, updatedAt: s.now,
    };
  });
  return merchantId;
}

/** Performance Max campaign with one asset group (optionally feed-based) and some linked assets. */
export function addPmaxCampaign(s: SimState, customerId: string, o: { budget?: number; merchantId?: string; bidding?: GoogleBidStrategyType; videos?: boolean } = {}): { campaignId: string; assetGroupId: string } {
  const r = addSearchCampaign(s, customerId, { type: "PERFORMANCE_MAX", budget: o.budget ?? 80, bidding: o.bidding ?? "MAXIMIZE_CONVERSION_VALUE", keywords: [] });
  const c = s.google.campaigns[r.campaignId]!;
  if (o.merchantId && c.performanceMax) c.performanceMax.merchant = { merchantId: o.merchantId, feedLabel: "US", enableLocal: false };
  delete s.google.adGroups[r.adGroupId];
  delete s.google.ads[r.adId];
  const ctx = ctxOf(s);
  const agId = googleId(ctx, "assetGroup");
  const brand = s.brands[s.accounts[customerId]!.brandId]!;
  s.google.assetGroups[agId] = { id: agId, customerId, campaignId: c.id, name: "Asset group 1", status: "ENABLED", finalUrls: [brand.website], finalMobileUrls: [], path1: null, path2: null, adStrength: "GOOD", adStrengthActionItems: [], createdAt: s.now, updatedAt: s.now };
  const link = (fieldType: "HEADLINE" | "MARKETING_IMAGE" | "YOUTUBE_VIDEO", data: import("../types.ts").GoogleAssetData) => {
    const aid = googleId(ctx, "asset");
    s.google.assets[aid] = { id: aid, customerId, name: null, type: data.type, data, source: "ADVERTISER", policy: approvedPolicy(), createdAt: s.now, updatedAt: s.now };
    const lid = googleId(ctx, "assetLink");
    s.google.assetLinks[lid] = { id: lid, customerId, assetId: aid, level: "ASSET_GROUP", ownerId: agId, fieldType, status: "ENABLED", source: "ADVERTISER", performanceLabel: "PENDING", createdAt: s.now };
  };
  link("HEADLINE", { type: "TEXT", text: "Weatherproof Outerwear" });
  link("MARKETING_IMAGE", { type: "IMAGE", image: { width: 1200, height: 628, fileSizeBytes: 100_000, mimeType: "image/jpeg", alt: "Hero", placeholder: { background: "#000", foreground: "#fff", glyph: "N" } } });
  if (o.videos) link("YOUTUBE_VIDEO", { type: "YOUTUBE_VIDEO", youtubeVideoId: "abc123def45", title: "Brand film", durationSeconds: 30, orientation: "LANDSCAPE" });
  const sid = googleId(ctx, "assetGroupSignal");
  s.google.assetGroupSignals[sid] = { id: sid, customerId, campaignId: c.id, assetGroupId: agId, signal: { kind: "SEARCH_THEME", text: "rain jacket" }, approvalStatus: "APPROVED", createdAt: s.now };
  return { campaignId: c.id, assetGroupId: agId };
}

/** Standard Shopping campaign with one product ad group (no listing tree = all products). */
export function addShoppingCampaign(s: SimState, customerId: string, merchantId: string, o: { budget?: number; cpc?: number; priority?: 0 | 1 | 2 } = {}): { campaignId: string; adGroupId: string } {
  const r = addSearchCampaign(s, customerId, { type: "SHOPPING", budget: o.budget ?? 60, bidding: "MANUAL_CPC", keywords: [], adGroupCpc: o.cpc ?? 0.8 });
  const c = s.google.campaigns[r.campaignId]!;
  c.shopping = { merchantId, feedLabel: "US", campaignPriority: o.priority ?? 0, enableLocal: false, inventoryFilter: [] };
  const ag = s.google.adGroups[r.adGroupId]!;
  ag.type = "SHOPPING_PRODUCT_ADS";
  const ad = s.google.ads[r.adId]!;
  s.google.ads[r.adId] = { id: ad.id, customerId, campaignId: c.id, adGroupId: r.adGroupId, type: "SHOPPING_PRODUCT_AD", status: "ENABLED", name: null, finalUrls: [], finalMobileUrls: [], trackingTemplate: null, finalUrlSuffix: null, policy: approvedPolicy(), adStrength: "UNSPECIFIED", adStrengthActionItems: [], labelIds: [], replacedAdId: null, createdAt: s.now, updatedAt: s.now };
  return { campaignId: c.id, adGroupId: r.adGroupId };
}

/** Display / Demand Gen / Video campaign with one ad group and one ad of a fitting type. */
export function addMediaCampaign(s: SimState, customerId: string, type: "DISPLAY" | "DEMAND_GEN" | "VIDEO", o: { budget?: number; bidding?: GoogleBidStrategyType; subtype?: import("../types.ts").GoogleCampaignSubtype; targetCpv?: number; targetCpm?: number } = {}): { campaignId: string; adGroupId: string } {
  const r = addSearchCampaign(s, customerId, { type, budget: o.budget ?? 40, bidding: o.bidding ?? (type === "VIDEO" ? "TARGET_CPV" : "MAXIMIZE_CONVERSIONS"), keywords: [] });
  const c = s.google.campaigns[r.campaignId]!;
  if (type === "VIDEO") {
    c.subtype = o.subtype ?? "VIDEO_VIEWS";
    const ts = defaultTypeSettings("VIDEO", c.subtype);
    c.video = ts.video;
    c.bidding.targetCpv = o.targetCpv ?? 0.05;
    c.bidding.targetCpm = o.targetCpm ?? null;
  }
  const ag = s.google.adGroups[r.adGroupId]!;
  ag.type = type === "DISPLAY" ? "DISPLAY_STANDARD" : type === "DEMAND_GEN" ? "DEMAND_GEN" : "VIDEO_RESPONSIVE";
  ag.optimizedTargeting = type !== "VIDEO";
  if (type === "DEMAND_GEN") ag.demandGen = { channelControls: { strategy: "ALL_CHANNELS", selected: { youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: true, gmail: true, display: true, maps: true } }, locations: [], languages: [] };
  const ad = s.google.ads[r.adId]!;
  (ad as { type: string }).type = type === "DISPLAY" ? "RESPONSIVE_DISPLAY_AD" : type === "DEMAND_GEN" ? "DEMAND_GEN_MULTI_ASSET_AD" : "VIDEO_RESPONSIVE_AD";
  return { campaignId: c.id, adGroupId: r.adGroupId };
}
