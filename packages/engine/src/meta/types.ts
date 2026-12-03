// OWNER: meta-spec (stage 1), then FROZEN for stage 2. See docs/platforms/meta.md.
//
// The complete simulated Meta Ads entity model. Stage-2 teams:
//   commands team  -> packages/engine/src/meta/commands/**
//   delivery team  -> packages/engine/src/meta/delivery/** and packages/engine/src/meta/reporting/**
//   ui-manage / ui-create -> apps/web (read-only consumers of this state)
//
// WRITER annotations. Each field that more than one team could touch is tagged:
//   [C] written by the commands team (command handlers, at command time)
//   [D] written by the delivery team (metaTick, every simulated hour / day)
//   [C,D] both: the comment says who writes what
//   [S] system: written by shared helpers in model.ts (ensureMetaAccount, newMetaId)
// Fields without a tag are [C]. Delivery must never write [C] fields and vice versa, except via the
// documented hand-offs (e.g. review.decision is computed by [C] at submit time; [D] flips the
// visible status when review.completesAt passes).
//
// DRAFTS (mirrors Ads Manager):
//   - An entity created in the Ads Manager UI starts unpublished: `publishedAt === null`, and its
//     delivery status shows "Draft". Delivery ignores unpublished entities entirely.
//   - Editing a PUBLISHED entity from the UI (asDraft: true) does not change the top-level fields.
//     The changes are stored in `draft.changes` (a Partial of the entity's *Editable interface)
//     and the row shows "In draft". The bottom publish bar counts entities with drafts.
//   - meta.drafts.publish validates, merges `draft.changes` into the top-level fields, sets
//     publishedAt (first time), computes significant edits / learning reset and re-review, and
//     clears `draft`. meta.drafts.discard drops `draft` (or deletes never-published entities).
//   - API/MCP/CLI actors default to asDraft: false (the Marketing API has no drafts) and write the
//     top-level fields immediately with the same validation as publish.
//   - The on/off toggle in tables publishes immediately (it never creates a draft).
//   - UI shows "effective" values = top-level fields overlaid with draft.changes (model.withDraft()).

import type { ISODate, ISODateTime } from "../core/time.ts";
import type {
  MetaObjective,
  MetaConversionLocation,
  MetaPerformanceGoal,
  MetaBillingEvent,
} from "./spec/objectives.ts";
import type { MetaBidStrategy, MetaBudgetType } from "./spec/bidding.ts";
import type { MetaPlacementPosition, MetaPublisherPlatform, MetaDevice, MetaInventoryFilter } from "./spec/placements.ts";
import type { MetaAdFormat, MetaCtaType, MetaCreativeEnhancement, MetaAdDestination } from "./spec/creative.ts";
import type { MetaAttributionModel } from "./spec/attribution.ts";
import type { MetaSpecialAdCategory } from "./spec/special-ad-categories.ts";
import type { MetaLearningLimitedReason } from "./spec/learning.ts";
import type { MetaConfiguredStatus, MetaReviewStatus, MetaDeliveryStatus } from "./spec/statuses.ts";
import type {
  MetaStandardEvent,
  MetaAppEvent,
  MetaDatasetConnectionMethod,
  MetaMatchKey,
  MetaCustomConversionRuleOperator,
  MetaDatasetDiagnosticCode,
} from "./spec/events.ts";
import type { MetaCustomAudienceSource, MetaGender, MetaLocationType } from "./spec/audiences.ts";
import type { MetaRanking } from "./spec/reporting.ts";
import type {
  MetaPaymentMethodType,
  MetaCatalogVertical,
  MetaLeadFormType,
  MetaLeadPrefillQuestion,
  MetaLeadCustomQuestionType,
  MetaLeadStage,
  MetaExperimentType,
  MetaAbTestVariable,
  MetaRuleAction,
  MetaRuleMetric,
  MetaRuleOperator,
  MetaRuleTimeRange,
  MetaRecommendationType,
  MetaAppStore,
} from "./spec/tools.ts";

/** 18-digit Meta-style id for campaigns/ad sets/ads/creatives (e.g. "120215678901234567").
 * Other objects use their real-world shapes (see model.newMetaId). */
export type MetaId = string;
/** Core ad account id, "act_<digits>" (SimState.accounts key). */
export type MetaAccountId = string;
export type MetaLevel = "campaign" | "adset" | "ad";

// ---------------------------------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------------------------------

export interface MetaState {
  version: 1;
  /** Business portfolios (formerly Business Manager). One per brand by default. [S,C] */
  businesses: Record<string, MetaBusiness>;
  /** Facebook Pages. [S,C] (followers etc. [D]) */
  pages: Record<string, MetaPage>;
  /** Instagram professional accounts. [S,C] */
  instagramAccounts: Record<string, MetaInstagramAccount>;
  /** Simulated apps for App promotion (one per brand when the brand has an app). [S,C] */
  apps: Record<string, MetaApp>;
  /** Meta-specific settings per ad account, keyed by core account id ("act_..."). [S,C,D] */
  accounts: Record<MetaAccountId, MetaAdAccountSettings>;

  campaigns: Record<MetaId, MetaCampaign>;
  adSets: Record<MetaId, MetaAdSet>;
  ads: Record<MetaId, MetaAd>;
  /** Immutable creative snapshots (Marketing API adcreatives), created when an ad is published
   * with new creative content. Reporting by creative and "Use existing creative" read these. [C] */
  creatives: Record<MetaId, MetaAdCreative>;

  /** Media library (Ads Manager "Media"). [C] (video processing status [D]) */
  images: Record<string, MetaImage>;
  videos: Record<string, MetaVideo>;
  /** Organic posts on Pages/IG accounts usable as "Use existing post". [S,C] (engagement [D]) */
  posts: Record<string, MetaPost>;

  customAudiences: Record<string, MetaCustomAudience>;
  savedAudiences: Record<string, MetaSavedAudience>;

  datasets: Record<string, MetaDataset>;
  customConversions: Record<string, MetaCustomConversion>;

  catalogs: Record<string, MetaCatalog>;
  products: Record<string, MetaProduct>;
  productSets: Record<string, MetaProductSet>;

  leadForms: Record<string, MetaLeadForm>;
  /** Leads, bounded per form (spec LEADS_KEPT_PER_FORM). Created by [D], stage edited by [C]. */
  leads: Record<string, MetaLead>;

