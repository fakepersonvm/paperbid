// OWNER: google-features. Local Services (pay per lead) campaign rules and the sim's lead-market model.
// Sources: SOURCES.lsaToPmax (the 2026 move of Local Services Ads into Google Ads), verified 2026-11-30.
// Cost-per-lead levels are third-party benchmarks (Google publishes none): plumbing ~$40-75 (about $69 average),
// HVAC ~$45-85, home services blended ~$53-63 (SearchLight Feb 2026, LocaliQ / Media Captain benchmark lists).
// Cleaning is a sim estimate (no published benchmark found); it sits below plumbing like its Search CPCs do.

import { VERIFIED, type Cited } from "./sources.ts";

export const LOCAL_SERVICES = {
  /** Business models that can run Local Services (home and storefront services: plumbers, HVAC, cleaners, movers...). */
  eligibleBusinessModels: ["local_service"] as readonly string[],
  /** Countries in the 2026 phase (US first; non-US accounts in 2027). */
  countries: ["US"] as readonly string[],
  /** Category label by brand vertical. */
  categoryByVertical: { home_services: "Plumbing", cleaning_service: "House cleaning", local_general: "Home services" } as Record<string, string>,
  /** Job types offered per category (first = most common). */
  jobTypes: {
    Plumbing: ["Drain cleaning", "Leak repair", "Water heater repair", "Toilet repair", "Sewer line repair", "Fixture installation"],
    "House cleaning": ["Standard cleaning", "Deep cleaning", "Move-out cleaning", "Recurring cleaning"],
    "Home services": ["Repair", "Installation", "Maintenance"],
  } as Record<string, string[]>,
  /** Base average cost per lead at a mid position (USD, before the market cost index). */
  baseCostPerLead: { Plumbing: 62, "House cleaning": 30, "Home services": 45 } as Record<string, number>,
  /** Lead type mix: calls dominate; messages and bookings only when turned on. */
  leadMix: { PHONE_CALL: 0.72, MESSAGE: 0.18, BOOKING: 0.1 },
  /** Share of leads Google filters as invalid (spam, out of area, repeat callers): reported, never charged. */
  invalidLeadShare: 0.08,
  /** Budgets: "Monthly spend won't exceed the daily average times 30.4, though daily spend can vary" (sim: up to 2x a day). */
  monthlyMultiplier: 30.4,
  dailyOverdeliveryCap: 2,
  /** "Weekly budgets are divided by 7 to set a daily average." */
  weeklyToDaily: 7,
  disputesSupported: false,
  disputeMessage: "Manual lead disputes are no longer supported. Leads Google identifies as invalid aren't charged.",
  /** Leads inbox kept per account. */
  leadInboxMax: 300,
  cite: { source: "lsaToPmax", verified: VERIFIED } satisfies Cited,
} as const;

/**
 * Sim model of the local lead market (not published numbers). Searches in the service area with a Local Services
 * unit: `showRate` of the brand's non-branded keyword searches. `leadRate` of those searches become a lead for one of
 * the providers shown; the advertiser's share of them (`share`, at most `maxShare`) grows with what it pays, and the
 * average cost per lead rises with share (diminishing returns: the next leads are pricier).
 */
export const LOCAL_SERVICES_MODEL = {
  showRate: 0.6,
  leadRate: 0.012,
  maxShare: 0.45,
  minShare: 0.01,
  /** cost per lead = base x costIndex x (cplFloor + cplSlope x share) */
  cplFloor: 0.75,
  cplSlope: 0.9,
  /** Impression share of the unit vs lead share. */
  impressionPerShare: 1.6,
  /** Profile views ("clicks") per impression. */
  clickRate: 0.06,
  /** Day-to-day noise on charged lead prices (lognormal sigma). */
  priceSigma: 0.22,
} as const;
