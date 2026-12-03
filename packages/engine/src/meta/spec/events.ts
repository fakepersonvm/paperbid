// OWNER: meta-spec. Events Manager: datasets, Meta Pixel, Conversions API, standard events,
// event match quality, custom conversions, test events.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "About datasets in Events Manager" (pixels and other event sources
//   unified as "datasets") https://www.facebook.com/business/help/750785952855662 (confirmed 2026-11-30: website,
//   app, offline and messaging events in one dataset; dataset id = existing pixel id when a pixel is linked; the
//   Datasets left-menu item is confirmed by https://www.facebook.com/business/help/232481544843294)
// - Meta Pixel standard events reference https://developers.facebook.com/docs/meta-pixel/reference
// - Conversions API https://developers.facebook.com/docs/marketing-api/conversions-api
//   Event deduplication by event_name + event_id between browser and server events.
//   https://developers.facebook.com/docs/marketing-api/conversions-api/deduplicate-pixel-and-server-events
// - Event match quality (a 0-10 score)
//   https://www.facebook.com/business/help/765081237991954 (confirmed 2026-12-01: a score from 0 to 10, web events
//   sent through the Conversions API, based on the last 48 hours; email and click ID are high priority). Meta's
//   developer docs recommend aiming for 6.0 or higher. Meta publishes no named bands, so the sim shows only the
//   score and whether it meets the 6.0 recommendation (re-searched 2026-12-01 through the Help Center search of the
//   Meta Ads connector: neither 765081237991954 nor 1541268312717919 names any band). CAPI event coverage target of 75%:
//   https://www.facebook.com/business/help/586304118741779
// - Custom conversions (up to 100 per ad account) https://www.facebook.com/business/help/723326514751348
//   and https://www.facebook.com/business/help/440204589874372 (confirmed: maximum 100 per ad account;
//   archived after 2 years without events). Replaces 780705975381000, which did not surface.
// - Aggregated Event Measurement: the manual 8-event prioritization ("web event configuration") and
//   mandatory domain verification were removed in 2023 (AEM now runs in the back end); domain
//   verification is still recommended. https://www.jonloomer.com/qvt/the-changes-to-aem-and-conversion-campaigns/
// - Test events tool (test_event_code). Confirmed 2026-11-30: "Test events tool"
//   https://www.facebook.com/business/help/2040882565969969 (website activity is recorded only while the Test
//   events page is open; test information stays for 24 hours or until cleared; events can take 30 minutes or more
//   to show in analytics) and the messaging variant https://www.facebook.com/business/help/1351422449088515.

export const META_STANDARD_EVENTS = [
  "PageView",
  "ViewContent",
  "Search",
  "AddToCart",
  "AddToWishlist",
  "InitiateCheckout",
  "AddPaymentInfo",
  "Purchase",
  "Lead",
  "CompleteRegistration",
  "Contact",
  "CustomizeProduct",
  "Donate",
  "FindLocation",
  "Schedule",
  "StartTrial",
  "SubmitApplication",
  "Subscribe",
] as const;
export type MetaStandardEvent = (typeof META_STANDARD_EVENTS)[number];

export interface MetaStandardEventInfo {
  label: string;
  /** Insights metric key prefix (see spec/metrics.ts). */
  metric: string;
  /** Carries value/currency parameters. */
  hasValue: boolean;
  /** Funnel stage (0 = top). Used by delivery to derive rates. */
  funnelStage: number;
}

export const STANDARD_EVENTS: Record<MetaStandardEvent, MetaStandardEventInfo> = {
  PageView: { label: "Page view", metric: "page_views", hasValue: false, funnelStage: 0 },
  ViewContent: { label: "Content view", metric: "content_views", hasValue: true, funnelStage: 1 },
  Search: { label: "Search", metric: "searches", hasValue: false, funnelStage: 1 },
  AddToWishlist: { label: "Add to wishlist", metric: "adds_to_wishlist", hasValue: true, funnelStage: 2 },
  AddToCart: { label: "Add to cart", metric: "adds_to_cart", hasValue: true, funnelStage: 2 },
  InitiateCheckout: { label: "Initiate checkout", metric: "checkouts_initiated", hasValue: true, funnelStage: 3 },
  AddPaymentInfo: { label: "Add payment info", metric: "adds_of_payment_info", hasValue: true, funnelStage: 4 },
  Purchase: { label: "Purchase", metric: "purchases", hasValue: true, funnelStage: 5 },
  Lead: { label: "Lead", metric: "leads", hasValue: true, funnelStage: 3 },
  CompleteRegistration: { label: "Complete registration", metric: "registrations_completed", hasValue: true, funnelStage: 3 },
  Contact: { label: "Contact", metric: "contacts", hasValue: false, funnelStage: 3 },
  CustomizeProduct: { label: "Customize product", metric: "products_customized", hasValue: false, funnelStage: 2 },
  Donate: { label: "Donate", metric: "donations", hasValue: true, funnelStage: 5 },
  FindLocation: { label: "Find location", metric: "location_searches", hasValue: false, funnelStage: 2 },
  Schedule: { label: "Schedule", metric: "appointments_scheduled", hasValue: false, funnelStage: 4 },
  StartTrial: { label: "Start trial", metric: "trials_started", hasValue: true, funnelStage: 4 },
  SubmitApplication: { label: "Submit application", metric: "applications_submitted", hasValue: false, funnelStage: 4 },
  Subscribe: { label: "Subscribe", metric: "subscriptions", hasValue: true, funnelStage: 5 },
};