  experiments: Record<string, MetaExperiment>;
  rules: Record<string, MetaAutomatedRule>;

  /** Recommendations (Opportunity score). Generated by [D], applied/dismissed by [C]. */
  recommendations: Record<string, MetaRecommendation>;

  /** Saved column presets and saved reports (Ads Reporting). [C] */
  columnPresets: Record<string, MetaColumnPreset>;
  savedReports: Record<string, MetaSavedReport>;

  /** Ad Library entries for simulated competitor advertisers (seeded from market brands). [D] */
  adLibrary: MetaAdLibraryEntry[];
}

// ---------------------------------------------------------------------------------------------
// Business assets
// ---------------------------------------------------------------------------------------------

export interface MetaBusiness {
  id: string; // 15-16 digits
  name: string;
  brandId: string | null;
  createdAt: ISODateTime;
  verificationStatus: "not_verified" | "pending" | "verified";
  primaryPageId: string | null;
  adAccountIds: MetaAccountId[];
  pageIds: string[];
  instagramAccountIds: string[];
  datasetIds: string[];
  catalogIds: string[];
  appIds: string[];
  /** People with access (simulated; the learner is always "You", full control). */
  people: MetaBusinessPerson[];
  /** Verified domains (Brand safety > Domains). */
  domains: { domain: string; verified: boolean; verifiedAt: ISODateTime | null }[];
  /** Block lists for Audience Network / in-stream (Brand safety). */
  blockLists: { id: string; name: string; domains: string[]; createdAt: ISODateTime }[];
  /** Ads about social issues, elections or politics: authorization + disclaimers. */
  politicalAuthorization: { status: "none" | "pending" | "authorized"; disclaimers: { id: string; paidForBy: string; createdAt: ISODateTime }[] };
}

export interface MetaBusinessPerson {
  id: string;
  name: string;
  email: string;
  role: "full_control" | "partial_access";
  isYou: boolean;
  addedAt: ISODateTime;
}

export interface MetaPage {
  id: string; // 15 digits, e.g. "102345678901234"
  businessId: string;
  name: string;
  username: string | null;
  category: string;
  /** Media library image id or bundled path. */
  profileImage: string | null;
  coverImage: string | null;
  website: string | null;
  phone: string | null;
  /** [D] grows with Page likes from ads. */
  followers: number;
  likes: number;
  createdAt: ISODateTime;
  /** Linked WhatsApp business number (WhatsApp destinations). */
  whatsappNumber: string | null;
  messengerEnabled: boolean;
}

export interface MetaInstagramAccount {
  id: string; // 17 digits, e.g. "17841401234567890"
  businessId: string;
  pageId: string | null;
  username: string;
  name: string;
  profileImage: string | null;
  accountType: "business" | "creator";
  /** [D] grows with follows from ads. */
  followers: number;
  createdAt: ISODateTime;
}

