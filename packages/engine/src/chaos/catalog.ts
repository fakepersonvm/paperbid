// OWNER: policy-chaos team. Error templates and incident templates.
//
// Sources (verified 2026-11):
//   Meta Graph API error handling (code 1 "An unknown error occurred", code 2 "Service temporarily unavailable",
//   code 4 / 17 request limits, "Please reduce the amount of data you're asking for, then retry your request"):
//     https://developers.facebook.com/docs/graph-api/guides/error-handling
//     https://developers.facebook.com/docs/marketing-api/error-reference
//   Meta ads-management rate limiting (code 80004 "There have been too many calls to this ad-account"):
//     https://developers.facebook.com/docs/marketing-api/overview/rate-limiting
//   Google Ads API common errors (InternalError.INTERNAL_ERROR / TRANSIENT_ERROR / DEADLINE_EXCEEDED,
//   QuotaError.RESOURCE_EXHAUSTED; retry with exponential backoff), DatabaseError.CONCURRENT_MODIFICATION:
//     https://developers.google.com/google-ads/api/docs/best-practices/common-errors
//     https://developers.google.com/google-ads/api/reference/rpc/latest/DatabaseErrorEnum.DatabaseError
//   Status pages: Meta Business status (https://metastatus.com), Google Ads Status Dashboard
//   (https://ads.google.com/status). Update wording follows their "Investigating / Identified / Monitoring /
//   Resolved" style.

import type { Platform, SimError } from "../core/types.ts";
import type { IncidentKind, IncidentParams } from "./types.ts";

export interface ErrorTemplate {
  weight: number;
  error: Omit<SimError, "transient" | "code"> & { code?: string };
  /** Boost weight when the command type matches. */
  boost?: { pattern: RegExp; factor: number };
}

export const META_ERRORS: ErrorTemplate[] = [
  { weight: 30, error: { platformCode: 2, title: "Service temporarily unavailable", message: "(#2) Service temporarily unavailable" } },
  { weight: 22, error: { platformCode: 1, title: "Something went wrong", message: "(#1) An unknown error occurred" } },
  { weight: 14, error: { platformCode: 2, title: "Something went wrong", message: "(#2) An unexpected error has occurred. Please retry your request later." } },
  {
    weight: 6,
    error: { platformCode: 1, title: "Request too large", message: "(#1) Please reduce the amount of data you're asking for, then retry your request" },
    boost: { pattern: /bulk|import|duplicate|copy|batch/, factor: 6 },
  },
  {
    weight: 6,
    error: { platformCode: 80004, title: "Too many requests", message: "(#80004) There have been too many calls to this ad-account. Wait a bit and try again." },
    boost: { pattern: /bulk|batch/, factor: 3 },
  },
  { weight: 4, error: { platformCode: 17, title: "Too many requests", message: "(#17) User request limit reached" } },
  {
    weight: 12,
    error: {
      platformCode: 1,
      title: "Your changes couldn't be published",
      message: "Something went wrong. We're working on getting this fixed as soon as we can. You may be able to try again.",
    },
    boost: { pattern: /publish|create/, factor: 1.5 },
  },
];

export const GOOGLE_ERRORS: ErrorTemplate[] = [
  { weight: 24, error: { platformCode: "TRANSIENT_ERROR", title: "Try again", message: "TRANSIENT_ERROR: Your request couldn't be completed, try again." } },
  { weight: 20, error: { platformCode: "INTERNAL_ERROR", title: "An error occurred", message: "INTERNAL_ERROR: Something unexpected happened while processing the request. Please try again later." } },
  {
    weight: 12,
    error: {
      platformCode: "CONCURRENT_MODIFICATION",
      title: "Couldn't save changes",
      message: "CONCURRENT_MODIFICATION: Multiple requests were attempting to modify the same resource at once. Retry the request.",
    },
    boost: { pattern: /update|edit|set|pause|enable|remove|bid|budget/, factor: 2 },
  },
  {
    weight: 8,
    error: { platformCode: "DEADLINE_EXCEEDED", title: "Request timed out", message: "DEADLINE_EXCEEDED: The request took too long to respond. Wait about 30 seconds and try again." },
    boost: { pattern: /bulk|batch|upload|import/, factor: 4 },
  },
  {
    weight: 6,
    error: { platformCode: "RESOURCE_EXHAUSTED", title: "Too many requests", message: "RESOURCE_EXHAUSTED: Too many requests. Retry in 30 seconds." },
    boost: { pattern: /bulk|batch/, factor: 3 },
  },
  { weight: 14, error: { platformCode: "INTERNAL_ERROR", title: "Couldn't save changes", message: "An error occurred and your changes couldn't be saved. Please try again." } },
];

