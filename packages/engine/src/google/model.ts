// OWNER: google-spec. Shared helpers for every Google team: ids, state factory, getters, errors, change history,
// derived statuses (Status column inputs), Ad Strength, text length rules.
// Pure functions only. Determinism: ids come from ctx.nextId, times from ctx.now / state.now.

import { fail, type Ctx, type SimState } from "../core/types.ts";
import { type ISODate, type ISODateTime } from "../core/time.ts";
import type {
  GoogleAd,
  GoogleAdGroup,
  GoogleAdGroupCriterion,
  GoogleAdStrength,
  GoogleAsset,
  GoogleAssetGroup,
  GoogleAssetGroupSignal,
  GoogleAssetLink,
  GoogleBidStrategyServing,
  GoogleBudget,
  GoogleCampaign,
  GoogleCampaignBidding,
  GoogleCampaignCriterion,
  GoogleCampaignPrimaryStatus,
  GoogleCampaignPrimaryStatusReason,
  GoogleCampaignServing,
  GoogleCampaignSubtype,
  GoogleCampaignType,
  GoogleChangeEvent,
  GoogleCustomer,
  GoogleKeywordServingStatus,
  GoogleListingGroup,
  GooglePolicySummary,
  GoogleResponsiveSearchAd,
  GoogleState,
  KeywordMatchType,
} from "./types.ts";
import { CAMPAIGN_REASON_PRECEDENCE, CAMPAIGN_STATUS_REASON, CAMPAIGN_PRIMARY_STATUS, adApprovalKey } from "./spec/statuses.ts";
import { GOOGLE_ERRORS, formatErrorMessage, platformCode, type GoogleErrorKey } from "./spec/errors.ts";
import { KEYWORD_TEXT_RULES, MATCH_TYPES } from "./spec/keywords.ts";
import { PMAX_AD_STRENGTH_MODEL, PMAX_ASSET_GROUP_LIMITS, RSA_AD_STRENGTH_MODEL, RSA_LIMITS } from "./spec/ads.ts";
import { DAILY_BUDGET } from "./spec/budgets.ts";
import { SIM_LIMITS } from "./spec/limits.ts";
import { SIM_USER, SYSTEM_ACTORS } from "./spec/account.ts";
import { CAMPAIGN_TYPES, DEMAND_GEN_DISPLAY_CHANGE, demandGenDefaultContentNetwork } from "./spec/campaign-types.ts";
import { accountDate } from "../core/clock.ts";

// ---------------------------------------------------------------------------------------------
// State factory
// ---------------------------------------------------------------------------------------------

export function emptyGoogleState(): GoogleState {
  return {
    version: 1,
    customers: {},
    campaigns: {},
    budgets: {},
    biddingStrategies: {},
    adGroups: {},
    ads: {},
    adGroupCriteria: {},
    campaignCriteria: {},
    sharedSets: {},
    sharedCriteria: {},
    assets: {},
    assetLinks: {},
    assetGroups: {},
    listingGroups: {},
    assetGroupSignals: {},
    audiences: {},
    userLists: {},
    customSegments: {},
    conversionActions: {},
    customConversionGoals: {},
    experiments: {},
    recommendations: {},
    labels: {},
    keywordPlans: {},
    merchant: { accounts: {}, dataSources: {}, products: {} },
    changeHistory: [],
    runtime: { campaigns: {}, entities: {}, customers: {}, lastTickAt: null },
  };
}

// ---------------------------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------------------------

/** Id kinds and their Google-like numeric shape (base, stride). Strides are odd so ids look irregular but stay unique. */
export const ID_SHAPES = {
  campaign: { base: 21_000_000_000, stride: 7_919_411 }, // 11 digits, e.g. 21007919411
  budget: { base: 13_000_000_000, stride: 4_093_397 },
  biddingStrategy: { base: 9_000_000_000, stride: 2_750_159 }, // 10 digits
  adGroup: { base: 150_000_000_000, stride: 39_916_801 }, // 12 digits
  ad: { base: 690_000_000_000, stride: 59_969_537 }, // 12 digits
  criterion: { base: 300_000_000_000, stride: 15_485_863 }, // keyword ids look like 12 digits
  campaignCriterion: { base: 1_000_000, stride: 1 }, // campaign criteria ids are small in Google (location ids are criterion ids); sim keeps them simple
  sharedSet: { base: 10_000_000_000, stride: 1_299_709 },
  sharedCriterion: { base: 400_000_000_000, stride: 15_485_867 },
  asset: { base: 190_000_000_000, stride: 32_452_843 },
  assetLink: { base: 1, stride: 1 },
  assetGroup: { base: 6_400_000_000, stride: 1_046_527 },
  listingGroup: { base: 1, stride: 1 },
  assetGroupSignal: { base: 1, stride: 1 },
  audience: { base: 1_000_000, stride: 7 },
  userList: { base: 8_900_000_000, stride: 982_451 },
  customSegment: { base: 790_000_000, stride: 104_729 },
  conversionAction: { base: 6_500_000_000, stride: 203_807 },
  customConversionGoal: { base: 1_000, stride: 1 },
  experiment: { base: 3_200_000_000, stride: 611_953 },
  recommendation: { base: 1, stride: 1 },
  label: { base: 21_000_000, stride: 9_973 },
  keywordPlan: { base: 300_000_000, stride: 104_723 },
  changeEvent: { base: 1, stride: 1 },
  merchant: { base: 5_300_000_000, stride: 15_485_863 },
  dataSource: { base: 10_000_000_000, stride: 179_424 },
  transaction: { base: 1_000_000, stride: 13 },
  alert: { base: 1, stride: 1 },
} as const;
export type GoogleIdKind = keyof typeof ID_SHAPES;

