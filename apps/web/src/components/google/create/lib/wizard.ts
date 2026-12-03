// New campaign wizard model: draft state, Google defaults per campaign type, step list, client-side
// validation that mirrors the engine's Google errors (so learners see inline errors before publish),
// and the `google.campaign.create` payload builder (docs/platforms/google.md §3.3).
// Pure TypeScript (no React) so it can be unit tested with node:test. OWNER: google ui-create.
//
// Sources (verified 2026-11): campaign creation flow https://support.google.com/google-ads/answer/7450050 ,
// bidding https://support.google.com/google-ads/answer/2979071 , budgets https://support.google.com/google-ads/answer/16913225 ,
// total budgets https://support.google.com/google-ads/answer/10486938 , AI Max https://support.google.com/google-ads/answer/15910187 ,
// PMax asset groups https://support.google.com/google-ads/answer/14528373 . All limits come from engine spec constants.

import {
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_ORDER,
  OBJECTIVES,
  allowedBidStrategies,
  defaultSubtype,
  BID_LIMITS,
  BID_STRATEGIES,
  FOCUS_TO_STRATEGY,
  TOTAL_BUDGET,
  SHARED_BUDGETS,
  DAILY_BUDGET,
  FIELD_LIMITS,
  PMAX_ASSET_GROUP_LIMITS,
  RSA_LIMITS,
  RDA_LIMITS,
  DEMAND_GEN_LIMITS,
  VIDEO_AD_LIMITS,
  APP_AD_LIMITS,
  AD_SCHEDULE_RULES,
  BUDGET_GUIDANCE,
  SITELINK_LIMITS,
  CALLOUT_LIMITS,
  STRUCTURED_SNIPPET_LIMITS,
  LOCAL_SERVICES,
  GEO_TARGETS,
  daysBetween,
  addDays,
  displayTextLength,
  isCurrencyUnit,
  type Brand,
  type DayOfWeek,
  type GoogleBidStrategyType,
  type GoogleCampaignSubtype,
  type GoogleCampaignType,
  type GoogleConversionCategory,
  type GoogleConversionOrigin,
  type GoogleObjective,
  type RsaDescriptionPin,
  type RsaHeadlinePin,
  type TargetImpressionShareLocation,
  type GoogleAgeRange,
  type GoogleGender,
  type Device,
  type GoogleListingDimensionKind,
} from "./engine.ts";
import { parseKeywordBox, keywordsForPayload } from "./keywords.ts";
import { rsaFieldErrors, editorialIssues, type TextAssetDraft } from "./rsa.ts";
import { parseMoney, parsePercent } from "./format.ts";
import type { ImageChoice, VideoChoice } from "./images.ts";

// ---------------------------------------------------------------------------------------------
// Draft types
// ---------------------------------------------------------------------------------------------

/** Local Services (pay per lead) settings: job types, lead types and a weekly budget (Google divides it by 7). */
export interface LocalServicesDraft {
  jobTypes: string[];
  messageLeads: boolean;
  bookingLeads: boolean;
  weeklyBudget: string;
}

export const emptyLocalServices = (): LocalServicesDraft => ({ jobTypes: [], messageLeads: true, bookingLeads: false, weeklyBudget: "" });

export type BiddingFocus = "CONVERSIONS" | "CONVERSION_VALUE" | "CLICKS" | "IMPRESSION_SHARE" | "VIEWS" | "REACH" | "INSTALLS" | "IN_APP_ACTIONS";

export interface RsaDraft {
  headlines: TextAssetDraft<RsaHeadlinePin>[];
  descriptions: TextAssetDraft<RsaDescriptionPin>[];
  path1: string;
  path2: string;
  finalUrl: string;
}

export interface SearchAdGroupDraft {
  name: string;
  keywordsText: string;
  /** Default max. CPC (Manual CPC) */
  cpcBid: string;
  ads: RsaDraft[];
}

export interface SitelinkDraft {
  linkText: string;
  description1: string;
  description2: string;
  finalUrl: string;
}

export interface AudienceSelection {
  segmentType: "USER_LIST" | "AFFINITY" | "IN_MARKET" | "LIFE_EVENT" | "DETAILED_DEMOGRAPHIC" | "CUSTOM_SEGMENT";
  segmentId: string;
  label: string;
}

export interface LocationSelection {
  id: number;
  name: string;
  negative: boolean;
}

export interface SchedulePeriod {
  day: DayOfWeek | "ALL" | "WEEKDAYS" | "WEEKENDS";
  start: string; // "09:00"
  end: string; // "17:00"
}

export interface AssetGroupDraft {
  name: string;
  finalUrl: string;
  path1: string;
  path2: string;
  headlines: string[];
  longHeadlines: string[];
  descriptions: string[];
  businessName: string;
  callToAction: string;
  images: ImageChoice[];
  logos: ImageChoice[];
  videos: VideoChoice[];
  searchThemes: string[];
  audienceId: string | null;
  /** Listing groups: all products, or include only selected values of one dimension. */
  listing: { mode: "ALL" | "SELECTED"; dimension: GoogleListingDimensionKind; values: string[] };
}

export type DemandGenFormat = "IMAGE" | "VIDEO" | "CAROUSEL" | "PRODUCT";
export interface CarouselCardDraft {
  headline: string;
  finalUrl: string;
  image: ImageChoice | null;
  callToAction: string;
}

export interface CreativeDraft {
  /** Demand Gen format or video ad format. */
  format: DemandGenFormat | "RESPONSIVE" | "IN_STREAM" | "NON_SKIPPABLE" | "BUMPER" | "IN_FEED" | "DISPLAY" | "APP";
  name: string;
  finalUrl: string;
  headlines: string[];
  longHeadlines: string[];
  descriptions: string[];
  businessName: string;
  callToAction: string;
  images: ImageChoice[];
  logos: ImageChoice[];
  videos: VideoChoice[];
  cards: CarouselCardDraft[];
  displayUrl: string;
}

export interface DemandGenChannels {
  strategy: "ALL_CHANNELS" | "ALL_OWNED_AND_OPERATED_CHANNELS" | "SELECTED_CHANNELS";
  youtubeInStream: boolean;
  youtubeInFeed: boolean;
  youtubeShorts: boolean;
  discover: boolean;
  gmail: boolean;
  display: boolean;
  maps: boolean;
}

export interface WizardDraft {
  version: 1;
  objective: GoogleObjective | null;
  type: GoogleCampaignType | null;
  subtype: GoogleCampaignSubtype;
  /** Search "Select the ways you'd like to reach your goal": website visits, phone calls, lead form. */
  reachWays: { websiteVisits: boolean; websiteUrl: string; phoneCalls: boolean; phone: string; leadForm: boolean };
  goals: { useAccountDefault: boolean; selected: Array<{ category: GoogleConversionCategory; origin: GoogleConversionOrigin }> };
  customerAcquisition: { enabled: boolean; mode: "BID_HIGHER_FOR_NEW_CUSTOMERS" | "ONLY_BID_FOR_NEW_CUSTOMERS"; newCustomerValue: string };
  name: string;
  merchant: { merchantId: string | null; feedLabel: string | null; enableLocal: boolean };
  app: { appStore: "GOOGLE_PLAY" | "APPLE_APP_STORE"; appId: string; appName: string };
  // Bidding
  focus: BiddingFocus | null;
  /** Direct strategy choice ("Or, select a bid strategy directly") / dropdown types (Shopping, Display, Video, App). */
  bidType: GoogleBidStrategyType | null;
  setTarget: boolean;
  targetCpa: string;
  targetRoasPct: string;
  maxCpcLimit: string;
  tis: { location: TargetImpressionShareLocation; percent: string; maxCpc: string };
  targetCpm: string;
  targetCpv: string;
  targetCpc: string;
  portfolioId: string | null;
  // Settings
  networks: { search: boolean; partners: boolean; display: boolean };
  locationPreset: "US_CA" | "US" | "CUSTOM" | "ALL";
  locations: LocationSelection[];
  geoTargetType: "PRESENCE_OR_INTEREST" | "PRESENCE";
  languages: number[];
  audiences: AudienceSelection[];
  audienceMode: "OBSERVATION" | "TARGETING";
  broadMatch: boolean;
  startDate: string;
  endDate: string | null;
  schedule: SchedulePeriod[];
  devices: Device[];
  ageRanges: GoogleAgeRange[];
  genders: GoogleGender[];
  trackingTemplate: string;
  finalUrlSuffix: string;
  brandExclusionListIds: string[];
  negativeKeywordListIds: string[];
  negativeKeywordsText: string;
  frequencyCap: { enabled: boolean; events: string; timeUnit: "DAY" | "WEEK" | "MONTH" };
  inventoryType: "EXPANDED" | "STANDARD" | "LIMITED" | null;
  videoNetworks: { youtubeVideos: boolean; youtubeSearch: boolean; videoPartners: boolean };
  targetFrequency: string;
  shopping: { priority: 0 | 1 | 2; inventoryFilter: string };
  pmax: { finalUrlExpansion: boolean; urlExclusions: string; textCustomization: boolean; imageEnhancement: boolean; videoEnhancement: boolean; landingPageImages: boolean; autoGeneratedVideos: boolean; searchPartners: boolean };
  // AI Max
  aiMax: { enabled: boolean; textCustomization: boolean; finalUrlExpansion: boolean; urlExclusions: string; termExclusions: string; messagingRestrictions: string };
  // Keywords and ads (Search)
  adGroups: SearchAdGroupDraft[];
  // Assets (Search)
  sitelinks: SitelinkDraft[];
  callouts: string[];
  snippet: { header: string; values: string[] };
  call: { enabled: boolean; countryCode: string; phone: string };
  businessName: string;
  businessLogo: ImageChoice | null;
  searchImages: ImageChoice[];
  // Budget
  budgetMode: "DAILY" | "TOTAL" | "SHARED";
  dailyBudget: string;
  totalBudget: string;
  sharedBudgetId: string | null;
  // PMax
  assetGroup: AssetGroupDraft;
  // Non-search ad group (Display, Demand Gen, Video, Shopping, App)
  adGroup: {
    name: string;
    cpcBid: string;
    optimizedTargeting: boolean;
    audiences: AudienceSelection[];
    ageRanges: GoogleAgeRange[];
    genders: GoogleGender[];
    contentKeywords: string;
    placements: string;
    topics: string[];
    channels: DemandGenChannels;
  };
  creatives: CreativeDraft[];
  /** Local Services only. Optional so drafts saved before Local Services existed still load. */
  localServices?: LocalServicesDraft;
}

/** The draft's Local Services settings (defaults when the draft predates them). */
export const lsaOf = (d: WizardDraft): LocalServicesDraft => d.localServices ?? emptyLocalServices();

/** Simulated Business Profile id for an account (same shape the Linked accounts page uses). */
export const simBusinessProfileId = (customerId: string) => "locations/" + customerId.replace(/-/g, "").slice(-6);

/** Local Services category for a brand (spec LOCAL_SERVICES.categoryByVertical), or null when the business isn't eligible. */
export function localServicesCategory(brand: { vertical: string; businessModel?: string } | null | undefined): string | null {
  if (!brand?.businessModel || !LOCAL_SERVICES.eligibleBusinessModels.includes(brand.businessModel)) return null;
  return LOCAL_SERVICES.categoryByVertical[brand.vertical] ?? "Home services";
}

// ---------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------

/** Steps on the first page ("Campaign objective" page in Google Ads). */
export const SETUP_STEP_IDS = ["objective", "type", "goals", "name", "merchant", "subtype", "app"] as const;

