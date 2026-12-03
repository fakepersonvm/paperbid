// OWNER: meta-spec. Campaign objectives (ODAX), conversion locations, performance goals
// (optimization goals), billing events and which bid strategies each goal allows.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "Choose an ad objective in Meta Ads Manager"
//   https://www.facebook.com/business/help/1438417719786914 (confirmed: six objectives Awareness,
//   Traffic, Engagement, Leads, App promotion, Sales, with the legacy-objective mapping)
// - Meta Business Help Center, "About performance goals" / "About conversion locations"
//   https://www.facebook.com/business/help/416997652473726 (confirmed 2026-11-30: "Performance goals available by
//   ad objective and conversion location in Meta Ads Manager", the full objective x location x goal table)
// - Marketing API, Ad Set reference (optimization_goal, billing_event, destination_type)
//   https://developers.facebook.com/docs/marketing-api/reference/ad-campaign
// - Marketing API, "Advantage+ Campaign Experience for Sales, App, and Leads"
//   https://developers.facebook.com/documentation/ads-commerce/marketing-api/advantage-campaigns.md
// Labels are the Ads Manager UI strings; ids are Marketing API enum values.

import type { MetaBidStrategy } from "./bidding.ts";

export const META_OBJECTIVES = [
  "OUTCOME_AWARENESS",
  "OUTCOME_TRAFFIC",
  "OUTCOME_ENGAGEMENT",
  "OUTCOME_LEADS",
  "OUTCOME_APP_PROMOTION",
  "OUTCOME_SALES",
] as const;
export type MetaObjective = (typeof META_OBJECTIVES)[number];

export interface MetaObjectiveInfo {
  id: MetaObjective;
  label: string;
  /** Description shown in the "Choose a campaign objective" dialog. */
  description: string;
  /** "Good for:" bullets in the dialog. */
  goodFor: string[];
  /** Advantage+ campaign setup is offered for this objective (toggle in the creation flow). */
  advantagePlusEligible: boolean;
  /** advantage_state value when all three automation levers are on. */
  advantageState: "ADVANTAGE_PLUS_SALES" | "ADVANTAGE_PLUS_APP" | "ADVANTAGE_PLUS_LEADS" | null;
  /** Conversion locations offered on the ad set, in UI order. Empty = no "Conversion" section. */
  conversionLocations: MetaConversionLocation[];
  defaultConversionLocation: MetaConversionLocation | null;
  /** Lucide icon name hint for the UI (never a Meta asset). */
  icon: string;
}

/** Ad set "Conversion location" (API destination_type, simplified). */
export const META_CONVERSION_LOCATIONS = [
  "WEBSITE",
  "APP",
  "WEBSITE_AND_APP",
  "MESSAGING_APPS", // Message destinations: Messenger, Instagram, WhatsApp
  "INSTANT_FORMS",
  "INSTANT_FORMS_AND_MESSENGER",
  "WEBSITE_AND_INSTANT_FORMS",
  "CALLS",
  "WEBSITE_AND_IN_STORE",
  "ON_YOUR_AD",
  "FACEBOOK_PAGE",
  "INSTAGRAM_OR_FACEBOOK", // Traffic: Instagram profile / Facebook Page
  "NONE", // Awareness (no conversion location section)
] as const;
export type MetaConversionLocation = (typeof META_CONVERSION_LOCATIONS)[number];

export const CONVERSION_LOCATION_LABELS: Record<MetaConversionLocation, string> = {
  WEBSITE: "Website",
  APP: "App",
  WEBSITE_AND_APP: "Website and app",
  MESSAGING_APPS: "Message destinations",
  INSTANT_FORMS: "Instant forms",
  INSTANT_FORMS_AND_MESSENGER: "Instant forms and Messenger",
  WEBSITE_AND_INSTANT_FORMS: "Website and instant forms",
  CALLS: "Calls",
  WEBSITE_AND_IN_STORE: "Website and in-store",
  ON_YOUR_AD: "On your ad",
  FACEBOOK_PAGE: "Facebook Page",
  INSTAGRAM_OR_FACEBOOK: "Instagram or Facebook",
  NONE: "None",
};