/** Deterministic Google-style numeric id (string). Uses counter `google:<kind>`. */
export function googleId(ctx: Pick<Ctx, "nextId">, kind: GoogleIdKind): string {
  const n = ctx.nextId(`google:${kind}`);
  const s = ID_SHAPES[kind];
  return String(s.base + n * s.stride);
}

/** Customer id without dashes ("1234567890"), as used in API resource names. */
export const customerIdDigits = (customerId: string): string => customerId.replace(/-/g, "");

/** API-style resource name, e.g. customers/1234567890/campaigns/21007919411. */
export function resourceName(kind: string, customerId: string, ...ids: string[]): string {
  return `customers/${customerIdDigits(customerId)}/${kind}/${ids.join("~")}`;
}

// ---------------------------------------------------------------------------------------------
// Money & text
// ---------------------------------------------------------------------------------------------

export const roundMoney = (v: number): number => Math.round(v * 100) / 100;
export const toMicros = (v: number): number => Math.round(v * 1_000_000);
export const fromMicros = (m: number): number => m / 1_000_000;
/** True if value has at most 2 decimals (currency minimum unit). */
export const isCurrencyUnit = (v: number): boolean => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;

export function formatMoney(v: number): string {
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Google counts double-width characters (CJK, full-width) as 2 toward limits. */
export function textLength(text: string): number {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe4f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6);
    n += wide ? 2 : 1;
  }
  return n;
}

/** Default text inside dynamic insertion counts, the syntax doesn't: "{KeyWord:Running Shoes} Sale" -> 18. */
export function displayTextLength(text: string): number {
  return textLength(text.replace(/\{(?:KeyWord|Keyword|keyword|KEYWord|KEYWORD):([^}]*)\}/g, "$1").replace(/\{LOCATION\([^)]*\):?([^}]*)\}/g, "$1"));
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export interface GoogleFailOptions {
  field?: string;
  params?: Record<string, string | number>;
  /** Override the catalog message (keep Google-like). */
  message?: string;
}

/** Reject a command with a Google Ads-shaped error. platformCode = "CATEGORY.ENUM". */
export function googleFail(key: GoogleErrorKey, opts: GoogleFailOptions = {}): never {
  const spec = GOOGLE_ERRORS[key];
  const message = opts.message ?? formatErrorMessage(spec.message, opts.params);
  return fail({
    code: spec.simCode,
    message,
    platformCode: platformCode(key),
    field: opts.field,
    title: "title" in spec ? spec.title : undefined,
    transient: "transient" in spec ? spec.transient : undefined,
  });
}

// ---------------------------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------------------------

/** Deterministic AW conversion id from the customer id. */
export function googleTagId(customerId: string): string {
  return `AW-1${customerIdDigits(customerId).padStart(10, "0")}`;
}

/** Create the Google customer record for a Google AdAccount on first use. Returns it. */
export function ensureCustomer(draft: SimState, accountId: string): GoogleCustomer {
  const g = draft.google;
  const existing = g.customers[accountId];
  if (existing) return existing;
  const acct = draft.accounts[accountId];
  if (!acct || acct.platform !== "google") return googleFail("CUSTOMER_NOT_FOUND", { params: { id: accountId }, field: "customerId" });
  const digits = customerIdDigits(accountId);
  const c: GoogleCustomer = {
    id: accountId,
    descriptiveName: acct.name,
    currencyCode: "USD",
    timeZone: acct.timezone,
    status: "ENABLED",
    expertMode: true,
    autoTaggingEnabled: true,
    trackingTemplate: null,
    finalUrlSuffix: null,
    settings: {
      defaultLocationTargetType: "PRESENCE_OR_INTEREST",
      callReportingEnabled: true,
      customerDataTermsAccepted: false,
      customerMatchEligible: false,
      enhancedConversions: { web: false, leads: false, method: null },
      consentMode: { status: "NOT_SET_UP", consentRate: 0.7 },
      defaultAttributionModel: "DATA_DRIVEN",
      brand: { businessName: null, logoAssetId: null },
      adSuggestionsEnabled: false,
      automatedAssets: { dynamicSitelinks: true, dynamicCallouts: true, dynamicStructuredSnippets: true, dynamicImages: true, businessLogoAndName: true },
    },
    billing: {
      paymentsProfileName: acct.name,
      paymentsProfileId: `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(6, 10)}`,
      paymentsAccountId: `${digits.slice(0, 4)}-${digits.slice(2, 6)}-${digits.slice(4, 8)}-${digits.slice(6, 10)}`,
      setup: "AUTOMATIC",
      paymentMethod: { kind: "PAPER_MONEY", label: "Paper money card", last4: digits.slice(-4) },
      paymentThreshold: 50,
      unbilledCost: 0,
      transactions: [],
      promotions: [],
      issue: null,
    },
    access: {
      users: [{ email: SIM_USER.email, name: SIM_USER.name, accessLevel: "ADMIN", status: "ACTIVE", invitedAt: acct.createdAt, isYou: true }],
      managers: [],
      require2sv: false,
    },
    advertiserVerification: { status: "NOT_STARTED", dueAt: null, verifiedName: null },
    googleTag: { tagId: googleTagId(accountId), installed: false, installedAt: null, coverage: 0, lastHitAt: null },
    conversionGoals: [],
    accountNegativeKeywordSetId: null,
    accountPlacementExclusionSetId: null,
    contentSuitability: { inventoryType: "STANDARD", excludedContentLabels: [], excludedContentTypes: [] },
    links: { merchantCenterIds: [], ga4PropertyIds: [], youtubeChannelIds: [], appIds: [], businessProfileId: null },
    autoApplyRecommendationTypes: [],
    optimizationScore: null,
    alerts: [],
    onboarding: { completed: false, skippedGuidedFlow: false },
    createdAt: acct.createdAt,
  };
  g.customers[accountId] = c;
  return c;
}

