// OWNER: policy-chaos team. Contract types (fixed by foundation; extend, don't rename).
import type { Platform } from "../core/types.ts";
import type { PolicyLedger } from "../policy/enforcement-types.ts";

/** Engine-side incidents. ui_* kinds are rendered by the web app as realistic glitches. */
export type IncidentKind =
  | "reporting_delay" // stats lag more than usual ("Data may be delayed")
  | "api_errors" // elevated transient command failures
  | "review_backlog" // ad review slower than usual
  | "billing_hold" // temporary payment issue banner
  | "ui_stale_data" // tables show numbers that are hours old until refresh
  | "ui_spinner_hang" // a save/publish spinner hangs, then succeeds (or asks to retry)
  | "ui_columns_reset" // custom column preset resets to default
  | "ui_blank_table" // a table renders empty until reload
  | "ui_toast_error"; // generic "Something went wrong" toast on an action that actually succeeded

export const INCIDENT_KINDS: readonly IncidentKind[] = [
  "reporting_delay",
  "api_errors",
  "review_backlog",
  "billing_hold",
  "ui_stale_data",
  "ui_spinner_hang",
  "ui_columns_reset",
  "ui_blank_table",
  "ui_toast_error",
];

/** Status-page lifecycle of an incident (computed from `updates` and the clock). */
export type IncidentPhase = "scheduled" | "investigating" | "identified" | "monitoring" | "resolved";

/** One status-page style update ("Investigating - We're aware..."). */
export interface IncidentUpdate {
  at: string; // ISODateTime
  phase: IncidentPhase;
  text: string;
}

export interface Incident {
  id: string;
  kind: IncidentKind;
  platform: Platform | "all";
  startsAt: string; // ISODateTime
  endsAt: string; // ISODateTime
  title: string;
  message: string;
  // ---- extensions (policy-chaos) ----
  /** Status page impact level. */
  severity?: "minor" | "major";
  /** Affected product/component as a status page would name it, e.g. "Ads Manager", "Reporting", "Google Ads API". */
  component?: string;
  /** Short in-product banner text (shown at the top of the platform UI while active). */
  banner?: string;
  /** Status page updates, in time order. Show only those with `at <= state.now`. */
  updates?: IncidentUpdate[];
  /** Kind-specific knobs the engine/UI read (see chaos/index.ts helpers). */
  params?: IncidentParams;
  /** "auto" (scheduled by the chaos tick) or "manual" (chaos.incident.start, scenarios). */
  source?: "auto" | "manual";
}

export interface IncidentParams {
  /** api_errors: multiplier on the base transient error rate. */
  errorRateMultiplier?: number;
  /** review_backlog: multiplier on review duration. */
  reviewDelayMultiplier?: number;
  /** reporting_delay / ui_stale_data: extra hours of lag. */
  extraDelayHours?: number;
  /** ui_*: share (0-1) of surface instances that glitch while the incident is active. */
  surfaceShare?: number;
}

export interface ChaosState {
  incidents: Incident[];
  /** Policy enforcement ledger (violations, strikes, appeals, account reviews). Created lazily. */
  policy?: PolicyLedger;
  [key: string]: unknown;
}
