// OWNER: google-spec. Account-level rules: billing (payment settings, threshold), access levels, advertiser verification.
// Sources: SOURCES.paymentSettings, SOURCES.billingThreshold, SOURCES.accessLevels, SOURCES.advertiserVerification. Verified 2026-11.

import { VERIFIED, type Cited } from "./sources.ts";

/**
 * Billing pages (summary, transactions, documents) use Pacific time whatever the account time zone: "While you can
 * choose your account time zone, all items on your billing pages only show in Pacific Standard Time (PST)."
 * (https://support.google.com/google-ads/answer/17006726, read 2026-12-01). Reports and schedules keep the account zone.
 * The IANA zone follows daylight saving time, as Google's "Pacific Time (PST or PDT)" note does
 * (https://support.google.com/google-ads/answer/18896).
 */
export const BILLING_TIME_ZONE = "America/Los_Angeles";

export const PAYMENT_SETTINGS = {
  options: [
    { id: "AUTOMATIC", label: "Automatic payments", description: "Pay after your ads run. You're charged when you reach your payment threshold or 30 days after your last automatic payment, whichever comes first." },
    { id: "MANUAL", label: "Manual payments", description: "Pay before your ads run. Your ads stop when your prepaid balance runs out." },
    { id: "MONTHLY_INVOICING", label: "Monthly invoicing", description: "Receive a monthly invoice and pay by check or wire (requires eligibility)." },
  ] as const,
  defaultSetup: "AUTOMATIC" as const,
  /** Automatic payments threshold starts at $50 and rises ($200 -> $350 -> $500 ...) after successful payments. */
  thresholdLadder: [50, 200, 350, 500, 1000, 2000],
  /** Days after last automatic payment when you're charged regardless of threshold. */
  billingCycleDays: 30,
  /** Manual payments minimum (sim $10). */
  manualMinimumPayment: 10,
  /** In the sim, "payment" draws on AdAccount.balance (paper money). Automatic charges create AUTOMATIC_PAYMENT transactions. */
  cite: { source: "billingThreshold", verified: VERIFIED } satisfies Cited,
} as const;

export const ACCESS_LEVELS = [
  { id: "ADMIN", label: "Admin", description: "Full access to edit and view everything, including accounts, users, billing" },
  { id: "STANDARD", label: "Standard", description: "Edit and view everything, but can't manage users" },
  { id: "READ_ONLY", label: "Read only", description: "View everything, but can't make changes" },
  { id: "EMAIL_ONLY", label: "Email only", description: "Get emails and notifications, but can't view the account" },
  { id: "BILLING", label: "Billing", description: "View and manage billing settings, documents and payments" },
] as const;

export const ADVERTISER_VERIFICATION = {
  /** Google requests verification; you have 30 days before ads stop serving. */
  deadlineDays: 30,
  /** Sim: request after this many days of spend. */
  requestAfterDaysOfSpend: 14,
  /** Sim: verification review time. */
  reviewDays: [1, 5] as const,
  steps: ["About your organization", "Verify your identity", "Review"] as const,
  cite: { source: "advertiserVerification", verified: VERIFIED } satisfies Cited,
} as const;

/** The learner's simulated login shown in Change history and Access. */
export const SIM_USER = { email: "you@paperbid.dev", name: "You" } as const;
export const SYSTEM_ACTORS = {
  api: "Google Ads API",
  autoApply: "Recommendations auto-apply",
  system: "Google Ads",
  rules: "Automated rule",
} as const;