/** True if the customer can accept edits (suspended/closed accounts are read-only). */
export function assertCustomerWritable(c: GoogleCustomer): void {
  if (c.status === "SUSPENDED") googleFail("ACCOUNT_SUSPENDED");
  if (c.status === "CANCELED" || c.status === "CLOSED") googleFail("CUSTOMER_NOT_ENABLED");
}

// ---------------------------------------------------------------------------------------------
// Getters (throw Google-shaped not-found errors)
// ---------------------------------------------------------------------------------------------

function must<T>(v: T | undefined, entity: string, field?: string): T {
  if (v === undefined) return googleFail("RESOURCE_NOT_FOUND", { params: { entity }, field });
  return v;
}

export const getCustomer = (s: SimState, id: string): GoogleCustomer => must(s.google.customers[id], "account", "customerId");
export const getCampaign = (s: SimState, id: string): GoogleCampaign => must(s.google.campaigns[id], "campaign", "campaignId");
export const getAdGroup = (s: SimState, id: string): GoogleAdGroup => must(s.google.adGroups[id], "ad group", "adGroupId");
export const getAd = (s: SimState, id: string): GoogleAd => must(s.google.ads[id], "ad", "adId");
export const getBudget = (s: SimState, id: string): GoogleBudget => must(s.google.budgets[id], "budget", "budgetId");
export const getAdGroupCriterion = (s: SimState, id: string): GoogleAdGroupCriterion => must(s.google.adGroupCriteria[id], "criterion", "criterionId");
export const getCampaignCriterion = (s: SimState, id: string): GoogleCampaignCriterion => must(s.google.campaignCriteria[id], "criterion", "criterionId");
export const getAsset = (s: SimState, id: string): GoogleAsset => must(s.google.assets[id], "asset", "assetId");
export const getAssetGroup = (s: SimState, id: string): GoogleAssetGroup => must(s.google.assetGroups[id], "asset group", "assetGroupId");

/** Non-removed campaigns of a customer (pass includeRemoved for "All"). */
export function campaignsOf(s: SimState, customerId: string, includeRemoved = false): GoogleCampaign[] {
  return Object.values(s.google.campaigns).filter((c) => c.customerId === customerId && (includeRemoved || c.status !== "REMOVED"));
}
export function adGroupsOf(s: SimState, campaignId: string, includeRemoved = false): GoogleAdGroup[] {
  return Object.values(s.google.adGroups).filter((a) => a.campaignId === campaignId && (includeRemoved || a.status !== "REMOVED"));
}
export function adsOf(s: SimState, adGroupId: string, includeRemoved = false): GoogleAd[] {
  return Object.values(s.google.ads).filter((a) => a.adGroupId === adGroupId && (includeRemoved || a.status !== "REMOVED"));
}
export function keywordsOf(s: SimState, adGroupId: string, opts: { negative?: boolean; includeRemoved?: boolean } = {}): GoogleAdGroupCriterion[] {
  return Object.values(s.google.adGroupCriteria).filter(
    (k) => k.adGroupId === adGroupId && k.target.kind === "KEYWORD" && k.negative === (opts.negative ?? false) && (opts.includeRemoved || k.status !== "REMOVED"),
  );
}
export function campaignCriteriaOf(s: SimState, campaignId: string, kind?: GoogleCampaignCriterion["target"]["kind"]): GoogleCampaignCriterion[] {
  return Object.values(s.google.campaignCriteria).filter((c) => c.campaignId === campaignId && c.status !== "REMOVED" && (!kind || c.target.kind === kind));
}
export function assetGroupsOf(s: SimState, campaignId: string, includeRemoved = false): GoogleAssetGroup[] {
  return Object.values(s.google.assetGroups).filter((a) => a.campaignId === campaignId && (includeRemoved || a.status !== "REMOVED"));
}
export function assetLinksOf(s: SimState, level: GoogleAssetLink["level"], ownerId: string, includeRemoved = false): GoogleAssetLink[] {
  return Object.values(s.google.assetLinks).filter((l) => l.level === level && l.ownerId === ownerId && (includeRemoved || l.status !== "REMOVED"));
}
export function listingGroupsOf(s: SimState, ownerKind: GoogleListingGroup["ownerKind"], ownerId: string): GoogleListingGroup[] {
  return Object.values(s.google.listingGroups).filter((l) => l.ownerKind === ownerKind && l.ownerId === ownerId);
}
export function signalsOf(s: SimState, assetGroupId: string): GoogleAssetGroupSignal[] {
  return Object.values(s.google.assetGroupSignals).filter((x) => x.assetGroupId === assetGroupId);
}
export function campaignsUsingBudget(s: SimState, budgetId: string): GoogleCampaign[] {
  return Object.values(s.google.campaigns).filter((c) => c.budgetId === budgetId && c.status !== "REMOVED");
}
export function campaignsUsingPortfolio(s: SimState, strategyId: string): GoogleCampaign[] {
  return Object.values(s.google.campaigns).filter((c) => c.bidding.portfolioId === strategyId && c.status !== "REMOVED");
}