/** Transient failure probability per mutating command, by chaos level. */
export const BASE_ERROR_RATE: Record<0 | 1 | 2 | 3, number> = { 0: 0, 1: 0.005, 2: 0.03, 3: 0.1 };
/** Multiplier on auto-incident start rates, by chaos level. */
export const INCIDENT_LEVEL_MULT: Record<0 | 1 | 2 | 3, number> = { 0: 0, 1: 1, 2: 3, 3: 8 };
/** Max concurrent auto incidents per platform, by chaos level. */
export const MAX_CONCURRENT: Record<0 | 1 | 2 | 3, number> = { 0: 0, 1: 2, 2: 3, 3: 5 };
/** Background UI glitch chance per (surface, key, hour) outside incidents, by chaos level. */
export const BACKGROUND_UI_GLITCH: Record<0 | 1 | 2 | 3, number> = { 0: 0, 1: 0, 2: 0.01, 3: 0.04 };

export interface IncidentTemplate {
  kind: IncidentKind;
  /** Expected auto incidents per platform per day at chaos level 1. */
  perDay: number;
  durationHours: [number, number];
  severity: "minor" | "major";
  params(rng: { range(a: number, b: number): number; int(a: number, b: number): number }): IncidentParams;
  text: Record<Platform, { component: string; title: string; message: string; banner: string; issue: string }>;
}

export const INCIDENT_TEMPLATES: Record<IncidentKind, IncidentTemplate> = {
  reporting_delay: {
    kind: "reporting_delay",
    perDay: 1 / 12,
    durationHours: [3, 18],
    severity: "minor",
    params: (r) => ({ extraDelayHours: r.int(3, 12) }),
    text: {
      meta: {
        component: "Ads Reporting",
        title: "Delayed results in Ads Manager",
        message: "Some advertisers may see delays in ad performance data in Ads Manager and Ads Reporting. Ad delivery and billing are not affected.",
        banner: "Results in Ads Manager may be delayed. Your ads are still delivering normally.",
        issue: "delays in reporting data in Ads Manager",
      },
      google: {
        component: "Reporting",
        title: "Google Ads reporting delays",
        message: "Some Google Ads reports and statistics may show delayed data. Ad serving is not affected, and data will be backfilled.",
        banner: "Some statistics may be delayed. Ad serving isn't affected.",
        issue: "delays in Google Ads reporting data",
      },
    },
  },
  api_errors: {
    kind: "api_errors",
    perDay: 1 / 20,
    durationHours: [1, 4],
    severity: "major",
    params: (r) => ({ errorRateMultiplier: Math.round(r.range(6, 15) * 10) / 10 }),
    text: {
      meta: {
        component: "Marketing API",
        title: "Increased errors when creating or editing ads",
        message: "Some people may see errors when creating or editing campaigns, ad sets and ads in Ads Manager and the Marketing API.",
        banner: "We're having trouble saving some changes right now. If you see an error, wait a few minutes and try again.",
        issue: "errors when creating or editing ads",
      },
      google: {
        component: "Google Ads API",
        title: "Elevated error rates in Google Ads",
        message: "Some users may receive errors when making changes in Google Ads, Google Ads Editor and the Google Ads API.",
        banner: "Some changes may fail to save. If you see an error, try again in a few minutes.",
        issue: "errors when making changes in Google Ads",
      },
    },
  },
  review_backlog: {
    kind: "review_backlog",
    perDay: 1 / 15,
    durationHours: [6, 36],
    severity: "minor",
    params: (r) => ({ reviewDelayMultiplier: Math.round(r.range(2.5, 6) * 10) / 10 }),
    text: {
      meta: {
        component: "Ad Review",
        title: "Ad review is taking longer than usual",
        message: "Some ads may take longer than usual to be reviewed. We're working to review all ads as quickly as possible.",
        banner: "Ad review is taking longer than usual. Your ads will start running once they're approved.",
        issue: "longer than usual ad review times",
      },
      google: {
        component: "Ad review",
        title: "Ad review delays",
        message: "Some ads and assets may remain Under review longer than usual. Most ads are still reviewed within one business day.",
        banner: "Ad reviews are taking longer than usual.",
        issue: "longer than usual review times for ads and assets",
      },
    },
  },
  billing_hold: {
    kind: "billing_hold",
    perDay: 1 / 60,
    durationHours: [6, 30],
    severity: "minor",
    params: () => ({}),
    text: {
      meta: {
        component: "Billing & Payments",
        title: "Issues processing payments",
        message: "Some advertisers may see failed payments or have trouble adding payment methods. You won't be charged twice.",
        banner: "There's a temporary issue processing payments. If you see a failed payment, you don't need to take action yet.",
        issue: "issues processing ad payments",
      },
      google: {
        component: "Billing",
        title: "Payment processing issue",
        message: "Some users may see declined payments or errors in Billing. Accounts won't be suspended for payments affected by this issue.",
        banner: "We're experiencing a payment processing issue. Your account won't be affected by declined payments during this time.",
        issue: "issues processing payments in Billing",
      },
    },
  },
  ui_stale_data: {
    kind: "ui_stale_data",
    perDay: 1 / 10,
    durationHours: [1, 6],
    severity: "minor",
    params: (r) => ({ extraDelayHours: r.int(2, 8), surfaceShare: Math.round(r.range(0.4, 0.8) * 100) / 100 }),
    text: {
      meta: {
        component: "Ads Manager",
        title: "Ads Manager may show outdated results",
        message: "Some advertisers may see results in Ads Manager that aren't up to date. Refreshing the page may help.",
        banner: "",
        issue: "outdated results in Ads Manager tables",
      },
      google: {
        component: "Google Ads (web interface)",
        title: "Statistics not updating",
        message: "Some users may see statistics in Google Ads that aren't up to date.",
        banner: "",
        issue: "statistics not updating in the Google Ads interface",
      },
    },
  },
  ui_spinner_hang: {
    kind: "ui_spinner_hang",
    perDay: 1 / 14,
    durationHours: [1, 3],
    severity: "minor",
    params: (r) => ({ surfaceShare: Math.round(r.range(0.3, 0.6) * 100) / 100 }),
    text: {
      meta: {
        component: "Ads Manager",
        title: "Slow publishing in Ads Manager",
        message: "Publishing and saving changes in Ads Manager may take longer than usual.",
        banner: "",
        issue: "slow publishing in Ads Manager",
      },
      google: {
        component: "Google Ads (web interface)",
        title: "Slow performance in Google Ads",
        message: "Some users may experience slow load times or delays when saving changes in Google Ads.",
        banner: "",
        issue: "slow performance when saving changes",
      },
    },
  },
  ui_columns_reset: {
    kind: "ui_columns_reset",
    perDay: 1 / 25,
    durationHours: [1, 2],
    severity: "minor",
    params: (r) => ({ surfaceShare: Math.round(r.range(0.5, 0.9) * 100) / 100 }),
    text: {
      meta: {
        component: "Ads Manager",
        title: "Saved column presets not loading",
        message: "Some advertisers' saved column presets may revert to the default Performance preset. Your saved presets haven't been deleted.",
        banner: "",
        issue: "saved column presets reverting to the default",
      },
      google: {
        component: "Google Ads (web interface)",
        title: "Saved column sets not loading",
        message: "Some users may see default columns instead of their saved column sets.",
        banner: "",
        issue: "saved column sets not loading",
      },
    },
  },
  ui_blank_table: {
    kind: "ui_blank_table",
    perDay: 1 / 18,
    durationHours: [1, 3],
    severity: "minor",
    params: (r) => ({ surfaceShare: Math.round(r.range(0.25, 0.6) * 100) / 100 }),
    text: {
      meta: {
        component: "Ads Manager",
        title: "Campaigns not loading in Ads Manager",
        message: "Some advertisers may see empty campaign, ad set or ad tables. Your campaigns haven't been deleted and are still delivering.",
        banner: "",
        issue: "empty tables in Ads Manager",
      },
      google: {
        component: "Google Ads (web interface)",
        title: "Tables not loading",
        message: "Some users may see empty tables in Google Ads. Campaigns are not affected and continue to serve.",
        banner: "",
        issue: "tables not loading in Google Ads",
      },
    },
  },
  ui_toast_error: {
    kind: "ui_toast_error",
    perDay: 1 / 14,
    durationHours: [1, 4],
    severity: "minor",
    params: (r) => ({ surfaceShare: Math.round(r.range(0.2, 0.5) * 100) / 100 }),
    text: {
      meta: {
        component: "Ads Manager",
        title: "Incorrect error messages in Ads Manager",
        message: "Some people may see an error message after making a change even though the change was saved successfully.",
        banner: "",
        issue: "error messages appearing after successful changes",
      },
      google: {
        component: "Google Ads (web interface)",
        title: "Incorrect error notifications",
        message: "Some users may see an error notification after saving a change even though the change was applied.",
        banner: "",
        issue: "error notifications after successful changes",
      },
    },
  },
};

