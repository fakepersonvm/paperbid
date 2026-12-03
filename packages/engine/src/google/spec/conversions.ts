// OWNER: google-spec. Conversion actions, goals, windows, attribution, enhanced conversions, consent mode, conversion lag.
// Sources: SOURCES.conversionGoals, SOURCES.conversionWindows, SOURCES.attribution, SOURCES.enhancedConversions,
// SOURCES.consentMode. Verified 2026-11.

import type { GoogleConversionCategory, GoogleConversionOrigin, GoogleConversionSource } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

/** Goal category labels (Goals > Summary cards). Plural label = goal name; singular = action category. */
export const CONVERSION_CATEGORIES: Record<GoogleConversionCategory, { goal: string; action: string; group: "SALES" | "LEADS" | "MORE" }> = {
  PURCHASE: { goal: "Purchases", action: "Purchase", group: "SALES" },
  ADD_TO_CART: { goal: "Add to carts", action: "Add to cart", group: "SALES" },
  BEGIN_CHECKOUT: { goal: "Begin checkouts", action: "Begin checkout", group: "SALES" },
  SUBSCRIBE_PAID: { goal: "Subscriptions", action: "Subscribe", group: "SALES" },
  CONTACT: { goal: "Contacts", action: "Contact", group: "LEADS" },
  SUBMIT_LEAD_FORM: { goal: "Submit lead forms", action: "Submit lead form", group: "LEADS" },
  BOOK_APPOINTMENT: { goal: "Book appointments", action: "Book appointment", group: "LEADS" },
  SIGNUP: { goal: "Sign-ups", action: "Sign-up", group: "LEADS" },
  REQUEST_QUOTE: { goal: "Request quotes", action: "Request quote", group: "LEADS" },
  GET_DIRECTIONS: { goal: "Get directions", action: "Get directions", group: "LEADS" },
  OUTBOUND_CLICK: { goal: "Outbound clicks", action: "Outbound click", group: "LEADS" },
  PHONE_CALL_LEAD: { goal: "Phone call leads", action: "Phone call lead", group: "LEADS" },
  IMPORTED_LEAD: { goal: "Imported leads", action: "Imported lead", group: "LEADS" },
  QUALIFIED_LEAD: { goal: "Qualified leads", action: "Qualified lead", group: "LEADS" },
  CONVERTED_LEAD: { goal: "Converted leads", action: "Converted lead", group: "LEADS" },
  PAGE_VIEW: { goal: "Page views", action: "Page view", group: "MORE" },
  DOWNLOAD: { goal: "App installs", action: "Download", group: "MORE" },
  STORE_VISIT: { goal: "Store visits", action: "Store visit", group: "MORE" },
  STORE_SALE: { goal: "Store sales", action: "Store sale", group: "MORE" },
  ENGAGEMENT: { goal: "Engagements", action: "Engagement", group: "MORE" },
  DEFAULT: { goal: "Other", action: "Other", group: "MORE" },
};

export const CONVERSION_ORIGINS: Record<GoogleConversionOrigin, string> = {
  WEBSITE: "Website",
  APP: "App",
  CALL_FROM_ADS: "Calls from ads",
  STORE: "Store",
  GOOGLE_HOSTED: "Google hosted",
  YOUTUBE_HOSTED: "YouTube hosted",
};

export const CONVERSION_SOURCES: Record<GoogleConversionSource, { label: string; origin: GoogleConversionOrigin; needsTag: boolean }> = {
  WEBPAGE: { label: "Website", origin: "WEBSITE", needsTag: true },
  WEBPAGE_CODELESS: { label: "Website (URL-based)", origin: "WEBSITE", needsTag: true },
  GOOGLE_ANALYTICS_4_CUSTOM: { label: "Google Analytics 4 (web)", origin: "WEBSITE", needsTag: false },
  GOOGLE_ANALYTICS_4_PURCHASE: { label: "Google Analytics 4 (web) purchase", origin: "WEBSITE", needsTag: false },
  UPLOAD_CLICKS: { label: "Import from clicks", origin: "WEBSITE", needsTag: false },
  UPLOAD_CALLS: { label: "Import from calls", origin: "CALL_FROM_ADS", needsTag: false },
  AD_CALL: { label: "Calls from ads using call assets or call-only ads", origin: "CALL_FROM_ADS", needsTag: false },
  WEBSITE_CALL: { label: "Calls to a phone number on your website", origin: "WEBSITE", needsTag: true },
  CLICK_TO_CALL: { label: "Clicks on your number on your mobile website", origin: "WEBSITE", needsTag: true },
  FIREBASE_ANDROID_FIRST_OPEN: { label: "Firebase (Android first open)", origin: "APP", needsTag: false },
  FIREBASE_IOS_FIRST_OPEN: { label: "Firebase (iOS first open)", origin: "APP", needsTag: false },
  GOOGLE_PLAY_DOWNLOAD: { label: "Google Play (downloads)", origin: "APP", needsTag: false },
  STORE_VISITS: { label: "Store visits", origin: "STORE", needsTag: false },
  STORE_SALES: { label: "Store sales", origin: "STORE", needsTag: false },
  GOOGLE_HOSTED: { label: "Lead form submissions", origin: "GOOGLE_HOSTED", needsTag: false },
};