export const STEP_LABELS: Record<string, string> = {
  objective: "Objective",
  type: "Campaign type",
  goals: "Conversion goals",
  name: "Campaign name",
  merchant: "Products",
  subtype: "Campaign subtype",
  app: "App",
  bidding: "Bidding",
  settings: "Campaign settings",
  aiMax: "AI Max",
  keywordsAndAds: "Keywords and ads",
  assets: "Assets",
  budget: "Budget",
  budgetAndDates: "Budget and dates",
  budgetAndBidding: "Budget and bidding",
  businessProfile: "Business Profile",
  serviceArea: "Service area",
  jobTypes: "Job types",
  assetGroup: "Asset group",
  adGroup: "Ad group",
  ads: "Ads",
  review: "Review",
};

/** Left-rail steps after the setup page, from CAMPAIGN_TYPES[type].creationSteps. */
export function railSteps(type: GoogleCampaignType | null): string[] {
  if (!type) return ["review"];
  return CAMPAIGN_TYPES[type].creationSteps.filter((s) => !(SETUP_STEP_IDS as readonly string[]).includes(s));
}

// ---------------------------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------------------------

const emptyH = (n: number): TextAssetDraft<RsaHeadlinePin>[] => Array.from({ length: n }, () => ({ text: "", pinnedField: null }));
const emptyD = (n: number): TextAssetDraft<RsaDescriptionPin>[] => Array.from({ length: n }, () => ({ text: "", pinnedField: null }));

export function emptyRsa(finalUrl = ""): RsaDraft {
  return { headlines: emptyH(RSA_LIMITS.headlines.min), descriptions: emptyD(RSA_LIMITS.descriptions.min), path1: "", path2: "", finalUrl };
}

export function emptyCreative(format: CreativeDraft["format"], finalUrl = "", businessName = ""): CreativeDraft {
  return { format, name: "", finalUrl, headlines: [""], longHeadlines: [""], descriptions: [""], businessName, callToAction: "Automated", images: [], logos: [], videos: [], cards: [], displayUrl: "" };
}

export function emptyAssetGroup(finalUrl = "", businessName = ""): AssetGroupDraft {
  return {
    name: "Asset Group 1",
    finalUrl,
    path1: "",
    path2: "",
    headlines: ["", "", ""],
    longHeadlines: [""],
    descriptions: ["", ""],
    businessName,
    callToAction: "Automated",
    images: [],
    logos: [],
    videos: [],
    searchThemes: [],
    audienceId: null,
    listing: { mode: "ALL", dimension: "PRODUCT_BRAND", values: [] },
  };
}

function nextMonday(today: string): string {
  return today;
}

/** A fresh draft. `today` is the account-local sim date. */
export function initialDraft(opts: { today: string; website?: string; businessName?: string; defaultLocationTargetType?: "PRESENCE_OR_INTEREST" | "PRESENCE" }): WizardDraft {
  const url = opts.website ?? "";
  const biz = (opts.businessName ?? "").slice(0, 25);
  return {
    version: 1,
    objective: null,
    type: null,
    subtype: "STANDARD",
    reachWays: { websiteVisits: true, websiteUrl: url, phoneCalls: false, phone: "", leadForm: false },
    goals: { useAccountDefault: true, selected: [] },
    customerAcquisition: { enabled: false, mode: "BID_HIGHER_FOR_NEW_CUSTOMERS", newCustomerValue: "" },
    name: "",
    merchant: { merchantId: null, feedLabel: null, enableLocal: false },
    app: { appStore: "GOOGLE_PLAY", appId: "", appName: "" },
    focus: null,
    bidType: null,
    setTarget: false,
    targetCpa: "",
    targetRoasPct: "",
    maxCpcLimit: "",
    tis: { location: "ANYWHERE_ON_PAGE", percent: "65", maxCpc: "" },
    targetCpm: "",
    targetCpv: "",
    targetCpc: "",
    portfolioId: null,
    networks: { search: true, partners: true, display: true },
    locationPreset: "US",
    locations: [],
    geoTargetType: opts.defaultLocationTargetType ?? "PRESENCE_OR_INTEREST",
    languages: [1000],
    audiences: [],
    audienceMode: "OBSERVATION",
    broadMatch: false,
    startDate: nextMonday(opts.today),
    endDate: null,
    schedule: [],
    devices: [],
    ageRanges: [],
    genders: [],
    trackingTemplate: "",
    finalUrlSuffix: "",
    brandExclusionListIds: [],
    negativeKeywordListIds: [],
    negativeKeywordsText: "",
    frequencyCap: { enabled: false, events: "3", timeUnit: "WEEK" },
    inventoryType: null,
    videoNetworks: { youtubeVideos: true, youtubeSearch: false, videoPartners: true },
    targetFrequency: "2",
    shopping: { priority: 0, inventoryFilter: "" },
    pmax: { finalUrlExpansion: true, urlExclusions: "", textCustomization: true, imageEnhancement: true, videoEnhancement: true, landingPageImages: true, autoGeneratedVideos: true, searchPartners: true },
    aiMax: { enabled: true, textCustomization: true, finalUrlExpansion: true, urlExclusions: "", termExclusions: "", messagingRestrictions: "" },
    adGroups: [{ name: "Ad group 1", keywordsText: "", cpcBid: "", ads: [emptyRsa(url)] }],
    sitelinks: [],
    callouts: [],
    snippet: { header: "", values: [] },
    call: { enabled: false, countryCode: "US", phone: "" },
    businessName: biz,
    businessLogo: null,
    searchImages: [],
    budgetMode: "DAILY",
    dailyBudget: "",
    totalBudget: "",
    sharedBudgetId: null,
    assetGroup: emptyAssetGroup(url, biz),
    adGroup: {
      name: "Ad group 1",
      cpcBid: "",
      optimizedTargeting: true,
      audiences: [],
      ageRanges: [],
      genders: [],
      contentKeywords: "",
      placements: "",
      topics: [],
      channels: { strategy: "ALL_CHANNELS", youtubeInStream: true, youtubeInFeed: true, youtubeShorts: true, discover: true, gmail: true, display: true, maps: true },
    },
    creatives: [],
    localServices: emptyLocalServices(),
  };
}

/** Default creative format for a campaign type / subtype. */
export function defaultCreativeFormat(type: GoogleCampaignType, subtype: GoogleCampaignSubtype): CreativeDraft["format"] {
  if (type === "DISPLAY") return "DISPLAY";
  if (type === "APP") return "APP";
  if (type === "DEMAND_GEN") return "IMAGE";
  if (type === "VIDEO") {
    if (subtype === "VIDEO_REACH_NON_SKIPPABLE") return "NON_SKIPPABLE";
    if (subtype === "VIDEO_SEQUENCE") return "IN_STREAM";
    return "RESPONSIVE";
  }
  return "IMAGE";
}

/**
 * Campaign type cards for an objective: Google's card order, then any newer creatable type the objective offers that
 * the order list doesn't include yet (Local Services).
 */
export function campaignTypesFor(objective: GoogleObjective): GoogleCampaignType[] {
  const o = OBJECTIVES.find((x) => x.id === objective);
  if (!o) return [];
  return [...CAMPAIGN_TYPE_ORDER.filter((t) => o.campaignTypes.includes(t)), ...o.campaignTypes.filter((t) => !CAMPAIGN_TYPE_ORDER.includes(t) && CAMPAIGN_TYPES[t]?.creatable)];
}

/** Apply Google's defaults when the learner picks a campaign type (or subtype). */
export function applyType(d: WizardDraft, type: GoogleCampaignType, subtype?: GoogleCampaignSubtype): WizardDraft {
  const spec = CAMPAIGN_TYPES[type];
  const st = subtype ?? (d.type === type ? d.subtype : defaultSubtype(type));
  const strategies = allowedBidStrategies(type, st);
  const focus: BiddingFocus | null = spec.biddingFocusOptions[0] ?? null;
  const next: WizardDraft = {
    ...d,
    type,
    subtype: st,
    focus: type === "SEARCH" || type === "PERFORMANCE_MAX" || type === "DEMAND_GEN" ? focus : null,
    bidType: type === "SHOPPING" || type === "DISPLAY" || type === "VIDEO" || type === "APP" ? (strategies.includes(spec.defaultBidStrategy) ? spec.defaultBidStrategy : strategies[0]!) : null,
    setTarget: false,
    networks: type === "SEARCH" ? { search: true, partners: true, display: true } : d.networks,
    audienceMode: type === "SEARCH" || type === "SHOPPING" ? "OBSERVATION" : "TARGETING",
    budgetMode: d.budgetMode === "TOTAL" && !TOTAL_BUDGET.campaignTypes.includes(type) ? "DAILY" : d.budgetMode === "SHARED" && !SHARED_BUDGETS.campaignTypes.includes(type) ? "DAILY" : d.budgetMode,
    schedule: type === "APP" ? [] : d.schedule,
    videoNetworks: { youtubeVideos: true, youtubeSearch: st === "VIDEO_VIEWS", videoPartners: true },
  };
  if (type !== "SEARCH" && type !== "PERFORMANCE_MAX") {
    // Creatives are format-specific: start fresh when the campaign type changes.
    next.creatives = d.type === type && next.creatives.length ? next.creatives : [emptyCreative(defaultCreativeFormat(type, st), d.reachWays.websiteUrl, d.businessName)];
    if (type === "VIDEO") next.creatives = next.creatives.map((c) => ({ ...c, format: defaultCreativeFormat(type, st) }));
  }
  if (type === "APP") next.adGroup = { ...next.adGroup, name: "Ad group 1" };
  if (type === "LOCAL_SERVICES") {
    // Pay per lead: one optional campaign Target CPA (manual cost-per-lead bids are discontinued), US service areas only.
    next.focus = "CONVERSIONS";
    next.bidType = null;
    next.budgetMode = "DAILY";
    next.schedule = d.schedule;
    if (next.locationPreset === "US_CA" || next.locationPreset === "ALL") next.locationPreset = "US";
    next.localServices = lsaOf(d);
  }
  return next;
}

/** Google-style default campaign name: "<Type>-<Objective>-1" (e.g. "Search-Sales-1"). */
export function suggestedName(d: WizardDraft, existingNames: string[]): string {
  const typeLabel = d.type ? CAMPAIGN_TYPES[d.type].label.replace(/\s+/g, " ") : "Campaign";
  const obj = OBJECTIVES.find((o) => o.id === d.objective);
  const objLabel = !obj || obj.id === "NONE" ? null : obj.label.split(",")[0]!.replace(/\s+/g, " ");
  const base = [typeLabel, objLabel].filter(Boolean).join("-");
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  for (let i = 1; i < 1000; i++) {
    const n = `${base}-${i}`;
    if (!taken.has(n.toLowerCase())) return n;
  }
  return base;
}

// ---------------------------------------------------------------------------------------------
// Bidding resolution
// ---------------------------------------------------------------------------------------------

/** The bid strategy the draft resolves to. */
export function resolvedBidType(d: WizardDraft): GoogleBidStrategyType | null {
  if (!d.type) return null;
  if (d.bidType && (d.type !== "SEARCH" || d.bidType === "MANUAL_CPC")) return d.bidType;
  if (d.type === "DEMAND_GEN" && d.focus === "CLICKS" && d.setTarget) return "TARGET_CPC";
  if (d.focus) return FOCUS_TO_STRATEGY[d.focus];
  return CAMPAIGN_TYPES[d.type].defaultBidStrategy;
}