/** Ad set performance goal (API optimization_goal). */
export const META_PERFORMANCE_GOALS = [
  "REACH",
  "IMPRESSIONS",
  "AD_RECALL_LIFT",
  "THRUPLAY",
  "TWO_SECOND_CONTINUOUS_VIDEO_VIEWS",
  "LANDING_PAGE_VIEWS",
  "LINK_CLICKS",
  "VISIT_INSTAGRAM_PROFILE",
  "CONVERSATIONS",
  "POST_ENGAGEMENT",
  "PAGE_LIKES",
  "EVENT_RESPONSES",
  "REMINDERS_SET",
  "QUALITY_CALL",
  "OFFSITE_CONVERSIONS",
  "VALUE",
  "LEAD_GENERATION",
  "QUALITY_LEAD",
  "APP_INSTALLS",
  "APP_EVENTS", // sim alias for OFFSITE_CONVERSIONS with an app event promoted object
] as const;
export type MetaPerformanceGoal = (typeof META_PERFORMANCE_GOALS)[number];

export interface MetaPerformanceGoalInfo {
  id: MetaPerformanceGoal;
  /** Ads Manager label. */
  label: string;
  /** Results column label ("Results" shows this event for the ad set). */
  resultLabel: string;
  /** Metric key in StatRow.metrics that counts a "result" for this goal. See spec/metrics.ts. */
  resultMetric: string;
  /** Needs a dataset + conversion event (pixel/CAPI or app events). */
  requiresConversionEvent: boolean;
  /** Learning phase applies (optimizing for an event that is counted). */
  learningPhase: boolean;
  /** "High" frequency goals are cheap and plentiful (impressions/clicks); "low" are conversions. */
  frequency: "impressions" | "high" | "low";
  billingEvents: MetaBillingEvent[];
  bidStrategies: MetaBidStrategy[];
  /** Frequency cap control is shown (Reach goal). */
  frequencyCap?: boolean;
}

export const META_BILLING_EVENTS = ["IMPRESSIONS", "LINK_CLICKS", "THRUPLAY", "POST_ENGAGEMENT", "PAGE_LIKES", "APP_INSTALLS"] as const;
export type MetaBillingEvent = (typeof META_BILLING_EVENTS)[number];
export const BILLING_EVENT_LABELS: Record<MetaBillingEvent, string> = {
  IMPRESSIONS: "Impression",
  LINK_CLICKS: "Link click (CPC)",
  THRUPLAY: "ThruPlay",
  POST_ENGAGEMENT: "Post engagement",
  PAGE_LIKES: "Page like",
  APP_INSTALLS: "App install",
};

const VOL: MetaBidStrategy[] = ["LOWEST_COST_WITHOUT_CAP", "COST_CAP", "LOWEST_COST_WITH_BID_CAP"];
const VOL_NO_COST: MetaBidStrategy[] = ["LOWEST_COST_WITHOUT_CAP", "LOWEST_COST_WITH_BID_CAP"];

