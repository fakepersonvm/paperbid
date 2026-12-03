// Public API of @paperbid/engine.
export * from "./core/types.ts";
export * from "./core/rng.ts";
export * from "./core/time.ts";
export * from "./core/clock.ts";
export * from "./core/stats.ts";
export * from "./core/engine.ts";
export * from "./core/pack.ts";
export * from "./core/portable.ts";
export * from "./core/migrate.ts";
export * from "./core/sanitize.ts";
export { spendableBudget, chargeAccount, DEFAULT_ACCOUNT_TIMEZONE } from "./core/workspace.ts";
export type { MetaState } from "./meta/types.ts";
export type { GoogleState } from "./google/types.ts";
export type { Brand } from "./market/types.ts";
export type { ChaosState } from "./chaos/types.ts";
export type { ScenarioRun } from "./scenarios/types.ts";
// Legacy demo used by the landing page.
export { simulate } from "./demo.ts";

// Platform and cross-cutting modules (namespaced to avoid name collisions between platforms).
export * as meta from "./meta/index.ts";
export * as google from "./google/index.ts";
export * as market from "./market/index.ts";
export { FICTIONAL_BRANDS } from "./market/index.ts";
export type * from "./market/types.ts";
// Policy review library (reviewAd, appeals, enforcement helpers).
export * from "./policy/index.ts";
// Chaos selectors used by the web app.
export {
  activeIncidents,
  activeBanners,
  uiGlitchFor,
  reviewDelayMultiplier,
  reportingExtraDelayHours,
  isBillingHold,
  transientErrorRate,
  incidentPhase,
  visibleUpdates,
  INCIDENT_KINDS,
  INCIDENT_TEMPLATES,
  type Incident,
  type IncidentKind,
  type IncidentUpdate,
  type IncidentPhase,
  type UiGlitch,
  type UiSurface,
} from "./chaos/index.ts";
// Guided scenarios.
export { SCENARIOS, getScenario, gradeRun, goalProgress, formatValue } from "./scenarios/index.ts";
export type * from "./scenarios/types.ts";