/** Which optional/required target fields apply to the resolved strategy. */
export function biddingFields(t: GoogleBidStrategyType | null): BidFieldsInfo {
  if (!t) return { targetCpa: "none", targetRoas: "none", maxCpc: false, tis: false, targetCpm: false, targetCpv: false, targetCpc: false, adGroupCpc: false };
  const f = BID_STRATEGIES[t].fields;
  return {
    targetCpa: t === "MAXIMIZE_CONVERSIONS" ? "optional" : t === "TARGET_CPA" ? "required" : "none",
    targetRoas: t === "MAXIMIZE_CONVERSION_VALUE" ? "optional" : t === "TARGET_ROAS" ? "required" : "none",
    maxCpc: t === "MAXIMIZE_CLICKS",
    tis: f.includes("targetImpressionShare"),
    targetCpm: f.includes("targetCpm"),
    targetCpv: f.includes("targetCpv"),
    targetCpc: f.includes("targetCpc"),
    adGroupCpc: f.includes("adGroupCpc"),
  };
}
export interface BidFieldsInfo {
  targetCpa: "none" | "optional" | "required";
  targetRoas: "none" | "optional" | "required";
  maxCpc: boolean;
  tis: boolean;
  targetCpm: boolean;
  targetCpv: boolean;
  targetCpc: boolean;
  adGroupCpc: boolean;
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

export interface DraftIssue {
  step: string;
  field: string;
  message: string;
  severity: "error" | "warning";
}

export interface ValidationContext {
  today: string;
  existingCampaignNames: string[];
  pmaxCount: number;
  /** Count of enabled primary conversion actions (Smart Bidding works without them, but gets Misconfigured). */
  primaryConversionActions: number;
  merchantLinked: boolean;
  hasPaymentMethod: boolean;
  accountBalance: number;
  /** Local Services: Business Profile linked under Admin > Linked accounts. */
  businessProfileLinked?: boolean;
  /** Local Services: the brand's service category (null = not an eligible local service business). */
  localServicesCategory?: string | null;
}

const moneyErr = (raw: string, label: string, min = 0.01, max = Infinity): string | null => {
  const v = parseMoney(raw);
  if (v === null) return `Enter a ${label}`;
  if (v < min) return `Enter a value of at least $${min.toFixed(2)}`;
  if (v > max) return "Enter a smaller amount";
  if (!isCurrencyUnit(v)) return `${label.charAt(0).toUpperCase() + label.slice(1)} must be a multiple of $0.01`;
  return null;
};

const isUrl = (u: string) => /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(u.trim());

export function validateDraft(d: WizardDraft, ctx: ValidationContext): DraftIssue[] {
  const out: DraftIssue[] = [];
  const push = (step: string, field: string, message: string, severity: DraftIssue["severity"] = "error") => out.push({ step, field, message, severity });
  if (!d.objective) push("objective", "objective", "Select an objective");
  if (!d.type) {
    push("type", "type", "Select a campaign type");
    return out;
  }
  const spec = CAMPAIGN_TYPES[d.type];
  const objective = OBJECTIVES.find((o) => o.id === d.objective);
  if (objective && !objective.campaignTypes.includes(d.type)) push("type", "type", `${spec.label} isn't available for the ${objective.label} objective`);
  if (!spec.creatable) push("type", "type", `New ${spec.label} campaigns can no longer be created`);
  // Name
  const name = d.name.trim();
  if (!name) push("name", "name", "Enter a campaign name");
  else if (name.length > FIELD_LIMITS.campaignName) push("name", "name", `Too long. Use ${FIELD_LIMITS.campaignName} characters or fewer`);
  else if (ctx.existingCampaignNames.some((n) => n.toLowerCase() === name.toLowerCase())) push("name", "name", "A campaign with this name already exists. Enter a unique name.");
  if (d.type === "PERFORMANCE_MAX" && ctx.pmaxCount >= 100) push("type", "type", "You've reached the limit of 100 Performance Max campaigns for this account");
  // Merchant
  if (spec.merchantCenter === "REQUIRED" && !d.merchant.merchantId) push("merchant", "merchantId", "Select a Merchant Center account to create a Shopping campaign");
  if (d.merchant.merchantId && !ctx.merchantLinked) push("merchant", "merchantId", "Link a Merchant Center account to this Google Ads account first");
  // App
  if (d.type === "APP" && !d.app.appId.trim()) push("app", "appId", "Look up your app to continue");
  // Local Services
  if (d.type === "LOCAL_SERVICES") out.push(...localServicesIssues(d, ctx));
  // Search reach ways
  if (d.type === "SEARCH" && d.reachWays.websiteVisits && d.reachWays.websiteUrl && !isUrl(d.reachWays.websiteUrl)) push("goals", "reachWays.websiteUrl", "Enter a valid URL");
  if (d.type === "SEARCH" && d.reachWays.phoneCalls && !/^[\d\s()+.-]{7,}$/.test(d.reachWays.phone)) push("goals", "reachWays.phone", "Enter a valid phone number");

  // Bidding
  const bt = resolvedBidType(d);
  const allowed = allowedBidStrategies(d.type, d.subtype);
  const biddingStep = railSteps(d.type).find((s) => s === "bidding" || s === "budgetAndBidding") ?? "bidding";
  if (bt && !allowed.includes(bt)) push(biddingStep, "bidding.type", `${BID_STRATEGIES[bt].label} isn't available for ${spec.label} campaigns`);
  const bf = biddingFields(bt);
  if (bf.targetCpa === "required" || (bf.targetCpa === "optional" && d.setTarget)) {
    const e = moneyErr(d.targetCpa, "target CPA", BID_LIMITS.minTargetCpa, BID_LIMITS.maxTargetCpa);
    if (e) push(biddingStep, "bidding.targetCpa", e);
  }
  if (bf.targetRoas === "required" || (bf.targetRoas === "optional" && d.setTarget)) {
    const r = parsePercent(d.targetRoasPct);
    if (r === null) push(biddingStep, "bidding.targetRoas", "Enter a target ROAS");
    else if (r < BID_LIMITS.minTargetRoas || r > BID_LIMITS.maxTargetRoas) push(biddingStep, "bidding.targetRoas", "Enter a target ROAS between 1% and 100,000%");
  }
  if (bf.maxCpc && d.maxCpcLimit.trim()) {
    const e = moneyErr(d.maxCpcLimit, "bid limit", BID_LIMITS.minCpc, BID_LIMITS.maxCpc);
    if (e) push(biddingStep, "bidding.maxCpcBidLimit", e);
  }
  if (bf.tis) {
    const p = Number(d.tis.percent);
    if (!Number.isFinite(p) || p < 1 || p > 100) push(biddingStep, "bidding.targetImpressionShare.fraction", "Enter a percent between 1% and 100%");
    if (d.tis.maxCpc.trim()) {
      const e = moneyErr(d.tis.maxCpc, "bid limit", BID_LIMITS.minCpc, BID_LIMITS.maxCpc);
      if (e) push(biddingStep, "bidding.targetImpressionShare.maxCpcBidLimit", e);
    }
  }
  if (bf.targetCpm) {
    const e = moneyErr(d.targetCpm, "target CPM", BID_LIMITS.minTargetCpm);
    if (e) push(biddingStep, "bidding.targetCpm", e);
  }
  if (bf.targetCpv) {
    const e = moneyErr(d.targetCpv, "target CPV", BID_LIMITS.minTargetCpv);
    if (e) push(biddingStep, "bidding.targetCpv", e);
  }
  if (bf.targetCpc) {
    const e = moneyErr(d.targetCpc, "target CPC", BID_LIMITS.minCpc, BID_LIMITS.maxCpc);
    if (e) push(biddingStep, "bidding.targetCpc", e);
  }
  if (bt && BID_STRATEGIES[bt].needsConversions && ctx.primaryConversionActions === 0 && d.type !== "LOCAL_SERVICES")
    push(biddingStep, "bidding.type", "You don't have any primary conversion actions. Your bid strategy will be Misconfigured until you set up conversion tracking.", "warning");

  // Settings
  const settingsStep = d.type === "LOCAL_SERVICES" ? "serviceArea" : "settings";
  if (d.locationPreset === "CUSTOM" && d.locations.filter((l) => !l.negative).length === 0) push(settingsStep, "locations", "Add at least one location, or choose All countries and territories");
  const today = ctx.today;
  const datesStep = railSteps(d.type).includes("budgetAndDates") ? "budgetAndDates" : d.type === "LOCAL_SERVICES" ? "budgetAndBidding" : settingsStep;
  if (d.startDate < today) push(datesStep, "startDate", "Start date can't be in the past");
  if (d.endDate && d.endDate <= d.startDate) push(datesStep, "endDate", "End date must be after start date");
  if (d.type === "APP" && d.schedule.length) push(settingsStep, "adSchedule", "App campaigns don't support ad scheduling");
  out.push(...scheduleIssues(d.schedule).map((m) => ({ step: settingsStep, field: "adSchedule", message: m, severity: "error" as const })));
  if (d.trackingTemplate.trim() && !d.trackingTemplate.includes("{lpurl}")) push(settingsStep, "trackingTemplate", "Tracking template must include {lpurl}");
  if (d.type === "SEARCH" && !d.networks.search) push(settingsStep, "networkSettings", "Search campaigns must show on Google Search");

  // AI Max
  if (d.type === "SEARCH" && d.aiMax.enabled) {
    if (d.aiMax.finalUrlExpansion && !d.aiMax.textCustomization) push("aiMax", "search.aiMax.finalUrlExpansion", "Final URL expansion requires text customization to be on");
    if (d.aiMax.urlExclusions.trim() && !d.aiMax.finalUrlExpansion) push("aiMax", "search.aiMax.urlExclusions", "URL exclusions require text customization and Final URL expansion to be on");
  }

  // Keywords and ads
  if (d.type === "SEARCH") {
    const names = new Set<string>();
    d.adGroups.forEach((g, gi) => {
      const p = `adGroups.${gi}`;
      if (!g.name.trim()) push("keywordsAndAds", `${p}.name`, "Enter an ad group name");
      else if (names.has(g.name.trim().toLowerCase())) push("keywordsAndAds", `${p}.name`, "An ad group with this name already exists in this campaign");
      names.add(g.name.trim().toLowerCase());
      const kws = parseKeywordBox(g.keywordsText);
      kws.filter((k) => k.error).forEach((k) => push("keywordsAndAds", `${p}.keywords.${k.line - 1}`, `Line ${k.line}: ${k.error}`));
      if (kws.filter((k) => !k.error).length === 0 && !(d.aiMax.enabled && d.aiMax.finalUrlExpansion)) push("keywordsAndAds", `${p}.keywords`, "Add keywords so your ads can show on Google Search", "warning");
      if (bt === "MANUAL_CPC") {
        const e = moneyErr(g.cpcBid, "default bid", BID_LIMITS.minCpc, BID_LIMITS.maxCpc);
        if (e) push("keywordsAndAds", `${p}.cpcBid`, e);
      }
      if (!g.ads.length) push("keywordsAndAds", `${p}.ads`, "Add at least one ad", "warning");
      g.ads.forEach((ad, ai) => {
        const errs = rsaFieldErrors(ad);
        for (const [k, m] of Object.entries(errs)) push("keywordsAndAds", `${p}.ads.${ai}.${k}`, m);
        ad.headlines.forEach((h, hi) => editorialIssues(h.text, "headline").forEach((x) => push("keywordsAndAds", `${p}.ads.${ai}.headlines.${hi}.text`, x.message)));
        ad.descriptions.forEach((h, hi) => editorialIssues(h.text, "description").forEach((x) => push("keywordsAndAds", `${p}.ads.${ai}.descriptions.${hi}.text`, x.message)));
      });
      if (g.ads.length > RSA_LIMITS.enabledPerAdGroup) push("keywordsAndAds", `${p}.ads`, "Ad groups can have up to 3 enabled responsive search ads. Pause or remove an ad to add a new one.");
    });
    // Assets
    const urls = new Set<string>();
    d.sitelinks.forEach((s, i) => {
      const p = `assets.sitelinks.${i}`;
      if (!s.linkText.trim()) push("assets", `${p}.linkText`, "Enter sitelink text");
      if (s.linkText.length > SITELINK_LIMITS.linkTextMaxChars) push("assets", `${p}.linkText`, `Sitelink text is too long. Use ${SITELINK_LIMITS.linkTextMaxChars} characters or fewer.`);
      if (!!s.description1.trim() !== !!s.description2.trim()) push("assets", `${p}.description1`, "Enter both description lines or leave both empty");
      if (s.description1.length > SITELINK_LIMITS.descriptionLineMaxChars || s.description2.length > SITELINK_LIMITS.descriptionLineMaxChars) push("assets", `${p}.description1`, `Description lines can have up to ${SITELINK_LIMITS.descriptionLineMaxChars} characters`);
      if (!isUrl(s.finalUrl)) push("assets", `${p}.finalUrl`, "Enter a valid URL");
      else if (urls.has(s.finalUrl.trim())) push("assets", `${p}.finalUrl`, "Sitelink final URLs must be unique");
      urls.add(s.finalUrl.trim());
    });
    if (d.sitelinks.length === 1) push("assets", "assets.sitelinks", "Add at least 2 sitelinks. Sitelinks need at least 2 to show.", "warning");
    d.callouts.forEach((c, i) => c.length > CALLOUT_LIMITS.textMaxChars && push("assets", `assets.callouts.${i}`, `Callout text is too long. Use ${CALLOUT_LIMITS.textMaxChars} characters or fewer.`));
    if (d.snippet.header) {
      const vals = d.snippet.values.filter((v) => v.trim());
      if (vals.length < STRUCTURED_SNIPPET_LIMITS.minValues) push("assets", "assets.snippet.values", "Add at least 3 values");
      if (vals.some((v) => v.length > STRUCTURED_SNIPPET_LIMITS.valueMaxChars)) push("assets", "assets.snippet.values", `Values can have up to ${STRUCTURED_SNIPPET_LIMITS.valueMaxChars} characters`);
    }
    if (d.businessName.length > 25) push("assets", "assets.businessName", "Business name is too long. Use 25 characters or fewer.");
  }

  // PMax asset group
  if (d.type === "PERFORMANCE_MAX") out.push(...assetGroupIssues(d.assetGroup, !!d.merchant.merchantId).map((i) => ({ ...i, step: "assetGroup" })));

  // Ad group / ads for other types (Local Services has neither)
  if (d.type !== "SEARCH" && d.type !== "PERFORMANCE_MAX" && d.type !== "LOCAL_SERVICES") {
    const agStep = "adGroup";
    if (!d.adGroup.name.trim()) push(agStep, "adGroups.0.name", "Enter an ad group name");
    if ((d.type === "SHOPPING" || (d.type === "DISPLAY" && bt === "MANUAL_CPC")) && bt === "MANUAL_CPC") {
      const e = moneyErr(d.adGroup.cpcBid, "default bid", BID_LIMITS.minCpc, BID_LIMITS.maxCpc);
      if (e) push(agStep, "adGroups.0.cpcBid", e);
    }
    if (d.type === "DEMAND_GEN" && d.adGroup.channels.strategy === "SELECTED_CHANNELS") {
      const c = d.adGroup.channels;
      if (!(c.youtubeInStream || c.youtubeInFeed || c.youtubeShorts || c.discover || c.gmail || c.display || c.maps)) push(agStep, "adGroups.0.demandGen.channelControls", "Select at least one channel for this ad group");
    }
    if (d.type !== "SHOPPING") {
      const adsStep = railSteps(d.type).includes("ads") ? "ads" : agStep;
      if (!d.creatives.length) push(adsStep, "adGroups.0.ads", "Add at least one ad");
      d.creatives.forEach((c, i) => out.push(...creativeIssues(c, d.type!).map((x) => ({ ...x, step: adsStep, field: `adGroups.0.ads.${i}.${x.field}` }))));
    }
  }

  // Budget
  const budgetStep = railSteps(d.type).find((s) => s.startsWith("budget")) ?? "budget";
  if (d.type === "LOCAL_SERVICES") {
    // Weekly budget: validated in localServicesIssues.
  } else if (d.budgetMode === "SHARED") {
    if (!SHARED_BUDGETS.campaignTypes.includes(d.type)) push(budgetStep, "budget.budgetId", `${spec.label} campaigns can't use shared budgets`);
    else if (!d.sharedBudgetId) push(budgetStep, "budget.budgetId", "Select a shared budget");
  } else if (d.budgetMode === "TOTAL") {
    if (!TOTAL_BUDGET.campaignTypes.includes(d.type)) push(budgetStep, "budget.totalAmount", `Campaign total budgets aren't available for ${spec.label} campaigns`);
    const e = moneyErr(d.totalBudget, "total budget", DAILY_BUDGET.minAmount, DAILY_BUDGET.maxAmount * 90);
    if (e) push(budgetStep, "budget.totalAmount", e);
    if (!d.endDate) push(budgetStep, "endDate", "Add an end date to use a campaign total budget");
    else {
      const days = daysBetween(d.startDate, d.endDate) + 1;
      if (days < TOTAL_BUDGET.minRecommendedDays || days > TOTAL_BUDGET.maxDays) push(budgetStep, "endDate", `Campaigns with a total budget must run between ${TOTAL_BUDGET.minRecommendedDays} and ${TOTAL_BUDGET.maxDays} days`);
    }
    const okTypes = TOTAL_BUDGET.bidStrategies[d.type];
    if (bt && okTypes && !okTypes.includes(bt)) push(budgetStep, "bidding.type", `${BID_STRATEGIES[bt].label} can't be used with a campaign total budget`);
  } else {
    const e = moneyErr(d.dailyBudget, "budget", DAILY_BUDGET.minAmount, DAILY_BUDGET.maxAmount);
    if (e) push(budgetStep, "budget.amount", e);
    const daily = parseMoney(d.dailyBudget) ?? 0;
    const cpa = parseMoney(d.targetCpa);
    if (d.type === "DEMAND_GEN" && cpa && d.setTarget && daily < cpa * BUDGET_GUIDANCE.demandGenDailyBudgetMultipleOfTargetCpa)
      push(budgetStep, "budget.amount", `For Demand Gen, set a daily budget of at least ${BUDGET_GUIDANCE.demandGenDailyBudgetMultipleOfTargetCpa}x your target CPA ($${(cpa * BUDGET_GUIDANCE.demandGenDailyBudgetMultipleOfTargetCpa).toFixed(2)}) so the campaign can learn`, "warning");
    if (d.type === "PERFORMANCE_MAX" && cpa && d.setTarget && daily < cpa * BUDGET_GUIDANCE.pmaxMultipleOfTargetCpa)
      push(budgetStep, "budget.amount", `Your budget is low for your target CPA. Google recommends at least ${BUDGET_GUIDANCE.pmaxMultipleOfTargetCpa}x your target CPA per day.`, "warning");
    if (d.type === "APP" && cpa && daily < cpa * (d.subtype === "APP_INSTALLS" ? BUDGET_GUIDANCE.appInstallsMultipleOfTargetCpi : BUDGET_GUIDANCE.appActionsMultipleOfTargetCpa))
      push(budgetStep, "budget.amount", `Google recommends a daily budget of at least ${d.subtype === "APP_INSTALLS" ? BUDGET_GUIDANCE.appInstallsMultipleOfTargetCpi : BUDGET_GUIDANCE.appActionsMultipleOfTargetCpa}x your target cost per action`, "warning");
    if (daily > 0 && ctx.accountBalance < daily * 7) push(budgetStep, "budget.amount", "Your paper-money balance covers less than a week at this budget. Add funds from the sim bar if you want the campaign to keep running.", "warning");
  }
  if (!ctx.hasPaymentMethod) push("review", "billing", "Add a payment method to publish your campaign");
  return out;
}

/**
 * Local Services checks, the same rules google.campaign.create applies (spec LOCAL_SERVICES): an eligible local service
 * business, a linked Business Profile, US service areas, job types from the category and a weekly budget.
 */
export function localServicesIssues(d: WizardDraft, ctx: Pick<ValidationContext, "businessProfileLinked" | "localServicesCategory" | "accountBalance">): DraftIssue[] {
  const out: DraftIssue[] = [];
  const push = (step: string, field: string, message: string, severity: DraftIssue["severity"] = "error") => out.push({ step, field, message, severity });
  const ls = lsaOf(d);
  if (ctx.localServicesCategory === null)
    push("type", "type", "Local Services campaigns are for local service businesses in eligible categories, such as plumbers, HVAC technicians, electricians, cleaners and movers.");
  if (!ctx.businessProfileLinked) push("businessProfile", "businessProfile", "Link your Business Profile first. Local Services campaigns use its business name, address and hours.");
  if (d.locationPreset === "US_CA" || d.locationPreset === "ALL") push("serviceArea", "locations", "Local Services campaigns are available in the United States first (other countries in 2027)");
  if (d.locationPreset === "CUSTOM") {
    const inc = d.locations.filter((l) => !l.negative);
    if (!inc.length) push("serviceArea", "locations", "Add at least one service area");
    inc.forEach((l) => {
      const geo = GEO_TARGETS.find((g) => g.id === l.id);
      if (geo && !LOCAL_SERVICES.countries.includes(geo.countryCode)) push("serviceArea", "locations", `${geo.name} is outside the United States. Local Services campaigns are available in the United States first (other countries in 2027).`);
    });
  }
  const allowed = ctx.localServicesCategory ? (LOCAL_SERVICES.jobTypes[ctx.localServicesCategory] ?? []) : null;
  if (allowed) ls.jobTypes.forEach((j, i) => !allowed.includes(j) && push("jobTypes", `localServices.jobTypes.${i}`, `"${j}" isn't a job type for ${ctx.localServicesCategory}`));
  const weekly = parseMoney(ls.weeklyBudget);
  const minWeekly = DAILY_BUDGET.minAmount * LOCAL_SERVICES.weeklyToDaily;
  if (weekly === null) push("budgetAndBidding", "localServices.weeklyBudget", "Enter a weekly budget");
  else if (weekly < minWeekly) push("budgetAndBidding", "localServices.weeklyBudget", `Enter a weekly budget of at least $${minWeekly.toFixed(2)}`);
  else if (!isCurrencyUnit(weekly)) push("budgetAndBidding", "localServices.weeklyBudget", "Weekly budget must be a multiple of $0.01");
  else {
    const cpa = d.setTarget ? parseMoney(d.targetCpa) : null;
    if (cpa && weekly / LOCAL_SERVICES.weeklyToDaily < cpa) push("budgetAndBidding", "localServices.weeklyBudget", "Your average daily budget is lower than your target cost per lead, so you may get very few leads.", "warning");
    if (ctx.accountBalance < weekly) push("budgetAndBidding", "localServices.weeklyBudget", "Your paper-money balance covers less than a week at this budget. Add funds from the sim bar if you want the campaign to keep running.", "warning");
  }
  return out;
}

/** Average daily budget Google derives from a weekly Local Services budget (weekly / 7, whole cents). */
export function lsaDailyFromWeekly(weekly: number): number {
  return Math.round((weekly / LOCAL_SERVICES.weeklyToDaily) * 100) / 100;
}

/** Ad schedule rules: ≤6 periods per day, 15-minute increments, end after start, no overlaps. */
export function scheduleIssues(periods: SchedulePeriod[]): string[] {
  const out: string[] = [];
  const byDay = new Map<DayOfWeek, Array<[number, number]>>();
  for (const p of expandSchedule(periods)) {
    const s = p.startHour * 60 + p.startMinute;
    const e = p.endHour * 60 + p.endMinute;
    if (e <= s) {
      out.push("End time must be after start time");
      continue;
    }
    const list = byDay.get(p.dayOfWeek) ?? [];
    list.push([s, e]);
    byDay.set(p.dayOfWeek, list);
  }
  for (const p of periods) {
    for (const t of [p.start, p.end]) {
      const m = Number(t.split(":")[1] ?? 0);
      if (!(AD_SCHEDULE_RULES.minuteIncrements as readonly number[]).includes(m)) out.push("Use 15-minute increments (:00, :15, :30, :45)");
    }
  }
  for (const [, list] of byDay) {
    if (list.length > AD_SCHEDULE_RULES.maxPeriodsPerDay) out.push("You can add up to 6 time periods per day");
    const sorted = [...list].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sorted.length; i++) if (sorted[i]![0] < sorted[i - 1]![1]) out.push("Ad schedule time periods can't overlap");
  }
  return [...new Set(out)];
}