export interface MetaApp {
  id: string; // 15-16 digits
  businessId: string;
  name: string;
  stores: { store: MetaAppStore; storeUrl: string; storeId: string }[];
  sdkInstalled: boolean;
  /** App events dataset (app SDK events flow into this dataset). */
  datasetId: string | null;
  createdAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Ad account (Meta-specific). Core AdAccount (balance, status, spendCap) lives in SimState.accounts.
// ---------------------------------------------------------------------------------------------

export interface MetaAdAccountSettings {
  accountId: MetaAccountId;
  businessId: string;
  /** Defaults used by the creation flow. */
  defaultPageId: string | null;
  defaultInstagramAccountId: string | null;
  defaultDatasetId: string | null;
  /** Default attribution for new ad sets. */
  defaultAttribution: MetaAttributionSetting;
  /** Account-level placement exclusions (allowed with Advantage+ placements). */
  placementExclusions: MetaPlacementPosition[];
  /** Account-level placement exclusions by objective ("Placement controls" > by objective). They apply to every
   * campaign with that objective, on top of `placementExclusions`. For Sales, Leads and App promotion this is the
   * only way to keep ads out of a placement (no manual placements at the ad set level). Optional: older saves. */
  placementExclusionsByObjective?: Partial<Record<string, MetaPlacementPosition[]>>;
  brandSafety: { inventoryFilter: MetaInventoryFilter; blockListIds: string[]; contentTypeExclusions: string[] };
  /** Account spending limit as the learner sees it. Core AdAccount.spendCap stores the absolute
   * cap = spendingLimitBaseline + spendingLimit, so "Reset" works like Meta's (spent since reset). [C] */
  spendingLimit: number | null;
  spendingLimitBaseline: number;
  spendingLimitResetAt: ISODateTime | null;
  /** Spending limit changes made on the account's current local day (Graph allows 10 per day). */
  spendingLimitChanges?: { date: ISODate; count: number };
  billing: MetaBillingState;
  /** Selected column preset id per level (UI preference persisted like Ads Manager does). [C] */
  tablePrefs: { columnPresetId: string; datePreset: string; breakdown: string | null; attributionComparison: boolean };
  /** Opportunity score for the account. [D] */
  opportunityScore: { score: number; updatedAt: ISODateTime | null };
  /** Account quality / restrictions (Account quality page). [C,D] */
  accountQuality: { status: "ok" | "restricted" | "disabled"; issues: MetaIssue[] };
  /** [D] runtime totals used for pacing, billing thresholds and "ad limits per Page". */
  runtime: { spendToday: number; spendTodayDate: ISODate | null; highestMonthlySpend: number };
  createdAt: ISODateTime;
}

export interface MetaBillingState {
  paymentModel: "automatic" | "manual";
  paymentMethods: MetaPaymentMethod[];
  /** Current billing threshold in USD. [D] ladders up after successful charges. */
  threshold: number;
  thresholdLadderStep: number;
  /** Accrued spend not yet billed. [D] */
  unbilledSpend: number;
  /** Day of month for the monthly bill. */
  billingDay: number;
  nextBillDate: ISODate | null;
  /** Transactions (Payment activity). [D] creates charges; [C] creates manual payments/refunds. Bounded 500. */
  transactions: MetaBillingTransaction[];
  /** Payment failed: account unsettled until paid. [D] sets, [C] clears via meta.billing.payNow. */
  failedPayment: { amount: number; at: ISODateTime } | null;
}

export interface MetaPaymentMethod {
  id: string;
  type: MetaPaymentMethodType;
  /** Display label e.g. "Visa ···· 4242" (simulated, never real card data). */
  label: string;
  last4: string | null;
  expires: string | null; // "MM/YY"
  isPrimary: boolean;
  /** Simulated: a method can be set to fail to teach payment failure flows. */
  simulateFailure: boolean;
  addedAt: ISODateTime;
}

export interface MetaBillingTransaction {
  id: string; // transaction id like "1234567890123456-1234567"
  at: ISODateTime;
  kind: "threshold_charge" | "monthly_charge" | "manual_payment" | "prepaid_funding" | "refund" | "credit";
  amount: number;
  status: "paid" | "failed" | "pending";
  paymentMethodId: string | null;
  /** Billing period covered. */
  periodFrom: ISODate | null;
  periodTo: ISODate | null;
  /** Optional note shown in Payment activity (prepaid_funding: "Opening paper money" for the account's starting funds). */
  description?: string;
}

// ---------------------------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------------------------

export interface MetaBudget {
  type: MetaBudgetType;
  /** USD. Daily or lifetime amount. */
  amount: number;
}

/** Budget scheduling: increase budget during a period (daily-budget campaigns/ad sets only). */
export interface MetaBudgetSchedule {
  id: string;
  startTime: ISODateTime;
  endTime: ISODateTime;
  increaseType: "PERCENT" | "AMOUNT";
  /** Percent (e.g. 50 = +50%) or USD amount added to the daily budget. */
  value: number;
}

export interface MetaAttributionSetting {
  model: MetaAttributionModel;
  clickThroughDays: 1 | 7;
  engageThroughDays: 0 | 1;
  viewThroughDays: 0 | 1;
}

export interface MetaSchedule {
  startTime: ISODateTime;
  /** null = "Ongoing" (daily budgets only). */
  endTime: ISODateTime | null;
}

/** Ad scheduling (dayparting): lifetime budgets only. days 0=Sunday. Hours in account time. */
export interface MetaDaypart {
  days: number[];
  startMinute: number; // 0..1440, multiple of 60
  endMinute: number;
}

export interface MetaIssue {
  /** Stable code e.g. "LEARNING_LIMITED", "AD_REJECTED", "PAYMENT_FAILED", "NO_DATASET_EVENTS". */
  code: string;
  severity: "error" | "warning" | "info";
  title: string;
  message: string;
  /** Who raised it (so each team only clears its own). */
  source: "commands" | "delivery" | "review";
  createdAt: ISODateTime;
  /** Optional fix: a command the UI can offer as a one-click fix. */
  fix?: { label: string; command: string; payload: Record<string, unknown> };
}

/** Unpublished edits on a published entity (see header). */
export interface MetaDraft<T> {
  changes: Partial<T>;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  actor: string;
}

/** Common bookkeeping on campaigns, ad sets and ads. */
export interface MetaEntityBase {
  id: MetaId;
  accountId: MetaAccountId;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** null = never published ("Draft"). [C] */
  publishedAt: ISODateTime | null;
  /** Unpublished edits. [C] */
  draft: MetaDraft<unknown> | null;
  /** When status became ARCHIVED / DELETED. [C] */
  archivedAt: ISODateTime | null;
  deletedAt: ISODateTime | null;
  /** Issues shown in the Delivery column tooltip / "Actions" column. [C] adds validation/review
   * issues, [D] adds delivery issues; each team removes only issues with its own `source`. */
  issues: MetaIssue[];
  /** Created via "Duplicate": source entity id. */
  duplicatedFrom: MetaId | null;
  /** Experiment this entity belongs to (A/B test cell). [C] */
  experimentId: string | null;
}

/** Delivery runtime common to campaign/ad set/ad. All [D]. */
export interface MetaDeliveryRuntime {
  /** Delivery column status computed by delivery each tick (UI may also call
   * model.computeDeliveryStatus for instant feedback between ticks). */
  status: MetaDeliveryStatus;
  /** Spend today (account date) and lifetime; used for pacing and the Budget column "spent" bar. */
  spendToday: number;
  spendTodayDate: ISODate | null;
  spendThisWeek: number;
  weekStart: ISODate | null;
  lifetimeSpend: number;
  lifetimeImpressions: number;
  lastDeliveredAt: ISODateTime | null;
  firstDeliveredAt: ISODateTime | null;
  /** Pacing multiplier the delivery model applies (1 = even). */
  pacing: number;
  /** Ran out of budget today ("Budget spent" hint). */
  budgetExhaustedToday: boolean;
  /** Hours delivered at least one impression (for "Recently completed", rules). */
  completedAt: ISODateTime | null;
}

// ---------------------------------------------------------------------------------------------
// Campaign
// ---------------------------------------------------------------------------------------------

/** Fields editable via create/update/drafts. Delivery never writes these. */
export interface MetaCampaignEditable {
  name: string;
  status: MetaConfiguredStatus;
  /** Immutable after publish. */
  objective: MetaObjective;
  buyingType: "AUCTION" | "RESERVED";
  /** Immutable after publish (Meta: can't change special ad category of a published campaign). */
  specialAdCategories: MetaSpecialAdCategory[];
  /** ISO country codes (special_ad_category_country). Required when a category is set. */
  specialAdCategoryCountries: string[];
  /** The "Advantage+" toggle in campaign setup ("Advantage+ on" vs manual). When true the UI hides
   * manual controls and commands enforce the three levers (budget at campaign level, Advantage+
   * audience on >= 1 ad set, Advantage+ placements on all ad sets). Only Sales/App/Leads. */
  advantagePlusSetup: boolean;
  /** Advantage+ campaign budget (formerly CBO). When true, `budget` and `bidStrategy` live here. */
  advantageCampaignBudget: boolean;
  budget: MetaBudget | null;
  bidStrategy: MetaBidStrategy | null;
  /** Campaign-level bid amount (cost per result goal / bid cap) when CBO uses one. */
  bidAmount: number | null;
  roasGoal: number | null;
  budgetSchedules: MetaBudgetSchedule[];
  /** Campaign spending limit (optional). */
  spendCap: number | null;
  /** Sales campaigns: "Catalog" toggle (Advantage+ catalog ads). */
  catalogId: string | null;
  /** Campaign-level schedule (lifetime CBO budgets need it; otherwise derived from ad sets). */
  schedule: MetaSchedule | null;
  /** "A/B test" toggle in setup (creates an experiment on publish). */
  abTestEnabled: boolean;
  /** Labels shown nowhere in Meta's UI but useful for scenarios; optional. */
  tags: string[];
}

export interface MetaCampaign extends MetaEntityBase, MetaCampaignEditable {
  draft: MetaDraft<MetaCampaignEditable> | null;
  /** Derived Advantage+ state (advantage_state), recomputed by [C] on every publish/edit via
   * model.computeAdvantageState(). */
  advantageState: MetaAdvantageState;
  /** Last significant edit at campaign level (CBO budget/bid changes). [C] */
  lastSignificantEditAt: ISODateTime | null;
  delivery: MetaDeliveryRuntime;
  /** [D] CBO allocation shares across ad sets (adSetId -> share 0..1) from the last day. */
  budgetAllocation: Record<MetaId, number>;
}

export interface MetaAdvantageState {
  state: "ADVANTAGE_PLUS_SALES" | "ADVANTAGE_PLUS_APP" | "ADVANTAGE_PLUS_LEADS" | "DISABLED";
  budget: "ENABLED" | "DISABLED";
  audience: "ENABLED" | "DISABLED";
  placement: "ENABLED" | "DISABLED";
}

// ---------------------------------------------------------------------------------------------
// Ad set
// ---------------------------------------------------------------------------------------------

export interface MetaConversionEvent {
  /** Dataset (pixel) id for website/offline events; app id for app events. */
  datasetId: string | null;
  appId: string | null;
  /** Standard event, app event, or "custom_conversion". */
  eventName: MetaStandardEvent | MetaAppEvent | "custom_conversion";
  customConversionId: string | null;
}

export interface MetaGeoLocation {
  /** Key from spec/targeting.ts ALL_LOCATIONS, or "zip:77479", "pin:<lat>,<lng>". */
  key: string;
  name: string;
  type: "country" | "region" | "city" | "zip" | "dma" | "pin";
  countryCode: string;
  /** Radius around cities/pins. */
  radius: number | null;
  radiusUnit: "mile" | "kilometer" | null;
}

export interface MetaLocationTargeting {
  include: MetaGeoLocation[];
  exclude: MetaGeoLocation[];
  locationType: MetaLocationType;
}

export interface MetaDetailedTargetingItem {
  id: string;
  name: string;
  type: "interests" | "behaviors" | "demographics";
}

export interface MetaAudienceTargeting {
  /** Advantage+ audience on (default). Then age/gender/detailed/custom audiences below are
   * SUGGESTIONS, and `controls` are the hard limits. */
  advantageAudience: boolean;
  /** Audience controls (always enforced). */
  locations: MetaLocationTargeting;
  /** Advantage+ audience minimum age control (18..25). Ignored when advantageAudience is false. */
  minAgeControl: number;
  languages: number[];
  excludedCustomAudienceIds: string[];
  /** Original audience options (or suggestions when advantageAudience is on). */
  ageMin: number; // 18..65
  ageMax: number; // 18..65 (65 = 65+)
  gender: MetaGender;
  customAudienceIds: string[];
  /** Detailed targeting: OR within a group, AND across groups ("Define further" / narrow). */
  detailedTargeting: MetaDetailedTargetingItem[][];
  /** Always empty for new ad sets (exclusions removed 2025); kept for legacy data. */
  detailedTargetingExclusions: MetaDetailedTargetingItem[];
  /** Relaxation toggles for original audience options. */
  advantageDetailedTargeting: boolean;
  advantageLookalike: boolean;
  advantageCustomAudience: boolean;
  /** Saved audience this was loaded from (informational; edits don't sync back). */
  savedAudienceId: string | null;
  /** Connections / Page fans targeting (legacy). */
  connections: { pageIds: string[]; excludePageIds: string[] };
}

export interface MetaPlacementSettings {
  mode: "advantage" | "manual";
  devices: MetaDevice;
  /** Manual placements only. */
  platforms: MetaPublisherPlatform[];
  positions: MetaPlacementPosition[];
  /** "Specific mobile devices & operating systems". */
  mobileOs: "all" | "ios" | "android";
  wifiOnly: boolean;
  /** "Allow limited spending to excluded placements": excluded positions (by the account's placement controls or
   * left out of a manual selection) that may still get up to 5% of the ad set's delivery in total, when they're
   * likely to improve performance (spec/placements.ts LIMITED_SPEND). Empty or missing = fully excluded. */
  limitedSpend?: MetaPlacementPosition[];
}

export interface MetaAdSetEditable {
  name: string;
  status: MetaConfiguredStatus;
  conversionLocation: MetaConversionLocation;
  performanceGoal: MetaPerformanceGoal;
  conversionEvent: MetaConversionEvent | null;
  /** Page used for Page-based locations (messaging, instant forms, calls, Page likes). */
  pageId: string | null;
  appId: string | null;
  /** Message destinations selected (Messaging apps location). */
  messagingApps: ("messenger" | "instagram" | "whatsapp")[];
  /** Ad set budget (null when campaign uses Advantage+ campaign budget). */
  budget: MetaBudget | null;
  budgetSchedules: MetaBudgetSchedule[];
  /** Ad set bid strategy (null when CBO sets it at campaign level). */
  bidStrategy: MetaBidStrategy | null;
  bidAmount: number | null;
  roasGoal: number | null;
  billingEvent: MetaBillingEvent;
  /** CBO only: ad set spend limits (USD; daily or lifetime matching the campaign budget type). */
  spendLimits: { min: number | null; max: number | null } | null;
  schedule: MetaSchedule;
  /** Lifetime budgets only. Empty = run all the time. */
  dayparting: MetaDaypart[];
  attribution: MetaAttributionSetting;
  audience: MetaAudienceTargeting;
  placements: MetaPlacementSettings;
  /** Reach goal frequency cap. */
  frequencyCap: { impressions: number; days: number } | null;
  /** Advantage+ catalog ads: product set this ad set promotes. */
  productSetId: string | null;
  /** "Dynamic creative" (legacy toggle, replaced by flexible format). */
  dynamicCreative: boolean;
  /** EU DSA transparency fields (required when targeting the EU). */
  dsaBeneficiary: string | null;
  dsaPayor: string | null;
  /** Value rules applied (bid adjustments by audience segment), optional advanced feature. */
  valueRuleSetId: string | null;
}

export interface MetaLearningState {
  /** [D] except `lastSignificantEditAt`/`resetCount` which [C] writes on significant edits. */
  phase: "learning" | "success" | "learning_limited" | "not_applicable" | "not_started";
  /** Start of the current learning window (publish or last significant edit). [C] sets on reset, [D] reads. */
  startedAt: ISODateTime | null;
  /** Optimization events since startedAt. [D] */
  eventsSinceStart: number;
  /** Rolling 7-day optimization events. [D] */
  eventsLast7d: number;
  /** Daily optimization events for the last 7 days (oldest first) to compute rolling sums. [D] */
  dailyEvents: { date: ISODate; events: number }[];
  exitedAt: ISODateTime | null;
  limitedReason: MetaLearningLimitedReason | null;
  /** [C] */
  lastSignificantEditAt: ISODateTime | null;
  /** [C] Count of significant edits (for coaching / scenario grading). */
  resetCount: number;
}

export interface MetaAdSet extends MetaEntityBase, MetaAdSetEditable {
  campaignId: MetaId;
  draft: MetaDraft<MetaAdSetEditable> | null;
  learning: MetaLearningState;
  delivery: MetaDeliveryRuntime;
  /** [D] estimated audience size (lower/upper) refreshed daily; commands may seed it on create
   * using the estimate helper exported by delivery (see docs). */
  audienceSize: { lower: number; upper: number } | null;
  /** [D] when paused, to detect the 7-day pause rule. [C] writes pausedAt on status change. */
  pausedAt: ISODateTime | null;
}

// ---------------------------------------------------------------------------------------------
// Ad + creative
// ---------------------------------------------------------------------------------------------

export interface MetaMediaRef {
  kind: "image" | "video";
  /** MetaImage.hash or MetaVideo.id. */
  id: string;
  /** Optional crops per aspect ratio (Ads Manager "Crop" per placement group). */
  crops?: Partial<Record<"1:1" | "4:5" | "9:16" | "1.91:1", { x: number; y: number; w: number; h: number }>>;
  /** Video thumbnail override (image hash). */
  thumbnailImageHash?: string | null;
}

export interface MetaCarouselCard {
  id: string;
  media: MetaMediaRef;
  headline: string;
  description: string;
  url: string;
  callToAction: MetaCtaType | null;
}

export interface MetaCreativeSpec {
  format: MetaAdFormat;
  /** Single image/video/flexible: 1..10 media. Carousel uses `carousel.cards`. */
  media: MetaMediaRef[];
  /** Up to 5 each (text options). The first is the "main" text. */
  primaryTexts: string[];
  headlines: string[];
  descriptions: string[];
  callToAction: MetaCtaType;
  destination: {
    type: MetaAdDestination;
    url: string | null;
    displayLink: string | null;
    deepLink: string | null;
    phoneNumber: string | null;
    leadFormId: string | null;
    appId: string | null;
    /** Messaging template / greeting for message destinations. */
    messageTemplate: string | null;
    instantExperienceId: string | null;
  };
  carousel: { cards: MetaCarouselCard[]; autoOrderByPerformance: boolean; endCard: boolean } | null;
  collection: { coverMedia: MetaMediaRef; productSetId: string | null; catalogId: string | null } | null;
  catalog: { catalogId: string; productSetId: string | null; mediaStyle: "carousel" | "collection" | "single" } | null;
  existingPost: { postId: string } | null;
  /** Placement asset customization: media per placement group. */
  placementCustomizations: Partial<Record<"feeds" | "stories_status_reels" | "instream" | "search" | "apps_and_sites", MetaMediaRef>>;
  /** Advantage+ creative enhancements opted in (individual toggles, MAPI v22+). */
  enhancements: Partial<Record<MetaCreativeEnhancement, boolean>>;
  /** Multi-advertiser ads (ad may appear with other businesses' ads). Default on in Meta. */
  multiAdvertiserAds: boolean;
  /** Partnership ad (creator handle). */
  partnership: { creatorUsername: string } | null;
  /** Languages: extra language versions keyed by language id. */
  translations: Record<string, { primaryText: string; headline: string; description: string }>;
}

export interface MetaAdEditable {
  name: string;
  status: MetaConfiguredStatus;
  /** Identity: Facebook Page and Instagram account (or "Use Facebook Page" for IG). */
  identity: { pageId: string | null; instagramAccountId: string | null; useFacebookPageForInstagram: boolean };
  creative: MetaCreativeSpec;
  /** Tracking section. */
  tracking: {
    websiteEvents: boolean;
    datasetId: string | null;
    appEvents: boolean;
    offlineEvents: boolean;
    /** "URL parameters" e.g. "utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}". */
    urlParameters: string;
  };
}

export interface MetaAdReview {
  /** Visible review status. [C] sets PENDING_REVIEW on submit; [D] moves to the decision at completesAt. */
  status: MetaReviewStatus;
  submittedAt: ISODateTime | null;
  /** When review finishes (computed by [C] from policy.reviewAd + REVIEW_TIMING at submit). */
  completesAt: ISODateTime | null;
  /** Pre-computed outcome (hidden until completesAt). [C] */
  decision: { status: "APPROVED" | "APPROVED_LIMITED" | "REJECTED"; reasons: MetaReviewReason[] } | null;
  reviewedAt: ISODateTime | null;
  /** Final reasons once visible. [D] copies from decision. */
  reasons: MetaReviewReason[];
  appeal: { status: "none" | "requested" | "in_review" | "approved" | "denied"; requestedAt: ISODateTime | null; completesAt: ISODateTime | null; decision: "approved" | "denied" | null } | null;
  /** Number of reviews (re-review on significant creative/targeting edits). [C] */
  reviewCount: number;
}

export interface MetaReviewReason {
  /** Policy id from the policy module (e.g. "personal_attributes", "unacceptable_business_practices"). */
  policy: string;
  title: string;
  message: string;
  /** Placement(s) affected for "Approved (limited)". */
  placements?: MetaPlacementPosition[];
}

export interface MetaAd extends MetaEntityBase, MetaAdEditable {
  campaignId: MetaId;
  adSetId: MetaId;
  draft: MetaDraft<MetaAdEditable> | null;
  /** Current immutable creative snapshot id (null until first publish). [C] */
  creativeId: MetaId | null;
  review: MetaAdReview;
  delivery: MetaDeliveryRuntime;
  /** Ad relevance diagnostics. [D] (UNKNOWN until 500 impressions). */
  rankings: { quality: MetaRanking; engagementRate: MetaRanking; conversionRate: MetaRanking; updatedAt: ISODateTime | null };
  /** [D] simulated creative quality/fatigue model inputs. */
  creativeHealth: { baseQuality: number; fatigue: number };
  /** Organic post created for the ad (shows comments/reactions). [C] creates, [D] updates counts. */
  postId: string | null;
}

export interface MetaAdCreative {
  id: MetaId;
  accountId: MetaAccountId;
  name: string;
  spec: MetaCreativeSpec;
  identity: MetaAdEditable["identity"];
  createdAt: ISODateTime;
  /** Ads using it. */
  adIds: MetaId[];
}

// ---------------------------------------------------------------------------------------------
// Media library and posts
// ---------------------------------------------------------------------------------------------

export interface MetaImage {
  /** 32-hex image hash (Marketing API image_hash), used as the id. */
  hash: string;
  accountId: MetaAccountId;
  name: string;
  /** data: URL (<= ~200 KB) or bundled path like "/sim-media/meta/coffee-1.jpg". */
  src: string;
  width: number;
  height: number;
  bytes: number;
  createdAt: ISODateTime;
  /** Simulated: auto-generated by Advantage+ creative (expand image, backgrounds). */
  generated: boolean;
  /** [D] simulated visual appeal score (0..1) used by delivery; [C] seeds deterministically. */
  appeal: number;
}

export interface MetaVideo {
  id: string; // 15-16 digits
  accountId: MetaAccountId;
  title: string;
  src: string;
  thumbnailSrc: string | null;
  width: number;
  height: number;
  durationSec: number;
  bytes: number;
  /** Processing state. [C] sets "processing" + readyAt on upload, [D] flips to "ready". */
  status: "processing" | "ready" | "error";
  readyAt: ISODateTime | null;
  createdAt: ISODateTime;
  appeal: number;
}

export interface MetaPost {
  id: string; // "<pageId>_<postId>" for Facebook, 17-digit for Instagram
  platform: "facebook" | "instagram";
  pageId: string | null;
  instagramAccountId: string | null;
  /** Ad-created ("dark") post vs organic post. */
  kind: "organic" | "ad";
  message: string;
  media: MetaMediaRef[];
  link: string | null;
  createdAt: ISODateTime;
  /** [D] */
  engagement: { reactions: number; comments: number; shares: number; saves: number };
  /** [D] a few simulated comments (bounded 20). */
  comments: { id: string; author: string; text: string; at: ISODateTime; hidden: boolean }[];
  eligibleForAds: boolean;
}

// ---------------------------------------------------------------------------------------------
// Audiences
// ---------------------------------------------------------------------------------------------

export interface MetaAudienceRule {
  /** Source-specific rule option (spec CUSTOM_AUDIENCE_SOURCE_INFO[source].ruleOptions). */
  option: string;
  /** Dataset / app / page / IG account / form / catalog ids the rule reads from. */
  sourceIds: string[];
  retentionDays: number | null;
  /** Website: URL rules; events: event names; video: video ids. */
  urlRules: { operator: "contains" | "equals" | "not_contains"; value: string }[];
  events: string[];
  /** Customer list upload summary (sim: counts only, never personal data). */
  customerList: { rows: number; identifiers: string[]; includesValue: boolean } | null;
  /** Exclude people matching (e.g. "purchased in last 30 days"). */
  exclude: { option: string; retentionDays: number | null } | null;
}

export interface MetaCustomAudience {
  id: string; // 17 digits e.g. "23851234567890123"
  accountId: MetaAccountId;
  name: string;
  description: string;
  type: "custom" | "lookalike";
  source: MetaCustomAudienceSource | "LOOKALIKE";
  rule: MetaAudienceRule | null;
  /** `countries` is empty for lookalikes created after Meta's change: they use the ad set's locations. */
  lookalike: { sourceAudienceId: string; countries: string[]; startPercent: number; endPercent: number } | null;
  /** [C] on create (status "populating", populateCompletesAt); [D] moves to ready / too_small and
   * refreshes size daily. */
  status: "populating" | "ready" | "too_small" | "expiring" | "error" | "deleted";
  populateCompletesAt: ISODateTime | null;
  /** [D] */
  size: { lower: number; upper: number } | null;
  /** Customer list match rate (0..1). [D] */
  matchRate: number | null;
  termsAcceptedAt: ISODateTime | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** [D] last time used by a delivering ad set (expiry after 2 years unused). */
  lastUsedAt: ISODateTime | null;
}

export interface MetaSavedAudience {
  id: string;
  accountId: MetaAccountId;
  name: string;
  /** Saved audiences store ORIGINAL audience options (advantageAudience false). */
  targeting: MetaAudienceTargeting;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** [D] */
  size: { lower: number; upper: number } | null;
}

// ---------------------------------------------------------------------------------------------
// Events Manager
// ---------------------------------------------------------------------------------------------

export interface MetaDataset {
  id: string; // 15-16 digits (pixel id)
  businessId: string;
  name: string;
  accountIds: MetaAccountId[];
  createdAt: ISODateTime;
  /** Connections set up in Events Manager. [C] */
  connections: {
    method: MetaDatasetConnectionMethod;
    status: "not_set_up" | "active" | "inactive" | "error";
    setUpAt: ISODateTime | null;
    /** Pixel: website URL; partner: partner name. */
    detail: string | null;
  }[];
  websiteUrl: string | null;
  /** Events the site sends (configured via "Set up events" / partner). [C] */
  trackedEvents: {
    eventName: MetaStandardEvent | string;
    browser: boolean;
    server: boolean;
    /** Sends event_id for deduplication between browser and server. */
    deduplication: boolean;
    sendsValue: boolean;
    matchKeys: MetaMatchKey[];
  }[];
  settings: {
    automaticAdvancedMatching: boolean;
    automaticAdvancedMatchingKeys: MetaMatchKey[];
    firstPartyCookies: boolean;
    coreSetup: boolean;
    trafficPermissions: { allow: string[]; block: string[] };
  };
  /** Daily event stats (bounded DATASET_STORAGE.eventDaysKept days). [D] */
  eventStats: MetaDatasetEventDay[];
  /** Event match quality per event (0..10). [D] */
  emq: Record<string, number>;
  /** Test events tool. [C] starts/stops and records manual test events; [D] appends simulated
   * browser/server test events while active (bounded DATASET_STORAGE.testEventsKept). */
  testEvents: { active: boolean; testEventCode: string | null; startedAt: ISODateTime | null; received: MetaTestEvent[] };
  /** [D] */
  diagnostics: { code: MetaDatasetDiagnosticCode; firstSeenAt: ISODateTime; dismissed: boolean }[];
  /** [D] */
  lastReceivedAt: ISODateTime | null;
  /** Generated Conversions API access token was created (never a real token). [C] */
  capiTokenGenerated: boolean;
}

export interface MetaDatasetEventDay {
  date: ISODate;
  eventName: string;
  browser: number;
  server: number;
  /** Events received from both sources and deduplicated into one. */
  deduplicated: number;
  /** Events attributable to ads (vs organic). */
  fromAds: number;
  value: number;
}

export interface MetaTestEvent {
  id: string;
  at: ISODateTime;
  eventName: string;
  source: "browser" | "server";
  url: string | null;
  parameters: Record<string, string | number>;
  matchKeys: MetaMatchKey[];
  deduplicated: boolean;
}

export interface MetaCustomConversion {
  id: string; // 15-16 digits
  accountId: MetaAccountId;
  datasetId: string;
  name: string;
  description: string;
  actionSource: "website" | "offline" | "app";
  /** Base event: a standard event or "all_url_traffic". */
  baseEvent: MetaStandardEvent | "all_url_traffic";
  rules: { operator: MetaCustomConversionRuleOperator; field: string; value: string }[];
  /** Standard event category the custom conversion optimizes as. */
  category: MetaStandardEvent;
  defaultValue: number | null;
  status: "active" | "inactive" | "archived";
  createdAt: ISODateTime;
  /** [D] */
  lastFiredAt: ISODateTime | null;
  /** [D] share of base events that match the rules (sim, 0..1); [C] seeds deterministically. */
  matchShare: number;
}

// ---------------------------------------------------------------------------------------------
// Catalogs (Commerce Manager)
// ---------------------------------------------------------------------------------------------

export interface MetaCatalog {
  id: string; // 15-16 digits
  businessId: string;
  name: string;
  vertical: MetaCatalogVertical;
  datasetIds: string[];
  accountIds: MetaAccountId[];
  /** Data sources ("Data sources": manual, data feed, partner). [C] */
  feeds: { id: string; name: string; type: "manual" | "scheduled_feed" | "partner"; url: string | null; schedule: "hourly" | "daily" | "weekly" | null; lastUploadAt: ISODateTime | null; itemCount: number; errors: number }[];
  createdAt: ISODateTime;
  /** [D] catalog issues/diagnostics (missing fields, rejected items, low event match). */
  issues: MetaIssue[];
}

export interface MetaProduct {
  id: string; // internal product id (16 digits)
  catalogId: string;
  /** Advertiser content id ("id" feed field; matches pixel content_ids). */
  retailerId: string;
  itemGroupId: string | null;
  title: string;
  description: string;
  availability: "in stock" | "out of stock" | "preorder" | "available for order" | "discontinued";
  condition: "new" | "refurbished" | "used";
  price: number;
  salePrice: number | null;
  currency: "USD";
  link: string;
  imageSrc: string;
  additionalImages: string[];
  brand: string;
  productType: string | null;
  googleProductCategory: string | null;
  customLabels: [string | null, string | null, string | null, string | null, string | null];
  inventory: number | null;
  /** Commerce review. [C] sets pending on create; [D] resolves. */
  reviewStatus: "pending" | "approved" | "rejected";
  rejectionReason: string | null;
  /** [D] simulated popularity used by catalog ads delivery (0..1). */
  popularity: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface MetaProductSetFilter {
  field: string; // spec PRODUCT_SET_FILTER_FIELDS
  operator: "is" | "is_not" | "contains" | "does_not_contain" | "is_any_of" | "is_greater_than" | "is_less_than";
  value: string | number | string[];
}

export interface MetaProductSet {
  id: string;
  catalogId: string;
  name: string;
  /** All filters must match (AND). Empty = all products. */
  filters: MetaProductSetFilter[];
  /** Manually selected product ids (when created by picking items). */
  productIds: string[] | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

// ---------------------------------------------------------------------------------------------
// Instant forms and leads
// ---------------------------------------------------------------------------------------------

export interface MetaLeadFormQuestion {
  id: string;
  kind: "prefill" | "custom";
  prefillType: MetaLeadPrefillQuestion | null;
  customType: MetaLeadCustomQuestionType | null;
  label: string;
  choices: string[];
  required: boolean;
  /** Conditional question: depends on another question's answer. */
  dependsOn: { questionId: string; answer: string } | null;
}

export interface MetaLeadForm {
  id: string; // 15-16 digits
  pageId: string;
  accountId: MetaAccountId | null;
  name: string;
  /** Draft forms are editable; published forms are immutable (duplicate to change). */
  status: "draft" | "published" | "archived";
  formType: MetaLeadFormType;
  language: string;
  intro: { headline: string; description: string; imageMode: "ad_image" | "custom" | "none"; imageHash: string | null; layout: "paragraph" | "list" };
  questions: MetaLeadFormQuestion[];
  questionsDescription: string;
  privacyPolicy: { url: string; linkText: string; customDisclaimer: string | null };
  completion: { headline: string; description: string; ctaType: "VIEW_WEBSITE" | "CALL_BUSINESS" | "DOWNLOAD" | "NONE"; ctaText: string; url: string | null; phone: string | null };
  /** Messenger lead ads: greeting & questions (for Instant forms and Messenger). */
  sharing: "restricted" | "open";
  createdAt: ISODateTime;
  publishedAt: ISODateTime | null;
  /** [D] counters. */
  stats: { opens: number; submissions: number; lastLeadAt: ISODateTime | null };
  /** CRM integration simulated (Conversion leads optimization needs CRM events). */
  crmConnected: boolean;
  /**
   * [C] When this form's leads were last downloaded from the Forms library; "Download new leads" counts from
   * here. Real Meta keeps it on its servers per user; the sim workspace has one user, so it lives on the form
   * and travels with the workspace (export / import, CLI, other browsers). Optional: older saves lack it.
   */
  lastDownloadAt?: ISODateTime | null;
}

export interface MetaLead {
  id: string; // 15-16 digits
  formId: string;
  pageId: string;
  campaignId: MetaId | null;
  adSetId: MetaId | null;
  adId: MetaId | null;
  createdAt: ISODateTime;
  platform: "fb" | "ig" | "msgr";
  isOrganic: boolean;
  /** Simulated answers keyed by question id (fake, generated names/emails like "jordan.r@example.com"). [D] */
  answers: Record<string, string>;
  /** Leads Center stage. [C] */
  stage: MetaLeadStage;
  /** Simulated true quality (hidden; drives conversion leads). [D] */
  quality: number;
  notes: string[];
}

// ---------------------------------------------------------------------------------------------
// Experiments, rules, recommendations
// ---------------------------------------------------------------------------------------------

export interface MetaExperimentCell {
  id: string;
  name: string;
  campaignIds: MetaId[];
  adSetIds: MetaId[];
  /** Audience split share (0..1). A/B cells split evenly; lift: test vs holdout. */
  share: number;
  isHoldout: boolean;
}

export interface MetaExperiment {
  id: string; // 15-16 digits
  accountId: MetaAccountId;
  name: string;
  type: MetaExperimentType;
  variable: MetaAbTestVariable | null;
  status: "draft" | "scheduled" | "running" | "completed" | "cancelled";
  cells: MetaExperimentCell[];
  keyMetric: string;
  secondaryMetrics: string[];
  startTime: ISODateTime;
  endTime: ISODateTime;
  /** "End test early if a winner is found". */
  endEarlyOnWinner: boolean;
  createdAt: ISODateTime;
  /** [D] */
  results: {
    updatedAt: ISODateTime;
    perCell: Record<string, { spend: number; results: number; keyMetricValue: number | null }>;
    /** Chance each cell would win if repeated (0..1). */
    winProbability: Record<string, number>;
    winnerCellId: string | null;
    /** Lift studies: incremental conversions and lift %. */
    lift: { incrementalConversions: number; liftPercent: number; confidence: number } | null;
  } | null;
}

export interface MetaRuleCondition {
  metric: MetaRuleMetric;
  operator: MetaRuleOperator;
  value: number;
  /** For IN_RANGE / NOT_IN_RANGE. */
  value2: number | null;
}

export interface MetaAutomatedRule {
  id: string; // 15-16 digits
  accountId: MetaAccountId;
  name: string;
  status: "ACTIVE" | "INACTIVE" | "DELETED";
  applyTo: { level: MetaLevel; mode: "all_active" | "selected"; entityIds: MetaId[] };
  action: { type: MetaRuleAction; amount: number | null; unit: "PERCENT" | "AMOUNT" | null; maxBudget: number | null; minBudget: number | null; frequencyHours: number | null };
  conditions: MetaRuleCondition[];
  timeRange: MetaRuleTimeRange;
  attributionWindow: "7d_click_1d_view" | "1d_click" | "7d_click";
  schedule: { type: "CONTINUOUSLY" | "DAILY" | "CUSTOM"; custom: MetaDaypart[] };
  notify: { onAction: boolean; dailyDigest: boolean };
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** [C] "Run rule now" request; [D] evaluates at the next tick and clears it. */
  runRequestedAt: ISODateTime | null;
  /** [D] */
  lastEvaluatedAt: ISODateTime | null;
  /** [D] bounded RULE_LIMITS.historyKept */
  history: { at: ISODateTime; matched: MetaId[]; actionsTaken: { entityId: MetaId; result: string }[] }[];
}

export interface MetaRecommendation {
  id: string;
  accountId: MetaAccountId;
  type: MetaRecommendationType;
  level: MetaLevel | "account";
  entityId: MetaId | null;
  title: string;
  body: string;
  /** Points added to opportunity score when applied. */
  points: number;
  /** Estimated improvement e.g. "Get 12% lower cost per result" (simulated). */
  estimatedImpact: string | null;
  /** One-click apply = a command the commands team runs on meta.recommendation.apply. */
  apply: { command: string; payload: Record<string, unknown> } | null;
  /** [D] creates active; [C] sets applied/dismissed; [D] expires. */
  status: "active" | "applied" | "dismissed" | "expired";
  createdAt: ISODateTime;
  expiresAt: ISODateTime;
  dismissReason: string | null;
}

// ---------------------------------------------------------------------------------------------
// Reporting prefs and Ad Library
// ---------------------------------------------------------------------------------------------

export interface MetaColumnPreset {
  id: string;
  accountId: MetaAccountId;
  name: string;
  columns: string[];
  createdAt: ISODateTime;
}

export interface MetaSavedReport {
  id: string;
  accountId: MetaAccountId;
  name: string;
  level: MetaLevel | "account";
  datePreset: string;
  dateRange: { from: ISODate; to: ISODate } | null;
  breakdowns: string[];
  columns: string[];
  filters: { field: string; operator: string; value: string | number | string[] }[];
  /** Pivot table vs chart. */
  view: "pivot" | "trend" | "bar";
  schedule: { frequency: "daily" | "weekly" | "monthly"; lastSentAt: ISODateTime | null } | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface MetaAdLibraryEntry {
  /** "Library ID". */
  id: string;
  advertiserName: string;
  pageId: string | null;
  /** Workspace ads link back to the sim ad; competitor ads are synthetic. */
  adId: MetaId | null;
  brandId: string | null;
  status: "active" | "inactive";
  startedRunning: ISODate;
  endedRunning: ISODate | null;
  platforms: MetaPublisherPlatform[];
  primaryText: string;
  headline: string;
  mediaSrc: string | null;
  callToAction: MetaCtaType | null;
  linkUrl: string | null;
  category: MetaSpecialAdCategory | null;
  /** Transparency data (EU/UK or political). */
  transparency: { spendRange: string; impressionsRange: string; paidForBy: string | null } | null;
  /** "This ad has multiple versions". */
  versions: number;
}