// ---------------------------------------------------------------------------------------------
// Defaults for new entities
// ---------------------------------------------------------------------------------------------

export function pendingPolicy(now: ISODateTime | null = null): GooglePolicySummary {
  return { reviewStatus: "REVIEW_IN_PROGRESS", approvalStatus: "UNKNOWN", topics: [], reviewStartedAt: now, reviewCompletesAt: null, pendingOutcome: null, appeal: null };
}

export function approvedPolicy(): GooglePolicySummary {
  return { reviewStatus: "REVIEWED", approvalStatus: "APPROVED", topics: [], reviewStartedAt: null, reviewCompletesAt: null, pendingOutcome: null, appeal: null };
}

export function defaultBidStrategyServing(): GoogleBidStrategyServing {
  return { status: "ENABLED", reasons: [], learningStartedAt: null, learningEndsAt: null };
}

export function defaultCampaignServing(): GoogleCampaignServing {
  return { limitedByBudget: false, bidStrategy: defaultBidStrategyServing(), searchLostIsBudget: null, lastServedAt: null, optimizationScore: null, blockers: [], firstServedDate: null };
}

export function defaultBidding(type: GoogleCampaignBidding["type"]): GoogleCampaignBidding {
  return {
    type,
    portfolioId: null,
    focus: null,
    appBiddingFocus: null,
    targetCpa: null,
    targetRoas: null,
    targetImpressionShare: type === "TARGET_IMPRESSION_SHARE" ? { location: "ANYWHERE_ON_PAGE", fraction: 0.65, maxCpcBidLimit: null } : null,
    maxCpcBidLimit: null,
    minCpcBidLimit: null,
    enhancedCpcEnabled: false,
    targetCpm: null,
    targetCpv: null,
    targetCpc: null,
    exploration: null,
  };
}

/** Type-specific settings with Google's defaults for a new campaign. Exactly one block is non-null. */
export function defaultTypeSettings(type: GoogleCampaignType, subtype: GoogleCampaignSubtype, opts: { date?: string } = {}): Pick<GoogleCampaign, "search" | "performanceMax" | "demandGen" | "shopping" | "video" | "display" | "app" | "networkSettings"> {
  const none = { search: null, performanceMax: null, demandGen: null, shopping: null, video: null, display: null, app: null };
  switch (type) {
    case "SEARCH":
      return {
        ...none,
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: true, targetYouTube: false },
        search: {
          // AI Max is on by default for new Search campaigns in the UI (Help Center); API defaults differ (see SOURCES.aiMaxApi).
          aiMax: { enabled: true, textCustomization: true, finalUrlExpansion: true, urlExclusions: [], textGuidelines: { termExclusions: [], messagingRestrictions: [] }, brandInclusionSetIds: [], brandExclusionSetIds: [] },
          dynamicSearchAds: null,
          broadMatchForAllKeywords: false,
        },
      };
    case "PERFORMANCE_MAX":
      return {
        ...none,
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: true, targetYouTube: true },
        performanceMax: {
          merchant: null,
          finalUrlExpansion: true,
          urlExclusions: [],
          urlInclusions: [],
          assetAutomation: { textCustomization: true, imageEnhancement: true, videoEnhancement: true, landingPageImages: true, autoGeneratedVideos: true },
          brandGuidelines: { enabled: false, businessNameAssetId: null, logoAssetIds: [], mainColor: null, accentColor: null, font: null },
          brandExclusionSetIds: [],
          devices: [],
          ageRanges: [],
          genders: [],
          searchPartners: true,
          feedOnly: false,
        },
      };
    case "DEMAND_GEN":
      return {
        ...none,
        // target_content_network defaults to false before the week of Dec 1, 2026 and to true from then on (Display is
        // then controlled per ad group). Without a date (fixtures), the current default applies.
        networkSettings: { targetGoogleSearch: false, targetSearchNetwork: false, targetContentNetwork: opts.date === undefined ? DEMAND_GEN_DISPLAY_CHANGE.defaultFrom : demandGenDefaultContentNetwork(opts.date), targetYouTube: true },
        demandGen: { merchant: null, adGroupLevelTargeting: true },
      };
    case "SHOPPING":
      return {
        ...none,
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false, targetYouTube: true },
        shopping: { merchantId: "", feedLabel: null, campaignPriority: 0, enableLocal: false, inventoryFilter: [] },
      };
    case "VIDEO":
      return {
        ...none,
        networkSettings: { targetGoogleSearch: false, targetSearchNetwork: false, targetContentNetwork: true, targetYouTube: true },
        video: {
          youtubeChannelId: null,
          adFormats: subtype === "VIDEO_VIEWS" ? ["SKIPPABLE_IN_STREAM", "IN_FEED", "SHORTS"] : subtype === "VIDEO_REACH_NON_SKIPPABLE" ? ["NON_SKIPPABLE_IN_STREAM"] : ["BUMPER", "SKIPPABLE_IN_STREAM", "IN_FEED", "SHORTS"],
          targetFrequency: subtype === "VIDEO_REACH_TARGET_FREQUENCY" ? { count: 2, timeUnit: "WEEK" } : null,
          networks: { youtubeVideos: true, youtubeSearch: subtype === "VIDEO_VIEWS", videoPartners: true },
        },
      };
    case "DISPLAY":
      return {
        ...none,
        networkSettings: { targetGoogleSearch: false, targetSearchNetwork: false, targetContentNetwork: true, targetYouTube: false },
        display: { migrationNotice: true, optimizedTargetingDefault: true },
      };
    case "APP":
      return {
        ...none,
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: true, targetYouTube: true },
        app: { appId: "", appStore: "GOOGLE_PLAY", selectedConversionActionIds: [] },
      };
    case "LOCAL_SERVICES":
      // Pay-per-lead Local Services: Search and Maps only, keywordless (settings in campaign.localServices).
      return { ...none, networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetYouTube: false } };
  }
}