export const CONVERSION_DEFAULTS = {
  countingType: "MANY_PER_CLICK" as const, // "Every" default for purchases; "One" recommended for leads
  leadCountingType: "ONE_PER_CLICK" as const,
  clickThroughDays: { default: 30, min: 1, max: 90 },
  engagedViewDays: { default: 3, min: 1, max: 30 },
  viewThroughDays: { default: 1, min: 1, max: 30 },
  attributionModel: "DATA_DRIVEN" as const,
  /** Only Data-driven and Last click remain (first click, linear, time decay, position-based were removed in 2023). */
  attributionModels: [
    { id: "DATA_DRIVEN", label: "Data-driven (recommended)" },
    { id: "LAST_CLICK", label: "Last click" },
  ] as const,
  phoneCallSeconds: 60,
  cite: { source: "conversionWindows", verified: VERIFIED } satisfies Cited,
} as const;

/** Primary vs secondary actions. */
export const ACTION_OPTIMIZATION = {
  PRIMARY: { label: "Primary action", description: "Used for bidding optimization and included in the Conversions column" },
  SECONDARY: { label: "Secondary action", description: "Used for observation only; included in All conv." },
  /** A goal is biddable when at least one primary action exists in it and it's selected as account-default or campaign goal. */
  cite: { source: "conversionGoals", verified: VERIFIED } satisfies Cited,
} as const;

/**
 * Conversion lag model for the delivery team. Google attributes conversions to the date of the ad interaction
 * ("Conversions" column), so yesterday's numbers keep rising for days. "Conv. (by conv. time)" attributes to the
 * conversion date. Delivery should write click-date rows with availableAt spread per this distribution.
 * Shares are of eventual conversions by days since click (sim defaults by vertical; ecommerce shown).
 */
export const CONVERSION_LAG = {
  /** Cumulative share of conversions reported by N days after the click. */
  cumulativeByDay: [0.55, 0.72, 0.8, 0.85, 0.88, 0.9, 0.92, 0.95, 0.97, 1] as const, // days 0..9+
  /** Lead gen has longer lag. */
  leadGenCumulativeByDay: [0.35, 0.5, 0.6, 0.67, 0.72, 0.76, 0.8, 0.86, 0.9, 1] as const,
  /** Reporting freshness ("About data freshness", https://support.google.com/google-ads/answer/2544985, re-read
   * 2026-11-30): "clicks, impressions, and cost" refresh hourly against a 1-hour freshness target. Native Google Ads
   * conversion tracking: 3 hours for last click, 15 hours for other attribution models (GA4 imports 12 / 24). */
  statsDelayHours: 1,
  conversionDelayHours: 3,
  /** Data-driven attribution can fractionally credit (Conversions column has decimals). */
  fractionalCredit: true,
  cite: { source: "attribution", verified: VERIFIED, note: "Lag curve is a sim model" } satisfies Cited,
} as const;

export const ENHANCED_CONVERSIONS = {
  methods: [
    { id: "GOOGLE_TAG", label: "Google tag" },
    { id: "GTM", label: "Google Tag Manager" },
    { id: "API", label: "Google Ads API" },
  ] as const,
  /** Sim effect: recovers a share of conversions otherwise lost to cookie/ITP gaps. */
  recoveredConversionShare: [0.05, 0.15] as const,
  requiresCustomerDataTerms: true,
  cite: { source: "enhancedConversions", verified: VERIFIED, note: "Uplift range is a sim assumption" } satisfies Cited,
} as const;

export const CONSENT_MODE = {
  modes: [
    { id: "NOT_SET_UP", label: "Not set up" },
    { id: "BASIC", label: "Basic: tags don't load until users consent" },
    { id: "ADVANCED", label: "Advanced: cookieless pings sent when consent is denied, enabling conversion modeling" },
  ] as const,
  /** Sim: share of EEA/UK conversions observed without consent mode; modeled recovery with advanced. */
  observedShareWithoutConsent: 0.6,
  advancedModeledRecovery: 0.7,
  cite: { source: "consentMode", verified: VERIFIED, note: "Recovery shares are sim assumptions" } satisfies Cited,
} as const;

/** Google tag install methods offered in the "Set up the Google tag" flow. */
export const TAG_INSTALL_METHODS = [
  { id: "WEBSITE_BUILDER", label: "Use a website builder or CMS" },
  { id: "MANUAL", label: "Install manually" },
  { id: "GTM", label: "Use Google Tag Manager" },
  { id: "EMAIL", label: "Email instructions to your developer" },
] as const;