const DAYS: DayOfWeek[] = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

export function expandSchedule(periods: SchedulePeriod[]): Array<{ dayOfWeek: DayOfWeek; startHour: number; startMinute: 0 | 15 | 30 | 45; endHour: number; endMinute: 0 | 15 | 30 | 45 }> {
  const out: Array<{ dayOfWeek: DayOfWeek; startHour: number; startMinute: 0 | 15 | 30 | 45; endHour: number; endMinute: 0 | 15 | 30 | 45 }> = [];
  for (const p of periods) {
    const days = p.day === "ALL" ? DAYS : p.day === "WEEKDAYS" ? DAYS.slice(0, 5) : p.day === "WEEKENDS" ? DAYS.slice(5) : [p.day];
    const [sh, sm] = p.start.split(":").map(Number) as [number, number];
    const [eh, em] = p.end.split(":").map(Number) as [number, number];
    for (const day of days) out.push({ dayOfWeek: day, startHour: sh, startMinute: (sm ?? 0) as 0, endHour: eh, endMinute: (em ?? 0) as 0 });
  }
  return out;
}

/** PMax asset group issues, in the order Google reports them. */
export function assetGroupIssues(g: AssetGroupDraft, hasFeed: boolean): Array<{ field: string; message: string; severity: "error" | "warning" }> {
  const L = PMAX_ASSET_GROUP_LIMITS;
  const out: Array<{ field: string; message: string; severity: "error" | "warning" }> = [];
  const e = (field: string, message: string, severity: "error" | "warning" = "error") => out.push({ field, message, severity });
  const p = "assetGroups.0";
  if (!g.name.trim()) e(`${p}.name`, "Enter an asset group name");
  if (!isUrl(g.finalUrl)) e(`${p}.finalUrls`, g.finalUrl.trim() ? "URL must start with http:// or https://" : "Enter a final URL");
  const h = g.headlines.map((x) => x.trim()).filter(Boolean);
  const lh = g.longHeadlines.map((x) => x.trim()).filter(Boolean);
  const ds = g.descriptions.map((x) => x.trim()).filter(Boolean);
  const anyCreative = h.length + lh.length + ds.length + g.images.length + g.logos.length + g.videos.length > 0;
  // Feed-only asset groups (retail) can have no creative assets at all.
  const creativeRequired = !(hasFeed && L.feedOnlyAllowed && !anyCreative);
  g.headlines.forEach((x, i) => displayTextLength(x) > L.headlines.maxChars && e(`${p}.assets.headlines.${i}`, `Headline is too long. Use ${L.headlines.maxChars} characters or fewer.`));
  g.longHeadlines.forEach((x, i) => displayTextLength(x) > L.longHeadlines.maxChars && e(`${p}.assets.longHeadlines.${i}`, `Long headline is too long. Use ${L.longHeadlines.maxChars} characters or fewer.`));
  g.descriptions.forEach((x, i) => displayTextLength(x) > L.descriptions.maxChars && e(`${p}.assets.descriptions.${i}`, `Description is too long. Use ${L.descriptions.maxChars} characters or fewer.`));
  if (creativeRequired) {
    if (h.length < L.headlines.min) e(`${p}.assets.headlines`, "Add at least 3 headlines");
    else if (!h.some((x) => displayTextLength(x) <= L.shortHeadlineMaxChars)) e(`${p}.assets.headlines`, "Add a headline of 15 characters or fewer");
    if (lh.length < L.longHeadlines.min) e(`${p}.assets.longHeadlines`, "Add at least 1 long headline");
    if (ds.length < L.descriptions.min) e(`${p}.assets.descriptions`, "Add at least 2 descriptions");
    else if (!ds.some((x) => displayTextLength(x) <= L.shortDescriptionMaxChars)) e(`${p}.assets.descriptions`, "Add a description of 60 characters or fewer");
    if (!g.businessName.trim()) e(`${p}.assets.businessName`, "Add a business name");
    if (!g.images.some((i) => i.fieldType === "MARKETING_IMAGE")) e(`${p}.assets.images`, "Add at least 1 landscape image");
    if (!g.images.some((i) => i.fieldType === "SQUARE_MARKETING_IMAGE")) e(`${p}.assets.images`, "Add at least 1 square image");
    if (!g.logos.some((i) => i.fieldType === "LOGO")) e(`${p}.assets.logos`, "Add at least 1 logo");
  }
  if (g.businessName.length > L.businessNameMaxChars) e(`${p}.assets.businessName`, `Business name is too long. Use ${L.businessNameMaxChars} characters or fewer.`);
  if (h.length > L.headlines.max) e(`${p}.assets.headlines`, `You can add up to ${L.headlines.max} headlines`);
  if (lh.length > L.longHeadlines.max) e(`${p}.assets.longHeadlines`, `You can add up to ${L.longHeadlines.max} long headlines`);
  if (ds.length > L.descriptions.max) e(`${p}.assets.descriptions`, `You can add up to ${L.descriptions.max} descriptions`);
  if (g.images.length > L.imagesMax) e(`${p}.assets.images`, `You can add up to ${L.imagesMax} images`);
  if (g.logos.length > L.squareLogos.max + L.landscapeLogos.max) e(`${p}.assets.logos`, "You can add up to 5 logos");
  if (g.videos.length > L.videos.max) e(`${p}.assets.videos`, `You can add up to ${L.videos.max} videos`);
  if (g.videos.some((v) => v.durationSeconds < L.videos.minDurationSeconds)) e(`${p}.assets.videos`, "Videos must be at least 10 seconds long");
  if (g.path1.length > L.displayPaths.maxChars || g.path2.length > L.displayPaths.maxChars) e(`${p}.path1`, "Path is too long. Use 15 characters or fewer.");
  if (g.path2.trim() && !g.path1.trim()) e(`${p}.path2`, "Add text to the first path field before the second");
  if (g.searchThemes.length > L.searchThemes.max) e(`${p}.searchThemes`, "You can add up to 50 search themes per asset group");
  if (g.searchThemes.some((t) => t.length > L.searchThemes.maxChars)) e(`${p}.searchThemes`, `Search themes can have up to ${L.searchThemes.maxChars} characters`);
  if (creativeRequired && g.videos.length === 0) e(`${p}.assets.videos`, "No videos added. Google may automatically create videos from your assets.", "warning");
  if (g.listing.mode === "SELECTED" && g.listing.values.length === 0) e(`${p}.listingGroups`, "Select at least one product group or use all products");
  [...h, ...ds].forEach((t) => editorialIssues(t, "description").forEach((x) => e(`${p}.assets`, x.message)));
  h.forEach((t) => t.includes("!") && e(`${p}.assets.headlines`, "Punctuation: exclamation marks aren't allowed in headlines"));
  return out;
}