// ---------------------------------------------------------------------------------------------
// Change history
// ---------------------------------------------------------------------------------------------

export type ChangeInput = Omit<GoogleChangeEvent, "id" | "at" | "userEmail" | "clientType"> & Partial<Pick<GoogleChangeEvent, "userEmail" | "clientType">>;

/** Append a change event (bounded). Commands call this for every successful mutation. */
export function recordChange(draft: SimState, ctx: Pick<Ctx, "nextId" | "now" | "actor">, ev: ChangeInput): GoogleChangeEvent {
  const viaApi = ctx.actor === "api" || ctx.actor === "mcp" || ctx.actor === "cli";
  const isSystem = ctx.actor === "system" || ctx.actor === "scenario";
  const full: GoogleChangeEvent = {
    id: googleId(ctx, "changeEvent"),
    at: ctx.now,
    userEmail: ev.userEmail ?? (isSystem ? SYSTEM_ACTORS.system : viaApi ? `${SIM_USER.email} (${SYSTEM_ACTORS.api})` : SIM_USER.email),
    clientType: ev.clientType ?? (viaApi ? "GOOGLE_ADS_API" : isSystem ? "INTERNAL_TOOL" : "GOOGLE_ADS_WEB_CLIENT"),
    ...ev,
  };
  const h = draft.google.changeHistory;
  h.push(full);
  if (h.length > SIM_LIMITS.maxChangeEvents) h.splice(0, h.length - SIM_LIMITS.maxChangeEvents);
  return full;
}

/** Shallow diff of selected fields for change events. */
export function diffFields<T extends object>(before: T, after: T, fields: Array<keyof T>): { changedFields: string[]; oldValue: Record<string, unknown>; newValue: Record<string, unknown> } {
  const changedFields: string[] = [];
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  for (const f of fields) {
    if (JSON.stringify(before[f]) !== JSON.stringify(after[f])) {
      changedFields.push(String(f));
      oldValue[String(f)] = before[f];
      newValue[String(f)] = after[f];
    }
  }
  return { changedFields, oldValue, newValue };
}

// ---------------------------------------------------------------------------------------------
// Keyword helpers
// ---------------------------------------------------------------------------------------------

export const formatKeyword = (text: string, matchType: KeywordMatchType): string => MATCH_TYPES[matchType].format(text);

/** Normalize keyword text the way Google dedupes it (lowercase, collapse spaces). */
export const normalizeKeyword = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, " ");

/** Validate keyword text. Returns the error key + params or null. */
export function validateKeywordText(text: string): { key: GoogleErrorKey; params?: Record<string, string> } | null {
  const t = text.trim();
  if (!t) return { key: "KEYWORD_EMPTY" };
  if (textLength(t) > KEYWORD_TEXT_RULES.maxChars) return { key: "KEYWORD_TOO_LONG" };
  if (t.split(/\s+/).length > KEYWORD_TEXT_RULES.maxWords) return { key: "KEYWORD_TOO_MANY_WORDS" };
  const bad = KEYWORD_TEXT_RULES.invalidChars.filter((ch) => t.includes(ch));
  if (bad.length) return { key: "KEYWORD_INVALID_CHARS", params: { chars: bad.join(" ") } };
  return null;
}

// ---------------------------------------------------------------------------------------------
// Derived statuses (Status column inputs)
// ---------------------------------------------------------------------------------------------

export interface DerivedStatus<S extends string, R extends string> {
  status: S;
  reasons: R[];
  /** Label for the Status column. */
  label: string;
  tone: "green" | "yellow" | "red" | "grey";
}

/** Is the campaign inside its flight on `date`? */
export function campaignFlight(c: GoogleCampaign, date: ISODate): "PENDING" | "RUNNING" | "ENDED" {
  if (date < c.startDate) return "PENDING";
  if (c.endDate !== null && date > c.endDate) return "ENDED";
  return "RUNNING";
}