/** App events (Meta SDK) used for App promotion and app conversion locations. */
export const META_APP_EVENTS = ["fb_mobile_install", "fb_mobile_activate_app", "fb_mobile_complete_registration", "fb_mobile_add_to_cart", "fb_mobile_purchase", "fb_mobile_level_achieved", "fb_mobile_tutorial_completion", "fb_mobile_start_trial", "fb_mobile_subscribe"] as const;
export type MetaAppEvent = (typeof META_APP_EVENTS)[number];

/** Dataset event sources (Events Manager "Connection method"). */
export const DATASET_CONNECTION_METHODS = ["pixel", "conversions_api", "conversions_api_gateway", "partner_integration", "offline_upload", "app_sdk"] as const;
export type MetaDatasetConnectionMethod = (typeof DATASET_CONNECTION_METHODS)[number];

export const CONNECTION_METHOD_LABELS: Record<MetaDatasetConnectionMethod, string> = {
  pixel: "Meta Pixel",
  conversions_api: "Conversions API",
  conversions_api_gateway: "Conversions API Gateway",
  partner_integration: "Partner integration",
  offline_upload: "Manual upload (offline events)",
  app_sdk: "App events (SDK)",
};

/** Simulated partner integrations offered in "Connect data" (generic names: no real brand marks). */
export const PARTNER_INTEGRATIONS = ["Online store platform", "Website builder", "Tag manager", "CRM", "Payments platform"] as const;

/** Event match quality: what Meta publishes. A 0-10 score (765081237991954) and a recommendation to aim for 6.0 or
 * higher (Meta for Developers, Conversions API best practices). Meta names no bands, so the sim shows none. */
export const EMQ_SCORE = { min: 0, max: 10, recommendedMin: 6 } as const;

/** True when an event match quality score meets Meta's 6.0+ recommendation. */
export const emqMeetsRecommendation = (score: number): boolean => score >= EMQ_SCORE.recommendedMin;

/** Customer information parameters used for matching, with sim EMQ contribution weights. */
export const MATCH_KEYS = [
  { id: "em", label: "Email", weight: 2.6 },
  { id: "ph", label: "Phone number", weight: 1.6 },
  { id: "fn", label: "First name", weight: 0.3 },
  { id: "ln", label: "Last name", weight: 0.3 },
  { id: "ct", label: "City", weight: 0.2 },
  { id: "st", label: "State", weight: 0.2 },
  { id: "zp", label: "Zip code", weight: 0.4 },
  { id: "country", label: "Country", weight: 0.2 },
  { id: "external_id", label: "External ID", weight: 0.9 },
  { id: "client_ip_address", label: "IP address", weight: 0.8 },
  { id: "client_user_agent", label: "User agent", weight: 0.6 },
  { id: "fbc", label: "Click ID (fbc)", weight: 1.3 },
  { id: "fbp", label: "Browser ID (fbp)", weight: 0.9 },
] as const;
export type MetaMatchKey = (typeof MATCH_KEYS)[number]["id"];

export const CUSTOM_CONVERSION_LIMITS = { perAdAccount: 100 } as const;
export const CUSTOM_CONVERSION_RULE_OPERATORS = ["url_contains", "url_equals", "url_not_contains", "event_param_equals", "event_param_contains", "event_param_greater_than"] as const;
export type MetaCustomConversionRuleOperator = (typeof CUSTOM_CONVERSION_RULE_OPERATORS)[number];

/** Dataset diagnostics Events Manager shows (codes are sim ids). */
export const DATASET_DIAGNOSTICS = {
  no_recent_activity: { severity: "warning", title: "No recent activity", body: "Your dataset hasn't received any events in the last 24 hours." },
  missing_dedup_keys: { severity: "warning", title: "Events missing deduplication parameters", body: "Some browser and server events are missing event_id, so we can't deduplicate them." },
  low_emq: { severity: "warning", title: "Improve event match quality", body: "Send more customer information parameters to improve matching." },
  missing_value: { severity: "warning", title: "Purchase events missing value", body: "Some Purchase events don't include a value or currency parameter." },
  domain_not_verified: { severity: "info", title: "Verify your domain", body: "Verify your domain to manage event settings and confirm ownership." },
  server_event_delay: { severity: "warning", title: "Server events sent late", body: "Some server events are being sent more than 1 hour after they happened." },
} as const;
export type MetaDatasetDiagnosticCode = keyof typeof DATASET_DIAGNOSTICS;

/** Bounded storage: daily event stats kept per dataset (days) and test events kept. */
/** testEventsHours: test information stays in the Test events tab for 24 hours or until cleared (2040882565969969);
 * testEventsKept caps the list to keep state small (sim). */
export const DATASET_STORAGE = { eventDaysKept: 90, testEventsKept: 50, testEventsHours: 24 } as const;