export function updateTexts(platform: Platform, component: string, issue: string): Record<"investigating" | "identified" | "monitoring" | "resolved", string> {
  if (platform === "meta")
    return {
      investigating: `We're aware that some people are experiencing ${issue}. We're working to get things back to normal as quickly as possible.`,
      identified: `We've identified the cause of ${issue} and are working on a fix.`,
      monitoring: `A fix has been implemented for ${component}, and we're monitoring the results.`,
      resolved: `This issue has been resolved. Thanks for your patience.`,
    };
  return {
    investigating: `We're investigating reports of an issue with ${component}. We will provide more information shortly.`,
    identified: `We've identified the cause of ${issue} and are working on a fix.`,
    monitoring: `A fix has been applied for the issue with ${component}. We're monitoring the results.`,
    resolved: `The problem with ${component} has been resolved. We apologize for the inconvenience and thank you for your patience and continued support.`,
  };
}

export const UI_TEXT = {
  meta: {
    defaultColumnsPreset: "Performance",
    toast: { title: "Something went wrong", message: "We're working on getting this fixed as soon as we can. You may be able to try again." },
    retry: { title: "Your changes couldn't be published", message: "Something went wrong. Please try again." },
    slow: "This is taking longer than usual…",
  },
  google: {
    defaultColumnsPreset: "Default",
    toast: { title: "An error occurred", message: "An error occurred. Please try again later." },
    retry: { title: "Couldn't save changes", message: "Your changes couldn't be saved. Try again." },
    slow: "Still working…",
  },
} as const;