/** Compute the campaign primary status + reasons from config and delivery serving state. Pure read. */
export function campaignPrimaryStatus(s: SimState, campaignId: string): DerivedStatus<GoogleCampaignPrimaryStatus, GoogleCampaignPrimaryStatusReason> {
  const c = s.google.campaigns[campaignId];
  if (!c) return { status: "NOT_ELIGIBLE", reasons: [], label: "Not eligible", tone: "red" };
  const reasons = new Set<GoogleCampaignPrimaryStatusReason>();
  // Every enabled ad disapproved: nothing can serve, so this outranks bidding/budget reasons.
  let allAdsDisapproved = false;
  const today = accountDate(s, c.customerId);
  if (c.status === "REMOVED") reasons.add("CAMPAIGN_REMOVED");
  if (c.isDraft) reasons.add("CAMPAIGN_DRAFT");
  if (c.status === "PAUSED") reasons.add("CAMPAIGN_PAUSED");
  const flight = campaignFlight(c, today);
  if (flight === "ENDED") reasons.add("CAMPAIGN_ENDED");
  if (flight === "PENDING") reasons.add("CAMPAIGN_PENDING");
  const acct = s.accounts[c.customerId];
  if (acct && (acct.status === "unsettled" || acct.status === "disabled")) reasons.add("ACCOUNT_BILLING_ISSUE");
  const av = s.google.customers[c.customerId]?.advertiserVerification;
  if (av?.status === "PENDING_USER_ACTION" && av.dueAt && s.now > av.dueAt) reasons.add("ADVERTISER_VERIFICATION_OVERDUE");
  if (c.serving.blockers.some((b) => b === "MERCHANT_CENTER_SUSPENDED" || b === "NO_APPROVED_PRODUCTS" || b === "MERCHANT_CENTER_NOT_LINKED")) reasons.add("MERCHANT_CENTER_ISSUE");

  const spec = CAMPAIGN_TYPES[c.type];
  if (spec.hasAssetGroups) {
    const groups = assetGroupsOf(s, c.id);
    if (groups.length === 0) reasons.add("NO_ASSET_GROUPS");
    else if (groups.every((g) => g.status === "PAUSED")) reasons.add("ASSET_GROUPS_PAUSED");
  } else if (spec.hasAdGroups) {
    const groups = adGroupsOf(s, c.id);
    if (groups.length === 0) reasons.add("NO_AD_GROUPS");
    else if (groups.every((g) => g.status === "PAUSED")) reasons.add("AD_GROUPS_PAUSED");
    else {
      const active = groups.filter((g) => g.status === "ENABLED");
      const ads = active.flatMap((g) => adsOf(s, g.id));
      if (ads.length === 0) reasons.add("NO_AD_GROUP_ADS");
      else if (ads.every((a) => a.status === "PAUSED")) reasons.add("AD_GROUP_ADS_PAUSED");
      else {
        const enabledAds = ads.filter((a) => a.status === "ENABLED");
        const review = enabledAds.filter((a) => a.policy.reviewStatus === "REVIEW_IN_PROGRESS" && a.policy.approvalStatus === "UNKNOWN");
        const disapproved = enabledAds.filter((a) => a.policy.approvalStatus === "DISAPPROVED");
        const limited = enabledAds.filter((a) => a.policy.approvalStatus === "APPROVED_LIMITED" || a.policy.approvalStatus === "AREA_OF_INTEREST_ONLY");
        if (review.length > enabledAds.length / 2) reasons.add("MOST_ADS_UNDER_REVIEW");
        if (disapproved.length > 0) reasons.add("HAS_ADS_DISAPPROVED");
        if (enabledAds.length > 0 && disapproved.length === enabledAds.length) allAdsDisapproved = true;
        if (limited.length > 0) reasons.add("HAS_ADS_LIMITED_BY_POLICY");
      }
      if (spec.supportsKeywords && c.type === "SEARCH" && !(c.search?.aiMax.enabled && c.search.dynamicSearchAds)) {
        const kws = active.flatMap((g) => keywordsOf(s, g.id));
        if (kws.length === 0) reasons.add("NO_KEYWORDS");
        else if (kws.every((k) => k.status === "PAUSED")) reasons.add("KEYWORDS_PAUSED");
      }
    }
  }
  const bs = c.serving.bidStrategy.status;
  if (bs.startsWith("MISCONFIGURED")) reasons.add("BIDDING_STRATEGY_MISCONFIGURED");
  if (c.serving.limitedByBudget) reasons.add("BUDGET_CONSTRAINED");
  if (bs.startsWith("LEARNING") || bs === "MULTIPLE_LEARNING") reasons.add("BIDDING_STRATEGY_LEARNING");
  if (bs.startsWith("LIMITED") && bs !== "LIMITED_BY_BUDGET") reasons.add("BIDDING_STRATEGY_LIMITED");
  if (bs === "LIMITED_BY_INVENTORY") reasons.add("SEARCH_VOLUME_LIMITED");

  const ordered = CAMPAIGN_REASON_PRECEDENCE.filter((r) => reasons.has(r));
  for (const r of reasons) if (!ordered.includes(r)) ordered.push(r);
  if (ordered.length === 0) return { status: "ELIGIBLE", reasons: [], label: CAMPAIGN_PRIMARY_STATUS.ELIGIBLE.label, tone: "green" };
  if (allAdsDisapproved) {
    const blocking = new Set(["REMOVED", "PAUSED", "ENDED", "PENDING", "NOT_ELIGIBLE"]);
    const rest: GoogleCampaignPrimaryStatusReason[] = ordered.filter((r) => r !== "HAS_ADS_DISAPPROVED");
    const at = rest.findIndex((r) => !blocking.has(CAMPAIGN_STATUS_REASON[r].primary));
    rest.splice(at === -1 ? rest.length : at, 0, "HAS_ADS_DISAPPROVED");
    if (rest[0] === "HAS_ADS_DISAPPROVED")
      return { status: "NOT_ELIGIBLE", reasons: rest, label: "Not eligible: Ads disapproved", tone: CAMPAIGN_PRIMARY_STATUS.NOT_ELIGIBLE.tone };
    ordered.splice(0, ordered.length, ...rest);
  }
  const top = ordered[0]!;
  const info = CAMPAIGN_STATUS_REASON[top];
  const status = info.primary;
  return { status, reasons: ordered, label: info.label, tone: CAMPAIGN_PRIMARY_STATUS[status].tone };
}