export const PERFORMANCE_GOALS: Record<MetaPerformanceGoal, MetaPerformanceGoalInfo> = {
  REACH: { id: "REACH", label: "Maximize reach of ads", resultLabel: "Reach", resultMetric: "reach", requiresConversionEvent: false, learningPhase: false, frequency: "impressions", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL_NO_COST, frequencyCap: true },
  IMPRESSIONS: { id: "IMPRESSIONS", label: "Maximize number of impressions", resultLabel: "Impressions", resultMetric: "impressions", requiresConversionEvent: false, learningPhase: false, frequency: "impressions", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL_NO_COST },
  AD_RECALL_LIFT: { id: "AD_RECALL_LIFT", label: "Maximize ad recall lift", resultLabel: "Estimated ad recall lift (people)", resultMetric: "estimated_ad_recallers", requiresConversionEvent: false, learningPhase: false, frequency: "impressions", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL_NO_COST },
  THRUPLAY: { id: "THRUPLAY", label: "Maximize ThruPlay views", resultLabel: "ThruPlays", resultMetric: "thruplays", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS", "THRUPLAY"], bidStrategies: VOL },
  TWO_SECOND_CONTINUOUS_VIDEO_VIEWS: { id: "TWO_SECOND_CONTINUOUS_VIDEO_VIEWS", label: "Maximize 2-second continuous video plays", resultLabel: "2-second continuous video plays", resultMetric: "video_2s_continuous_views", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  LANDING_PAGE_VIEWS: { id: "LANDING_PAGE_VIEWS", label: "Maximize number of landing page views", resultLabel: "Landing page views", resultMetric: "landing_page_views", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  LINK_CLICKS: { id: "LINK_CLICKS", label: "Maximize number of link clicks", resultLabel: "Link clicks", resultMetric: "link_clicks", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS", "LINK_CLICKS"], bidStrategies: VOL },
  VISIT_INSTAGRAM_PROFILE: { id: "VISIT_INSTAGRAM_PROFILE", label: "Maximize number of Instagram profile visits", resultLabel: "Instagram profile visits", resultMetric: "instagram_profile_visits", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  CONVERSATIONS: { id: "CONVERSATIONS", label: "Maximize number of conversations", resultLabel: "Messaging conversations started", resultMetric: "messaging_conversations_started", requiresConversionEvent: false, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  POST_ENGAGEMENT: { id: "POST_ENGAGEMENT", label: "Maximize engagement with a post", resultLabel: "Post engagements", resultMetric: "post_engagement", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS", "POST_ENGAGEMENT"], bidStrategies: VOL },
  PAGE_LIKES: { id: "PAGE_LIKES", label: "Maximize number of Page likes", resultLabel: "Page likes", resultMetric: "page_likes", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS", "PAGE_LIKES"], bidStrategies: VOL },
  EVENT_RESPONSES: { id: "EVENT_RESPONSES", label: "Maximize event responses", resultLabel: "Event responses", resultMetric: "event_responses", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  REMINDERS_SET: { id: "REMINDERS_SET", label: "Maximize reminders set", resultLabel: "Reminders set", resultMetric: "reminders_set", requiresConversionEvent: false, learningPhase: true, frequency: "high", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  QUALITY_CALL: { id: "QUALITY_CALL", label: "Maximize number of calls", resultLabel: "Calls placed", resultMetric: "calls_placed", requiresConversionEvent: false, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  OFFSITE_CONVERSIONS: { id: "OFFSITE_CONVERSIONS", label: "Maximize number of conversions", resultLabel: "(conversion event)", resultMetric: "conversions", requiresConversionEvent: true, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  VALUE: { id: "VALUE", label: "Maximize value of conversions", resultLabel: "(conversion event)", resultMetric: "conversions", requiresConversionEvent: true, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS"], bidStrategies: ["LOWEST_COST_WITHOUT_CAP", "LOWEST_COST_WITH_MIN_ROAS"] },
  LEAD_GENERATION: { id: "LEAD_GENERATION", label: "Maximize number of leads", resultLabel: "Leads", resultMetric: "leads", requiresConversionEvent: false, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
  QUALITY_LEAD: { id: "QUALITY_LEAD", label: "Maximize number of conversion leads", resultLabel: "Conversion leads", resultMetric: "conversion_leads", requiresConversionEvent: true, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS"], bidStrategies: ["LOWEST_COST_WITHOUT_CAP", "COST_CAP"] },
  APP_INSTALLS: { id: "APP_INSTALLS", label: "Maximize number of app installs", resultLabel: "App installs", resultMetric: "app_installs", requiresConversionEvent: false, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS", "APP_INSTALLS"], bidStrategies: VOL },
  APP_EVENTS: { id: "APP_EVENTS", label: "Maximize number of app events", resultLabel: "(app event)", resultMetric: "conversions", requiresConversionEvent: true, learningPhase: true, frequency: "low", billingEvents: ["IMPRESSIONS"], bidStrategies: VOL },
};

/** Allowed performance goals per objective and conversion location, in UI order.
 * The first entry is the default the Ads Manager creation flow preselects. */
export const GOALS_BY_OBJECTIVE: Record<MetaObjective, Partial<Record<MetaConversionLocation, MetaPerformanceGoal[]>>> = {
  OUTCOME_AWARENESS: {
    NONE: ["REACH", "IMPRESSIONS", "AD_RECALL_LIFT", "THRUPLAY", "TWO_SECOND_CONTINUOUS_VIDEO_VIEWS"],
  },
  OUTCOME_TRAFFIC: {
    WEBSITE: ["LANDING_PAGE_VIEWS", "LINK_CLICKS", "REACH", "IMPRESSIONS"],
    APP: ["LINK_CLICKS", "REACH", "IMPRESSIONS"],
    MESSAGING_APPS: ["LINK_CLICKS", "REACH", "IMPRESSIONS"],
    INSTAGRAM_OR_FACEBOOK: ["VISIT_INSTAGRAM_PROFILE", "LINK_CLICKS", "REACH", "IMPRESSIONS"],
    CALLS: ["QUALITY_CALL", "LINK_CLICKS"],
  },
  OUTCOME_ENGAGEMENT: {
    MESSAGING_APPS: ["CONVERSATIONS", "LINK_CLICKS"],
    ON_YOUR_AD: ["THRUPLAY", "POST_ENGAGEMENT", "TWO_SECOND_CONTINUOUS_VIDEO_VIEWS", "REMINDERS_SET", "EVENT_RESPONSES", "IMPRESSIONS", "REACH"],
    CALLS: ["QUALITY_CALL"],
    WEBSITE: ["OFFSITE_CONVERSIONS", "LANDING_PAGE_VIEWS", "LINK_CLICKS", "IMPRESSIONS", "REACH"],
    APP: ["APP_EVENTS", "LINK_CLICKS", "REACH"],
    FACEBOOK_PAGE: ["PAGE_LIKES"],
  },
  OUTCOME_LEADS: {
    WEBSITE: ["OFFSITE_CONVERSIONS", "LANDING_PAGE_VIEWS", "LINK_CLICKS", "REACH", "IMPRESSIONS"],
    INSTANT_FORMS: ["LEAD_GENERATION", "QUALITY_LEAD"],
    MESSAGING_APPS: ["LEAD_GENERATION", "CONVERSATIONS"],
    INSTANT_FORMS_AND_MESSENGER: ["LEAD_GENERATION"],
    WEBSITE_AND_INSTANT_FORMS: ["OFFSITE_CONVERSIONS"],
    CALLS: ["QUALITY_CALL"],
    APP: ["APP_EVENTS", "LINK_CLICKS"],
  },
  OUTCOME_APP_PROMOTION: {
    APP: ["APP_INSTALLS", "APP_EVENTS", "VALUE", "LINK_CLICKS"],
  },
  OUTCOME_SALES: {
    WEBSITE: ["OFFSITE_CONVERSIONS", "VALUE", "LANDING_PAGE_VIEWS", "LINK_CLICKS", "REACH", "IMPRESSIONS"],
    APP: ["APP_EVENTS", "VALUE", "LINK_CLICKS"],
    WEBSITE_AND_APP: ["OFFSITE_CONVERSIONS"],
    MESSAGING_APPS: ["CONVERSATIONS", "OFFSITE_CONVERSIONS"],
    CALLS: ["QUALITY_CALL"],
    WEBSITE_AND_IN_STORE: ["OFFSITE_CONVERSIONS"],
  },
};

export const OBJECTIVES: Record<MetaObjective, MetaObjectiveInfo> = {
  OUTCOME_AWARENESS: {
    id: "OUTCOME_AWARENESS",
    label: "Awareness",
    description: "Get your brand in front of as many relevant people as possible and help them remember it.",
    goodFor: ["Reach", "Brand awareness", "Video views", "Store location awareness"],
    advantagePlusEligible: false,
    advantageState: null,
    conversionLocations: [],
    defaultConversionLocation: "NONE",
    icon: "megaphone",
  },
  OUTCOME_TRAFFIC: {
    id: "OUTCOME_TRAFFIC",
    label: "Traffic",
    description: "Drive visits to a place you choose, such as a website, app, Instagram profile or Facebook event.",
    goodFor: ["Link clicks", "Landing page views", "Instagram profile visits", "Messenger, Instagram and WhatsApp", "Calls"],
    advantagePlusEligible: false,
    advantageState: null,
    conversionLocations: ["WEBSITE", "APP", "MESSAGING_APPS", "INSTAGRAM_OR_FACEBOOK", "CALLS"],
    defaultConversionLocation: "WEBSITE",
    icon: "mouse-pointer-click",
  },
  OUTCOME_ENGAGEMENT: {
    id: "OUTCOME_ENGAGEMENT",
    label: "Engagement",
    description: "Encourage people to interact: message you, watch a video, react to a post, follow your Page or respond to an event.",
    goodFor: ["Messenger, Instagram and WhatsApp", "Video views", "Post engagement", "Conversions", "Calls"],
    advantagePlusEligible: false,
    advantageState: null,
    conversionLocations: ["MESSAGING_APPS", "ON_YOUR_AD", "CALLS", "WEBSITE", "APP", "FACEBOOK_PAGE"],
    defaultConversionLocation: "ON_YOUR_AD",
    icon: "message-circle",
  },
  OUTCOME_LEADS: {
    id: "OUTCOME_LEADS",
    label: "Leads",
    description: "Gather contact details from people interested in what you offer.",
    goodFor: ["Instant forms", "Messenger, Instagram and WhatsApp", "Conversions", "Calls"],
    advantagePlusEligible: true,
    advantageState: "ADVANTAGE_PLUS_LEADS",
    conversionLocations: ["WEBSITE", "INSTANT_FORMS", "MESSAGING_APPS", "INSTANT_FORMS_AND_MESSENGER", "WEBSITE_AND_INSTANT_FORMS", "CALLS", "APP"],
    defaultConversionLocation: "WEBSITE",
    icon: "filter",
  },
  OUTCOME_APP_PROMOTION: {
    id: "OUTCOME_APP_PROMOTION",
    label: "App promotion",
    description: "Get more people to download your app and keep coming back to it.",
    goodFor: ["App installs", "App events"],
    advantagePlusEligible: true,
    advantageState: "ADVANTAGE_PLUS_APP",
    conversionLocations: ["APP"],
    defaultConversionLocation: "APP",
    icon: "smartphone",
  },
  OUTCOME_SALES: {
    id: "OUTCOME_SALES",
    label: "Sales",
    description: "Reach people most likely to buy what you sell.",
    goodFor: ["Conversions", "Catalog sales", "Messenger, Instagram and WhatsApp", "Calls"],
    advantagePlusEligible: true,
    advantageState: "ADVANTAGE_PLUS_SALES",
    conversionLocations: ["WEBSITE", "APP", "WEBSITE_AND_APP", "MESSAGING_APPS", "CALLS", "WEBSITE_AND_IN_STORE"],
    defaultConversionLocation: "WEBSITE",
    icon: "shopping-bag",
  },
};

/** Goals allowed for an objective + conversion location (empty when the combination is invalid). */
export function goalsFor(objective: MetaObjective, location: MetaConversionLocation | null): MetaPerformanceGoal[] {
  const table = GOALS_BY_OBJECTIVE[objective];
  return table[location ?? "NONE"] ?? [];
}

/** Default performance goal Ads Manager preselects. */
export function defaultGoalFor(objective: MetaObjective, location: MetaConversionLocation | null): MetaPerformanceGoal | null {
  return goalsFor(objective, location)[0] ?? null;
}

/** Conversion locations that need a Facebook Page selected on the ad set. */
export const LOCATIONS_REQUIRING_PAGE: MetaConversionLocation[] = [
  "MESSAGING_APPS",
  "INSTANT_FORMS",
  "INSTANT_FORMS_AND_MESSENGER",
  "WEBSITE_AND_INSTANT_FORMS",
  "CALLS",
  "FACEBOOK_PAGE",
  "INSTAGRAM_OR_FACEBOOK",
  "ON_YOUR_AD",
];

/** Conversion locations that need an app (simulated app store listing) on the ad set. */
export const LOCATIONS_REQUIRING_APP: MetaConversionLocation[] = ["APP", "WEBSITE_AND_APP"];

/** Conversion locations that need a dataset (pixel/CAPI) when the goal requires a conversion event. */
export const LOCATIONS_USING_DATASET: MetaConversionLocation[] = ["WEBSITE", "WEBSITE_AND_APP", "WEBSITE_AND_IN_STORE", "WEBSITE_AND_INSTANT_FORMS", "MESSAGING_APPS"];