/** Issues for a Display / Demand Gen / Video / App creative. */
export function creativeIssues(c: CreativeDraft, type: GoogleCampaignType): Array<{ field: string; message: string; severity: "error" | "warning" }> {
  const out: Array<{ field: string; message: string; severity: "error" | "warning" }> = [];
  const e = (field: string, message: string, severity: "error" | "warning" = "error") => out.push({ field, message, severity });
  const filled = (a: string[]) => a.map((x) => x.trim()).filter(Boolean);
  const lenCheck = (arr: string[], max: number, field: string, label: string) => arr.forEach((x, i) => displayTextLength(x) > max && e(`${field}.${i}`, `${label} is too long. Use ${max} characters or fewer.`));
  if (type !== "APP" && !isUrl(c.finalUrl) && c.format !== "CAROUSEL") e("finalUrls", c.finalUrl.trim() ? "URL must start with http:// or https://" : "Enter a final URL");
  if (type === "DISPLAY") {
    const L = RDA_LIMITS;
    if (filled(c.headlines).length < L.headlines.min) e("headlines", "Add at least 1 headline");
    lenCheck(c.headlines, L.headlines.maxChars, "headlines", "Headline");
    if (!c.longHeadlines[0]?.trim()) e("longHeadline", "Add a long headline");
    lenCheck(c.longHeadlines, L.longHeadline.maxChars, "longHeadline", "Long headline");
    if (filled(c.descriptions).length < L.descriptions.min) e("descriptions", "Add at least 1 description");
    lenCheck(c.descriptions, L.descriptions.maxChars, "descriptions", "Description");
    if (!c.businessName.trim()) e("businessName", "Add a business name");
    if (c.businessName.length > L.businessNameMaxChars) e("businessName", `Business name is too long. Use ${L.businessNameMaxChars} characters or fewer.`);
    if (!c.images.some((i) => i.fieldType === "MARKETING_IMAGE")) e("images", "Add at least 1 landscape image");
    if (!c.images.some((i) => i.fieldType === "SQUARE_MARKETING_IMAGE")) e("images", "Add at least 1 square image");
    if (c.images.length > L.images.max) e("images", `You can add up to ${L.images.max} images`);
  } else if (type === "DEMAND_GEN") {
    const L = DEMAND_GEN_LIMITS;
    if (c.format === "CAROUSEL") {
      if (c.cards.length < L.carouselCards.min) e("cards", `Add at least ${L.carouselCards.min} cards`);
      if (c.cards.length > L.carouselCards.max) e("cards", `You can add up to ${L.carouselCards.max} cards`);
      c.cards.forEach((card, i) => {
        if (!card.headline.trim()) e(`cards.${i}.headline`, "Enter a card headline");
        if (card.headline.length > L.carouselCards.headlineMaxChars) e(`cards.${i}.headline`, `Card headline is too long. Use ${L.carouselCards.headlineMaxChars} characters or fewer.`);
        if (!isUrl(card.finalUrl)) e(`cards.${i}.finalUrl`, "Enter a valid final URL");
        if (!card.image) e(`cards.${i}.image`, "Add an image");
      });
      if (!c.headlines[0]?.trim()) e("headline", "Add a headline");
      if (!c.descriptions[0]?.trim()) e("description", "Add a description");
    } else {
      if (filled(c.headlines).length < L.headlines.min) e("headlines", "Add at least 1 headline");
      lenCheck(c.headlines, L.headlines.maxChars, "headlines", "Headline");
      if (filled(c.descriptions).length < L.descriptions.min) e("descriptions", "Add at least 1 description");
      lenCheck(c.descriptions, L.descriptions.maxChars, "descriptions", "Description");
      if (c.format === "IMAGE" && c.images.length < L.images.min) e("images", "Add at least 1 image");
      if (c.format === "VIDEO") {
        if (c.videos.length < L.videos.min) e("videos", "Add at least 1 video");
        if (filled(c.longHeadlines).length < L.longHeadlines.min) e("longHeadlines", "Add at least 1 long headline");
        lenCheck(c.longHeadlines, L.longHeadlines.maxChars, "longHeadlines", "Long headline");
      }
    }
    if (!c.businessName.trim()) e("businessName", "Add a business name");
    if (c.businessName.length > L.businessNameMaxChars) e("businessName", `Business name is too long. Use ${L.businessNameMaxChars} characters or fewer.`);
    if (c.logos.length < L.logos.min) e("logoImageAssetIds", "Add a logo");
  } else if (type === "VIDEO") {
    const L = VIDEO_AD_LIMITS;
    const v = c.videos[0];
    if (!v) e("youtubeVideoAssetIds", "Add a YouTube video");
    if (v && c.format === "BUMPER" && v.durationSeconds > L.bumperMaxSeconds) e("youtubeVideoAssetIds", `Bumper ads must be ${L.bumperMaxSeconds} seconds or shorter`);
    if (v && c.format === "NON_SKIPPABLE" && v.durationSeconds > L.nonSkippableMaxSeconds) e("youtubeVideoAssetIds", `Non-skippable in-stream ads must be ${L.nonSkippableMaxSeconds} seconds or shorter (30 seconds on TV screens)`);
    if (c.format === "RESPONSIVE") {
      if (filled(c.headlines).length < L.responsive.headlines.min) e("headlines", "Add at least 1 headline");
      lenCheck(c.headlines, L.responsive.headlines.maxChars, "headlines", "Headline");
      if (filled(c.longHeadlines).length < L.responsive.longHeadlines.min) e("longHeadlines", "Add at least 1 long headline");
      lenCheck(c.longHeadlines, L.responsive.longHeadlines.maxChars, "longHeadlines", "Long headline");
      if (filled(c.descriptions).length < L.responsive.descriptions.min) e("descriptions", "Add at least 1 description");
    }
    if (c.format === "IN_FEED") {
      if (!c.headlines[0]?.trim()) e("headline", "Add a headline");
      if ((c.headlines[0] ?? "").length > L.inFeed.headlineMaxChars) e("headline", `Headline is too long. Use ${L.inFeed.headlineMaxChars} characters or fewer.`);
      if (!c.descriptions[0]?.trim()) e("description1", "Add a description");
      if ((c.descriptions[0] ?? "").length > L.inFeed.descriptionLineMaxChars) e("description1", `Description is too long. Use ${L.inFeed.descriptionLineMaxChars} characters or fewer.`);
    }
    if (c.callToAction !== "Automated" && c.callToAction.length > L.responsive.callToActionMaxChars) e("callToAction", `Call to action is too long. Use ${L.responsive.callToActionMaxChars} characters or fewer.`);
  } else if (type === "APP") {
    const L = APP_AD_LIMITS;
    if (filled(c.headlines).length < L.headlines.min) e("headlines", "Add at least 1 headline");
    lenCheck(c.headlines, L.headlines.maxChars, "headlines", "Headline");
    if (filled(c.descriptions).length < L.descriptions.min) e("descriptions", "Add at least 1 description");
    lenCheck(c.descriptions, L.descriptions.maxChars, "descriptions", "Description");
    if (c.images.length === 0 && c.videos.length === 0) e("images", "Add images or videos so your ads can show on more networks", "warning");
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Payload
// ---------------------------------------------------------------------------------------------

export interface PayloadContext {
  customerId: string;
  /** Asset ids for images/videos created up front (keyed by ImageChoice.key / youtubeVideoId). */
  assetIds?: Record<string, string>;
  /** Save as draft (google.campaign.create draft:true). */
  asDraft?: boolean;
  /** Conversion goals available in the account (for "Use campaign-specific goals"). */
  accountGoals?: Array<{ category: GoogleConversionCategory; origin: GoogleConversionOrigin }>;
}

const lines = (t: string) => t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const urlRules = (t: string) => lines(t).map((v) => (/^https?:\/\//i.test(v) ? { kind: "URL_EQUALS" as const, value: v } : { kind: "URL_CONTAINS" as const, value: v }));

export function biddingPayload(d: WizardDraft): Record<string, unknown> {
  const type = resolvedBidType(d);
  const f = biddingFields(type);
  const b: Record<string, unknown> = { type, focus: d.focus };
  if (d.portfolioId) b.portfolioId = d.portfolioId;
  if (f.targetCpa === "required" || (f.targetCpa === "optional" && d.setTarget)) b.targetCpa = parseMoney(d.targetCpa);
  if (f.targetRoas === "required" || (f.targetRoas === "optional" && d.setTarget)) b.targetRoas = parsePercent(d.targetRoasPct);
  if (f.maxCpc && d.maxCpcLimit.trim()) b.maxCpcBidLimit = parseMoney(d.maxCpcLimit);
  if (f.tis) b.targetImpressionShare = { location: d.tis.location, fraction: Number(d.tis.percent) / 100, maxCpcBidLimit: d.tis.maxCpc.trim() ? parseMoney(d.tis.maxCpc) : null };
  if (f.targetCpm) b.targetCpm = parseMoney(d.targetCpm);
  if (f.targetCpv) b.targetCpv = parseMoney(d.targetCpv);
  if (f.targetCpc) b.targetCpc = parseMoney(d.targetCpc);
  if (d.type === "APP") b.appBiddingFocus = d.subtype === "APP_PRE_REGISTRATION" ? "PRE_REGISTRATION" : d.focus === "IN_APP_ACTIONS" ? "IN_APP_ACTIONS" : "INSTALLS";
  return b;
}

function imageRef(img: ImageChoice, ids: Record<string, string>): Record<string, unknown> {
  const assetId = img.assetId ?? ids[img.key];
  return assetId ? { assetId, fieldType: img.fieldType } : { image: img.image, fieldType: img.fieldType };
}

function videoRef(v: VideoChoice, ids: Record<string, string>): Record<string, unknown> {
  const assetId = v.assetId ?? ids[`yt:${v.youtubeVideoId}`];
  return assetId ? { assetId, youtubeVideoId: v.youtubeVideoId } : { youtubeVideoId: v.youtubeVideoId, title: v.title, durationSeconds: v.durationSeconds, orientation: v.orientation };
}


const text = (arr: string[]) => arr.map((t) => t.trim()).filter(Boolean).map((t) => ({ text: t, pinnedField: null }));

/** Build the ad payload for a non-search creative (google.ad.create / campaign.create `zAdInput`): images and logos go in
 * `images` as {fieldType, assetId | image}; videos in `videos` as {assetId | youtubeVideoId...}. */
export function creativePayload(c: CreativeDraft, type: GoogleCampaignType, subtype: GoogleCampaignSubtype, ids: Record<string, string>): Record<string, unknown> {
  const finalUrls = c.finalUrl.trim() ? [c.finalUrl.trim()] : [];
  const cta = c.callToAction === "Automated" ? null : c.callToAction;
  const imgs = (list: ImageChoice[]) => list.map((i) => imageRef(i, ids));
  const vids = c.videos.map((v) => videoRef(v, ids));
  const base = { name: c.name.trim() || null, finalUrls };
  if (type === "DISPLAY")
    return {
      ...base,
      type: "RESPONSIVE_DISPLAY_AD",
      headlines: text(c.headlines),
      longHeadline: { text: c.longHeadlines[0]?.trim() ?? "", pinnedField: null },
      descriptions: text(c.descriptions),
      businessName: c.businessName.trim(),
      callToActionText: cta,
      images: [...imgs(c.images), ...imgs(c.logos)],
      videos: vids,
      allowFlexibleColor: true,
      formatSetting: "ALL_FORMATS",
    };
  if (type === "DEMAND_GEN") {
    const logos = imgs(c.logos.map((l) => ({ ...l, fieldType: l.fieldType === "LANDSCAPE_LOGO" ? "LANDSCAPE_LOGO" : "LOGO" })));
    const dg = { ...base, businessName: c.businessName.trim(), callToActionText: cta, headlines: text(c.headlines), descriptions: text(c.descriptions), breadcrumb1: null, breadcrumb2: null };
    if (c.format === "CAROUSEL")
      return {
        ...base,
        type: "DEMAND_GEN_CAROUSEL_AD",
        businessName: c.businessName.trim(),
        headline: c.headlines[0]?.trim() ?? "",
        description: c.descriptions[0]?.trim() ?? "",
        callToActionText: cta,
        images: logos,
        cards: c.cards.map((k) => ({ headline: k.headline.trim(), finalUrl: k.finalUrl.trim(), callToActionText: k.callToAction === "Automated" ? null : k.callToAction, ...(k.image ? { image: imageRef(k.image, ids) } : {}) })),
      };
    if (c.format === "VIDEO") return { ...dg, type: "DEMAND_GEN_VIDEO_RESPONSIVE_AD", videos: vids, longHeadlines: text(c.longHeadlines), images: logos };
    if (c.format === "PRODUCT") return { ...dg, type: "DEMAND_GEN_PRODUCT_AD", images: logos };
    return { ...dg, type: "DEMAND_GEN_MULTI_ASSET_AD", images: [...imgs(c.images), ...logos] };
  }
  if (type === "VIDEO") {
    const vb = { ...base, videos: vids, callToAction: cta, displayUrl: c.displayUrl.trim() || null };
    if (c.format === "RESPONSIVE") return { ...vb, type: "VIDEO_RESPONSIVE_AD", headlines: text(c.headlines), longHeadlines: text(c.longHeadlines), descriptions: text(c.descriptions), callToActions: cta ? [cta] : [] };
    if (c.format === "BUMPER") return { ...vb, type: "BUMPER_AD" };
    if (c.format === "NON_SKIPPABLE") return { ...vb, type: "NON_SKIPPABLE_VIDEO_AD" };
    if (c.format === "IN_FEED") return { ...vb, type: "IN_FEED_VIDEO_AD", headline: c.headlines[0]?.trim() ?? "", description1: c.descriptions[0]?.trim() ?? "", description2: c.descriptions[1]?.trim() || null, thumbnail: "DEFAULT" };
    return { ...vb, type: "IN_STREAM_VIDEO_AD" };
  }
  // APP
  return {
    ...base,
    type: subtype === "APP_ENGAGEMENT" ? "APP_ENGAGEMENT_AD" : subtype === "APP_PRE_REGISTRATION" ? "APP_PRE_REGISTRATION_AD" : "APP_AD",
    headlines: text(c.headlines),
    descriptions: text(c.descriptions),
    images: imgs(c.images),
    videos: vids,
  };
}

export function rsaPayload(ad: RsaDraft): Record<string, unknown> {
  return {
    type: "RESPONSIVE_SEARCH_AD",
    headlines: ad.headlines.filter((h) => h.text.trim()).map((h) => ({ text: h.text.trim(), pinnedField: h.pinnedField })),
    descriptions: ad.descriptions.filter((h) => h.text.trim()).map((h) => ({ text: h.text.trim(), pinnedField: h.pinnedField })),
    path1: ad.path1.trim() || null,
    path2: ad.path2.trim() || null,
    finalUrls: [ad.finalUrl.trim()],
  };
}

export function assetGroupPayload(g: AssetGroupDraft, ids: Record<string, string>): Record<string, unknown> {
  return {
    name: g.name.trim(),
    finalUrls: [g.finalUrl.trim()],
    path1: g.path1.trim() || null,
    path2: g.path2.trim() || null,
    assets: {
      headlines: g.headlines.map((x) => x.trim()).filter(Boolean),
      longHeadlines: g.longHeadlines.map((x) => x.trim()).filter(Boolean),
      descriptions: g.descriptions.map((x) => x.trim()).filter(Boolean),
      businessName: g.businessName.trim(),
      ...(g.callToAction === "Automated" ? {} : { callToAction: g.callToAction }),
      images: g.images.map((i) => imageRef(i, ids)),
      logos: g.logos.map((i) => imageRef(i, ids)),
      videos: g.videos.map((v) => videoRef(v, ids)),
    },
    searchThemes: g.searchThemes.map((t) => t.trim()).filter(Boolean),
    audienceId: g.audienceId,
    ...(g.listing.mode === "SELECTED" && g.listing.values.length
      ? {
          listingGroups: {
            type: "SUBDIVISION",
            children: [
              ...g.listing.values.map((v) => ({ type: "UNIT_INCLUDED", dimension: { kind: g.listing.dimension, value: v } })),
              { type: "UNIT_EXCLUDED", dimension: { kind: g.listing.dimension, value: null } },
            ],
          },
        }
      : {}),
  };
}

/** Locations payload: presets map to real geo target constants (US 2840, Canada 2124). */
export function locationsPayload(d: WizardDraft): { locations: Array<{ geoTargetConstantId: number }>; excludedLocations: Array<{ geoTargetConstantId: number }> } {
  const inc = d.locationPreset === "ALL" ? [] : d.locationPreset === "US" ? [2840] : d.locationPreset === "US_CA" ? [2840, 2124] : d.locations.filter((l) => !l.negative).map((l) => l.id);
  const exc = d.locations.filter((l) => l.negative).map((l) => l.id);
  return { locations: inc.map((id) => ({ geoTargetConstantId: id })), excludedLocations: exc.map((id) => ({ geoTargetConstantId: id })) };
}

/** google.campaign.create payload ("Publish campaign"). */
export function buildCampaignPayload(d: WizardDraft, ctx: PayloadContext): Record<string, unknown> {
  if (!d.type) throw new Error("Campaign type required");
  const ids = ctx.assetIds ?? {};
  const type = d.type;
  // Blank fields are left out (a draft can be saved without a budget; publishing then asks for one).
  const rawBudget: Record<string, unknown> =
    d.budgetMode === "SHARED" ? { budgetId: d.sharedBudgetId } : d.budgetMode === "TOTAL" ? { totalAmount: parseMoney(d.totalBudget) } : { amount: parseMoney(d.dailyBudget) };
  const budget = Object.fromEntries(Object.entries(rawBudget).filter(([, v]) => v !== null && v !== undefined));
  const { locations, excludedLocations } = locationsPayload(d);
  const p: Record<string, unknown> = {
    customerId: ctx.customerId,
    type,
    subtype: d.subtype,
    objective: d.objective ?? "NONE",
    name: d.name.trim(),
    status: "ENABLED",
    ...(ctx.asDraft ? { draft: true } : {}),
    conversionGoals: {
      useAccountDefault: d.goals.useAccountDefault,
      goals: d.goals.useAccountDefault ? [] : d.goals.selected.map((g) => ({ ...g, biddable: true })),
      customGoalId: null,
      customerAcquisition: d.customerAcquisition.enabled
        ? { mode: d.customerAcquisition.mode, newCustomerValue: d.customerAcquisition.mode === "BID_HIGHER_FOR_NEW_CUSTOMERS" ? parseMoney(d.customerAcquisition.newCustomerValue) : null, identification: "AUTO_DETECT" }
        : null,
    },
    budget,
    bidding: biddingPayload(d),
    startDate: d.startDate,
    endDate: d.endDate,
    geoTargetTypeSetting: { positiveGeoTargetType: d.geoTargetType, negativeGeoTargetType: "PRESENCE" },
    locations,
    excludedLocations,
    languages: d.languages,
  };
  if (type !== "APP" && d.schedule.length) p.adSchedule = expandSchedule(d.schedule);
  if (d.trackingTemplate.trim()) p.trackingTemplate = d.trackingTemplate.trim();
  if (d.finalUrlSuffix.trim()) p.finalUrlSuffix = d.finalUrlSuffix.trim();
  if (d.negativeKeywordListIds.length) p.negativeKeywordListIds = d.negativeKeywordListIds;
  if (d.brandExclusionListIds.length) p.brandExclusionListIds = d.brandExclusionListIds;
  const negs = keywordsForPayload(d.negativeKeywordsText);
  if (negs.length) p.negativeKeywords = negs;
  if (d.frequencyCap.enabled && (type === "DISPLAY" || type === "VIDEO" || type === "DEMAND_GEN"))
    p.frequencyCaps = [{ events: Number(d.frequencyCap.events) || 1, eventType: "IMPRESSION", timeUnit: d.frequencyCap.timeUnit, level: "CAMPAIGN" }];
  if (d.inventoryType && (type === "DISPLAY" || type === "VIDEO" || type === "DEMAND_GEN")) p.inventoryType = d.inventoryType;
  const audienceCriteria = d.audiences.map((a) => ({ segmentType: a.segmentType, segmentId: a.segmentId }));

  switch (type) {
    case "SEARCH": {
      p.networkSettings = { targetGoogleSearch: true, targetSearchNetwork: d.networks.partners, targetContentNetwork: d.networks.display, targetYouTube: false };
      p.search = {
        aiMax: {
          enabled: d.aiMax.enabled,
          textCustomization: d.aiMax.enabled && d.aiMax.textCustomization,
          finalUrlExpansion: d.aiMax.enabled && d.aiMax.textCustomization && d.aiMax.finalUrlExpansion,
          urlExclusions: d.aiMax.enabled ? urlRules(d.aiMax.urlExclusions) : [],
          textGuidelines: { termExclusions: lines(d.aiMax.termExclusions), messagingRestrictions: lines(d.aiMax.messagingRestrictions) },
          brandInclusionSetIds: [],
          brandExclusionSetIds: d.brandExclusionListIds,
        },
        broadMatchForAllKeywords: d.broadMatch,
      };
      const bt = resolvedBidType(d);
      p.adGroups = d.adGroups.map((g) => ({
        name: g.name.trim(),
        type: "SEARCH_STANDARD",
        ...(bt === "MANUAL_CPC" ? { cpcBid: parseMoney(g.cpcBid) } : {}),
        audienceTargetingMode: d.audienceMode,
        aiMax: d.aiMax.enabled ? { searchTermMatching: true, brandInclusionSetIds: [], locationsOfInterest: [], urlInclusions: [] } : null,
        keywords: keywordsForPayload(g.keywordsText).map((k) => ({ ...k, source: "USER" })),
        ads: g.ads.filter((a) => a.headlines.some((h) => h.text.trim())).map(rsaPayload),
        ...(audienceCriteria.length ? { audiences: { segments: audienceCriteria, excluded: [], mode: d.audienceMode } } : {}),
      }));
      const assets: Array<Record<string, unknown>> = [];
      for (const s of d.sitelinks)
        assets.push({ data: { type: "SITELINK", linkText: s.linkText.trim(), description1: s.description1.trim() || null, description2: s.description2.trim() || null, finalUrls: [s.finalUrl.trim()], startDate: null, endDate: null } });
      for (const c of d.callouts.filter((x) => x.trim())) assets.push({ data: { type: "CALLOUT", calloutText: c.trim(), startDate: null, endDate: null } });
      if (d.snippet.header && d.snippet.values.filter((v) => v.trim()).length) assets.push({ data: { type: "STRUCTURED_SNIPPET", header: d.snippet.header, values: d.snippet.values.map((v) => v.trim()).filter(Boolean) } });
      const phone = d.reachWays.phoneCalls ? d.reachWays.phone : d.call.enabled ? d.call.phone : "";
      if (phone.trim()) assets.push({ data: { type: "CALL", countryCode: d.call.countryCode, phoneNumber: phone.trim(), callConversionReportingState: "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION", callConversionActionId: null, adScheduleTargets: [] } });
      if (d.businessName.trim()) assets.push({ data: { type: "TEXT", text: d.businessName.trim() }, fieldType: "BUSINESS_NAME" });
      if (d.businessLogo) assets.push({ ...imageRef(d.businessLogo, ids), fieldType: "BUSINESS_LOGO", data: { type: "IMAGE", image: d.businessLogo.image } });
      for (const im of d.searchImages) assets.push({ ...imageRef(im, ids), fieldType: "AD_IMAGE", data: { type: "IMAGE", image: im.image } });
      if (assets.length) p.assets = assets;
      break;
    }
    case "PERFORMANCE_MAX": {
      p.performanceMax = {
        merchant: d.merchant.merchantId ? { merchantId: d.merchant.merchantId, feedLabel: d.merchant.feedLabel, enableLocal: d.merchant.enableLocal } : null,
        finalUrlExpansion: d.pmax.finalUrlExpansion,
        urlExclusions: d.pmax.finalUrlExpansion ? urlRules(d.pmax.urlExclusions) : [],
        urlInclusions: [],
        assetAutomation: { textCustomization: d.pmax.textCustomization, imageEnhancement: d.pmax.imageEnhancement, videoEnhancement: d.pmax.videoEnhancement, landingPageImages: d.pmax.landingPageImages, autoGeneratedVideos: d.pmax.autoGeneratedVideos },
        brandExclusionSetIds: d.brandExclusionListIds,
        devices: d.devices,
        ageRanges: d.ageRanges,
        genders: d.genders,
        searchPartners: d.pmax.searchPartners,
      };
      p.assetGroups = [assetGroupPayload(d.assetGroup, ids)];
      break;
    }
    case "SHOPPING": {
      p.networkSettings = { targetGoogleSearch: true, targetSearchNetwork: d.networks.partners, targetContentNetwork: false, targetYouTube: true };
      p.shopping = {
        merchantId: d.merchant.merchantId,
        feedLabel: d.merchant.feedLabel,
        campaignPriority: d.shopping.priority,
        enableLocal: d.merchant.enableLocal,
        inventoryFilter: d.shopping.inventoryFilter.trim() ? [{ dimension: "PRODUCT_BRAND", value: d.shopping.inventoryFilter.trim() }] : [],
      };
      const bt = resolvedBidType(d);
      p.adGroups = [{ name: d.adGroup.name.trim(), type: "SHOPPING_PRODUCT_ADS", ...(bt === "MANUAL_CPC" ? { cpcBid: parseMoney(d.adGroup.cpcBid) } : {}), ads: [{ type: "SHOPPING_PRODUCT_AD", finalUrls: [] }], audienceTargetingMode: "OBSERVATION" }];
      break;
    }
    case "DEMAND_GEN": {
      // Campaign-level Display stays on: the UI manages Display with ad group channel controls ("All Google channels"
      // includes Display). The API default was false until the week of Dec 1, 2026, and false is refused after it
      // (spec DEMAND_GEN_DISPLAY_CHANGE), so the UI always sends true and the channel controls mean what they say.
      p.networkSettings = { targetGoogleSearch: false, targetSearchNetwork: false, targetContentNetwork: true, targetYouTube: true };
      p.demandGen = { merchant: d.merchant.merchantId ? { merchantId: d.merchant.merchantId, feedLabel: d.merchant.feedLabel } : null, adGroupLevelTargeting: true };
      const ch = d.adGroup.channels;
      p.adGroups = [
        {
          name: d.adGroup.name.trim(),
          type: "DEMAND_GEN",
          audienceTargetingMode: "TARGETING",
          optimizedTargeting: d.adGroup.optimizedTargeting,
          demandGen: {
            channelControls: { strategy: ch.strategy, selected: { youtubeInStream: ch.youtubeInStream, youtubeInFeed: ch.youtubeInFeed, youtubeShorts: ch.youtubeShorts, discover: ch.discover, gmail: ch.gmail, display: ch.display, maps: ch.maps } },
            locations: [],
            languages: [],
          },
          ...adGroupTargeting(d),
          ads: d.creatives.map((c) => creativePayload(c, type, d.subtype, ids)),
        },
      ];
      break;
    }
    case "VIDEO": {
      p.networkSettings = { targetGoogleSearch: false, targetSearchNetwork: false, targetContentNetwork: d.videoNetworks.videoPartners, targetYouTube: true };
      p.video = {
        youtubeChannelId: null,
        adFormats: undefined,
        targetFrequency: d.subtype === "VIDEO_REACH_TARGET_FREQUENCY" ? { count: Number(d.targetFrequency) || 2, timeUnit: "WEEK" } : null,
        networks: d.videoNetworks,
      };
      const spec = CAMPAIGN_TYPES.VIDEO.subtypes.find((s) => s.id === d.subtype);
      p.adGroups = [{ name: d.adGroup.name.trim(), type: spec?.defaultAdGroupType ?? "VIDEO_RESPONSIVE", audienceTargetingMode: "TARGETING", ...adGroupTargeting(d), ads: d.creatives.map((c) => creativePayload(c, type, d.subtype, ids)) }];
      break;
    }
    case "DISPLAY": {
      p.networkSettings = { targetGoogleSearch: false, targetSearchNetwork: false, targetContentNetwork: true, targetYouTube: false };
      p.display = { migrationNotice: true, optimizedTargetingDefault: d.adGroup.optimizedTargeting };
      const bt = resolvedBidType(d);
      p.adGroups = [
        {
          name: d.adGroup.name.trim(),
          type: "DISPLAY_STANDARD",
          ...(bt === "MANUAL_CPC" ? { cpcBid: parseMoney(d.adGroup.cpcBid) } : {}),
          audienceTargetingMode: "TARGETING",
          optimizedTargeting: d.adGroup.optimizedTargeting,
          ...adGroupTargeting(d),
          ads: d.creatives.map((c) => creativePayload(c, type, d.subtype, ids)),
        },
      ];
      break;
    }
    case "APP": {
      p.networkSettings = { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: true, targetYouTube: true };
      p.app = { appId: d.app.appId.trim(), appStore: d.app.appStore, selectedConversionActionIds: [] };
      p.adGroups = [{ name: d.adGroup.name.trim(), type: "APP", ads: d.creatives.map((c) => creativePayload(c, type, d.subtype, ids)) }];
      delete p.adSchedule;
      break;
    }
  }
  if (type === "LOCAL_SERVICES") return localServicesPayload(d, p);
  if (type === "SHOPPING" && audienceCriteria.length) (p.adGroups as Array<Record<string, unknown>>)[0]!.audiences = { segments: audienceCriteria, excluded: [], mode: d.audienceMode };
  return p;
}

/** Keywordless, no ad groups: the weekly budget replaces budget.amount (Google divides it by 7). */
function localServicesPayload(d: WizardDraft, base: Record<string, unknown>): Record<string, unknown> {
  const ls = lsaOf(d);
  const keep = ["customerId", "type", "subtype", "name", "status", "draft", "startDate", "endDate", "geoTargetTypeSetting", "locations", "excludedLocations", "languages", "adSchedule", "trackingTemplate", "finalUrlSuffix"];
  const p: Record<string, unknown> = Object.fromEntries(Object.entries(base).filter(([k]) => keep.includes(k)));
  p.objective = d.objective ?? "LEADS";
  p.localServices = { jobTypes: ls.jobTypes, messageLeads: ls.messageLeads, bookingLeads: ls.bookingLeads, weeklyBudget: parseMoney(ls.weeklyBudget) };
  const cpa = d.setTarget ? parseMoney(d.targetCpa) : null;
  p.bidding = { type: "MAXIMIZE_CONVERSIONS", focus: "CONVERSIONS", ...(cpa ? { targetCpa: cpa } : {}) };
  return p;
}

const ALL_AGES: GoogleAgeRange[] = ["AGE_RANGE_18_24", "AGE_RANGE_25_34", "AGE_RANGE_35_44", "AGE_RANGE_45_54", "AGE_RANGE_55_64", "AGE_RANGE_65_UP", "AGE_RANGE_UNDETERMINED"];
const ALL_GENDERS: GoogleGender[] = ["FEMALE", "MALE", "UNDETERMINED"];

/** Demographics are stored as exclusions (unchecked boxes in Google's Demographics table). Empty selection = all. */
export function demographicsPayload(ages: GoogleAgeRange[], genders: GoogleGender[]): Record<string, unknown> | null {
  if (!ages.length && !genders.length) return null;
  return {
    excluded: { ageRanges: ages.length ? ALL_AGES.filter((a) => !ages.includes(a)) : [], genders: genders.length ? ALL_GENDERS.filter((g) => !genders.includes(g)) : [], parentalStatuses: [], incomeRanges: [] },
    bidModifiers: [],
  };
}

function adGroupTargeting(d: WizardDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const segs = d.adGroup.audiences.map((a) => ({ segmentType: a.segmentType, segmentId: a.segmentId }));
  if (segs.length) out.audiences = { segments: segs, excluded: [], mode: "TARGETING" };
  const demo = demographicsPayload(d.adGroup.ageRanges, d.adGroup.genders);
  if (demo) out.demographics = demo;
  const ck = lines(d.adGroup.contentKeywords);
  const pl = lines(d.adGroup.placements);
  if (ck.length || pl.length) out.content = { ...(ck.length ? { contentKeywords: ck } : {}), ...(pl.length ? { placements: pl } : {}) };
  return out;
}

/** Images and videos the publish step must create as library assets first (no asset id yet). */
export function pendingMediaAssets(d: WizardDraft): { images: ImageChoice[]; videos: VideoChoice[] } {
  const images: ImageChoice[] = [];
  const videos: VideoChoice[] = [];
  const addI = (i: ImageChoice | null) => i && !i.assetId && !images.some((x) => x.key === i.key && x.fieldType === i.fieldType) && images.push(i);
  const addV = (v: VideoChoice) => !v.assetId && !videos.some((x) => x.youtubeVideoId === v.youtubeVideoId) && videos.push(v);
  if (d.type === "SEARCH") {
    addI(d.businessLogo);
    d.searchImages.forEach(addI);
  }
  if (d.type === "PERFORMANCE_MAX") d.assetGroup.videos.forEach(addV);
  if (d.type && d.type !== "SEARCH" && d.type !== "PERFORMANCE_MAX" && d.type !== "LOCAL_SERVICES") {
    for (const c of d.creatives) {
      c.images.forEach(addI);
      c.logos.forEach(addI);
      c.cards.forEach((k) => addI(k.image));
      c.videos.forEach(addV);
    }
  }
  return { images, videos };
}

// ---------------------------------------------------------------------------------------------
// Budget recommendations ("Recommended budget" options)
// ---------------------------------------------------------------------------------------------

export interface BudgetOption {
  amount: number;
  label: string;
  weeklyClicks: number;
  weeklyConversions: number;
  weeklyCost: number;
  /** Video campaigns: Google estimates impressions (CPM bidding) or views (CPV / conversion bidding), not clicks. */
  weeklyVideo?: { metric: "impressions" | "views"; value: number };
  recommended: boolean;
}

/**
 * Three budget options like Google's budget step. Estimates come from the brand's keyword universe
 * (search volume x expected CTR x top-of-page CPC) for Search/Shopping, and from target CPA for the rest.
 * These are coaching estimates, not delivery promises (Google labels them "estimated").
 */
export function budgetOptions(d: WizardDraft, brand: Brand | null | undefined): BudgetOption[] {
  const g = brand?.google;
  const cvr = brand?.funnel?.searchCvr ?? 0.03;
  const kwTexts = d.type === "SEARCH" ? d.adGroups.flatMap((a) => keywordsForPayload(a.keywordsText).map((k) => k.text.toLowerCase())) : [];
  let dailyDemandCost = 0;
  let avgCpc = 1.5;
  if (g?.keywords?.length) {
    const pool = kwTexts.length ? g.keywords.filter((k) => kwTexts.some((t) => k.text.toLowerCase().includes(t) || t.includes(k.text.toLowerCase()))) : g.keywords.filter((k) => !k.branded).slice(0, 25);
    const use = pool.length ? pool : g.keywords.slice(0, 25);
    let clicks = 0;
    let cost = 0;
    for (const k of use) {
      const c = (k.monthlyVolume / 30.4) * Math.min(0.12, k.expectedCtr) * 0.6;
      const cpc = (k.lowTopBid + k.highTopBid) / 2;
      clicks += c;
      cost += c * cpc;
    }
    avgCpc = clicks ? cost / clicks : avgCpc;
    dailyDemandCost = cost;
  }
  const cpa = parseMoney(d.targetCpa) ?? brand?.economics?.breakEvenCpa ?? 50;
  let rec: number;
  if (d.type === "SEARCH" || d.type === "SHOPPING") rec = Math.max(10, Math.min(dailyDemandCost * 0.5, 500));
  else if (d.type === "DEMAND_GEN") rec = Math.max(20, cpa * BUDGET_GUIDANCE.demandGenDailyBudgetMultipleOfTargetCpa * (d.setTarget ? 1 : 0.5));
  else if (d.type === "PERFORMANCE_MAX") rec = Math.max(20, cpa * BUDGET_GUIDANCE.pmaxMultipleOfTargetCpa);
  else if (d.type === "APP") rec = Math.max(20, cpa * (d.subtype === "APP_INSTALLS" ? 10 : BUDGET_GUIDANCE.appActionsMultipleOfTargetCpa));
  else rec = 30;
  rec = Math.round(rec);
  const opts = [Math.max(5, Math.round(rec * 0.6)), rec, Math.round(rec * 1.6)];
  const pmaxCpc = d.type === "VIDEO" || d.type === "DISPLAY" ? avgCpc * 0.5 : avgCpc;
  return opts.map((amount, i) => {
    const weeklyCost = amount * 7;
    // Diminishing returns: higher budgets buy pricier clicks.
    const effCpc = pmaxCpc * (1 + 0.18 * i);
    const weeklyClicks = Math.round(weeklyCost / effCpc);
    const out: BudgetOption = { amount, label: i === 1 ? "Recommended" : i === 0 ? "Lower" : "Higher", weeklyClicks, weeklyConversions: Math.round(weeklyClicks * cvr * 10) / 10, weeklyCost, recommended: i === 1 };
    if (d.type === "VIDEO") {
      const yt = g?.youtube;
      const bid = resolvedBidType(d);
      const cpmBased = bid === "TARGET_CPM" || bid === "MANUAL_CPM";
      const unit = cpmBased ? (yt?.cpm ?? 9) / 1000 : (yt?.cpv ?? 0.04);
      out.weeklyVideo = { metric: cpmBased ? "impressions" : "views", value: Math.round(weeklyCost / (unit * (1 + 0.18 * i))) };
    }
    return out;
  });
}

/** Max monthly charge preview for the Budget step copy. */
export function monthlyMax(daily: number): number {
  return Math.round(daily * DAILY_BUDGET.monthlyChargeLimitMultiplier * 100) / 100;
}

export { addDays };