/** Ad approval/serving status key + label (Ads table). */
export function adStatus(s: SimState, adId: string): { key: string; label: string } {
  const a = s.google.ads[adId];
  if (!a) return { key: "NOT_ELIGIBLE", label: "Not eligible" };
  if (a.status === "REMOVED") return { key: "REMOVED", label: "Removed" };
  if (a.status === "PAUSED") return { key: "PAUSED", label: "Paused" };
  const g = s.google.adGroups[a.adGroupId];
  const c = s.google.campaigns[a.campaignId];
  if (!g || !c || g.status !== "ENABLED" || c.status !== "ENABLED" || campaignFlight(c, accountDate(s, c.customerId)) !== "RUNNING") return { key: "NOT_ELIGIBLE", label: "Not eligible" };
  const key = adApprovalKey(a.policy.reviewStatus, a.policy.approvalStatus);
  const labels: Record<string, string> = {
    UNDER_REVIEW: "Under review",
    ELIGIBLE: "Eligible",
    ELIGIBLE_LIMITED: "Eligible (limited)",
    ELIGIBLE_LIMITED_ALL_LOCATIONS: "Eligible (limited all locations)",
    DISAPPROVED: "Disapproved",
  };
  return { key, label: labels[key] ?? key };
}

/** Keyword status (Keywords table). Delivery-provided servingStatus wins when the keyword is otherwise eligible. */
export function keywordStatus(s: SimState, criterionId: string): GoogleKeywordServingStatus {
  const k = s.google.adGroupCriteria[criterionId];
  if (!k) return "NOT_ELIGIBLE";
  if (k.status === "REMOVED") return "REMOVED";
  if (k.status === "PAUSED") return k.servingStatus === "PAUSED_LOW_ACTIVITY" ? "PAUSED_LOW_ACTIVITY" : "PAUSED";
  if (k.policy?.approvalStatus === "DISAPPROVED") return "DISAPPROVED";
  const g = s.google.adGroups[k.adGroupId];
  const c = s.google.campaigns[k.campaignId];
  if (!g || !c || g.status !== "ENABLED" || c.status !== "ENABLED" || campaignFlight(c, accountDate(s, c.customerId)) !== "RUNNING") return "NOT_ELIGIBLE";
  return k.servingStatus ?? "ELIGIBLE";
}

// ---------------------------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------------------------

/** Max a campaign/budget may be charged on one day (2x average daily budget). */
export const maxDailyCharge = (dailyAmount: number): number => roundMoney(dailyAmount * DAILY_BUDGET.maxDailyOverdeliveryMultiplier);

/**
 * Monthly charging limit. Pass the number of days the ad schedule allows in the month (default all).
 * ≤15 scheduled days: 2x daily x active days; otherwise 30.4x daily.
 */
export function monthlyChargeLimit(dailyAmount: number, scheduledDays?: number): number {
  if (scheduledDays !== undefined && scheduledDays <= DAILY_BUDGET.scheduledDaysThreshold) return roundMoney(dailyAmount * 2 * scheduledDays);
  return roundMoney(dailyAmount * DAILY_BUDGET.monthlyChargeLimitMultiplier);
}

/** Mid-month change: limit = spent so far + new daily x remaining calendar days (including today). */
export function monthlyLimitAfterChange(spentSoFar: number, newDaily: number, remainingDays: number): number {
  return roundMoney(spentSoFar + newDaily * remainingDays);
}

// ---------------------------------------------------------------------------------------------
// Ad Strength
// ---------------------------------------------------------------------------------------------

const tokens = (t: string): Set<string> => new Set(normalizeKeyword(t).replace(/[^\p{L}\p{N}\s]/gu, "").split(" ").filter(Boolean));
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}
function uniquenessScore(texts: string[]): number {
  if (texts.length <= 1) return texts.length;
  const sets = texts.map(tokens);
  let similarPairs = 0;
  let pairs = 0;
  for (let i = 0; i < sets.length; i++)
    for (let j = i + 1; j < sets.length; j++) {
      pairs++;
      if (jaccard(sets[i]!, sets[j]!) > RSA_AD_STRENGTH_MODEL.similarityThreshold) similarPairs++;
    }
  return 1 - similarPairs / pairs;
}

function strengthFromScore(score: number, t: { AVERAGE: number; GOOD: number; EXCELLENT: number }): GoogleAdStrength {
  if (score >= t.EXCELLENT) return "EXCELLENT";
  if (score >= t.GOOD) return "GOOD";
  if (score >= t.AVERAGE) return "AVERAGE";
  return "POOR";
}

/** Sim Ad Strength for an RSA given the ad group's keyword texts. Returns rating + action items + raw score. */
export function rsaAdStrength(ad: Pick<GoogleResponsiveSearchAd, "headlines" | "descriptions">, keywordTexts: string[]): { strength: GoogleAdStrength; actionItems: string[]; score: number } {
  const h = ad.headlines.map((x) => x.text.trim()).filter(Boolean);
  const d = ad.descriptions.map((x) => x.text.trim()).filter(Boolean);
  if (h.length < RSA_LIMITS.headlines.min || d.length < RSA_LIMITS.descriptions.min) return { strength: "INCOMPLETE", actionItems: [RSA_AD_STRENGTH_MODEL.actionItems.addHeadlines], score: 0 };
  const w = RSA_AD_STRENGTH_MODEL.weights;
  const items: string[] = [];
  const headlineCount = Math.min(1, (h.length - 3) / (RSA_LIMITS.headlines.max - 3));
  if (h.length < 10) items.push(RSA_AD_STRENGTH_MODEL.actionItems.addHeadlines);
  const descriptionCount = Math.min(1, (d.length - 2) / (RSA_LIMITS.descriptions.max - 2));
  if (d.length < 4) items.push(RSA_AD_STRENGTH_MODEL.actionItems.addDescriptions);
  const uh = uniquenessScore(h);
  const ud = uniquenessScore(d);
  if (uh < 0.85) items.push(RSA_AD_STRENGTH_MODEL.actionItems.uniqueHeadlines);
  if (ud < 0.85) items.push(RSA_AD_STRENGTH_MODEL.actionItems.uniqueDescriptions);
  const kw = keywordTexts.map(normalizeKeyword).filter(Boolean);
  let keywordsInHeadlines = 1;
  if (kw.length) {
    const lowered = h.map((x) => x.toLowerCase());
    const covered = kw.filter((k) => lowered.some((x) => x.includes(k) || [...tokens(k)].every((t) => x.includes(t)))).length;
    keywordsInHeadlines = Math.min(1, covered / Math.min(kw.length, 3));
    if (keywordsInHeadlines < 0.67) items.push(RSA_AD_STRENGTH_MODEL.actionItems.includeKeywords);
  }
  const pinned = ad.headlines.filter((x) => x.pinnedField).length + ad.descriptions.filter((x) => x.pinnedField).length;
  const pins = Math.max(0, 1 - Math.max(0, pinned - 1) * RSA_AD_STRENGTH_MODEL.pinPenaltyPerPin);
  if (pinned > 1) items.push(RSA_AD_STRENGTH_MODEL.actionItems.fewerPins);
  const score = w.headlineCount * headlineCount + w.descriptionCount * descriptionCount + w.uniqueness * ((uh + ud) / 2) + w.keywordsInHeadlines * keywordsInHeadlines + w.pins * pins;
  return { strength: strengthFromScore(score, RSA_AD_STRENGTH_MODEL.thresholds), actionItems: items, score: Math.round(score * 1000) / 1000 };
}

export interface AssetGroupCounts {
  headlines: number;
  longHeadlines: number;
  descriptions: number;
  businessName: boolean;
  landscapeImages: number;
  squareImages: number;
  portraitImages: number;
  logos: number;
  videos: number;
  searchThemes: number;
  hasAudienceSignal: boolean;
}

/** Sim Ad Strength for a PMax asset group (asset count/diversity). Missing minimums -> INCOMPLETE. */
export function pmaxAdStrength(n: AssetGroupCounts): { strength: GoogleAdStrength; actionItems: string[]; score: number } {
  const L = PMAX_ASSET_GROUP_LIMITS;
  const A = PMAX_AD_STRENGTH_MODEL.actionItems;
  if (n.headlines < L.headlines.min || n.longHeadlines < L.longHeadlines.min || n.descriptions < L.descriptions.min || !n.businessName || n.landscapeImages < 1 || n.squareImages < 1 || n.logos < 1)
    return { strength: "INCOMPLETE", actionItems: [A.addHeadlines], score: 0 };
  const items: string[] = [];
  const part = (have: number, want: number, item: string) => {
    if (have < want) items.push(item);
    return Math.min(1, have / want);
  };
  const score =
    0.2 * part(n.headlines, L.headlines.recommended ?? 11, A.addHeadlines) +
    0.1 * part(n.longHeadlines, L.longHeadlines.recommended ?? 2, A.addLongHeadlines) +
    0.1 * part(n.descriptions, L.descriptions.recommended ?? 4, A.addDescriptions) +
    0.25 * part(n.landscapeImages + n.squareImages + n.portraitImages, 10, A.addImages) +
    0.05 * part(n.logos, 1, A.addLogos) +
    0.2 * part(n.videos, 1, A.addVideos) +
    0.05 * part(n.searchThemes, 5, A.addSearchThemes) +
    0.05 * (n.hasAudienceSignal ? 1 : (items.push(A.addAudienceSignal), 0));
  return { strength: strengthFromScore(score, PMAX_AD_STRENGTH_MODEL.thresholds), actionItems: items, score: Math.round(score * 1000) / 1000 };
}
