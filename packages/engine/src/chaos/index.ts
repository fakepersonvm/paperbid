// OWNER: policy-chaos team. Transient errors, outages, reporting glitches, UI glitches; also hosts the
// policy enforcement commands/queries (the policy library has no system of its own).
//
// Public helpers (see docs/policy-and-chaos.md for how UI and platform teams use them):
//   activeIncidents(state, platform?)              incidents live right now
//   uiGlitchFor(state, surface, key, platform?)    should this UI surface glitch right now? (deterministic)
//   reviewDelayMultiplier(state, platform)         pass to reviewAd opts.backlogMultiplier
//   reportingExtraDelayHours(state, platform)      extra reporting lag during reporting_delay incidents
//   isBillingHold(state, platform)                 payment-issue banner is active
//   transientErrorRate(state, platform)            current injected error probability per mutating command
//   incidentPhase(incident, now) / visibleUpdates(incident, now)

import { z } from "zod";
import { hash } from "../core/rng.ts";
import { addHours, type ISODateTime } from "../core/time.ts";
import { defineCommand, defineQuery, fail, type Command, type Ctx, type Platform, type SimError, type SimState, type SimSystem } from "../core/types.ts";
import { reviewAd } from "../policy/review.ts";
import { adReviewInputSchema } from "../policy/schema.ts";
import { listPolicies } from "../policy/catalog.ts";
import {
  accountPolicyHistory,
  accountPolicyRecord,
  acknowledgeStrike,
  listAppeals,
  policyDeliveryBlocked,
  policyTick,
  requestAccountReview,
} from "../policy/enforcement.ts";
import type { AdReviewInput } from "../policy/types.ts";
import { createRng } from "../core/rng.ts";
import {
  BACKGROUND_UI_GLITCH,
  BASE_ERROR_RATE,
  GOOGLE_ERRORS,
  INCIDENT_LEVEL_MULT,
  INCIDENT_TEMPLATES,
  MAX_CONCURRENT,
  META_ERRORS,
  UI_TEXT,
  updateTexts,
  type ErrorTemplate,
} from "./catalog.ts";
import { INCIDENT_KINDS, type Incident, type IncidentKind, type IncidentPhase, type IncidentUpdate } from "./types.ts";

export type * from "./types.ts";
export { INCIDENT_KINDS } from "./types.ts";
export { INCIDENT_TEMPLATES, BASE_ERROR_RATE } from "./catalog.ts";

const PLATFORMS: Platform[] = ["meta", "google"];
const KEEP_RESOLVED_HOURS = 24 * 7;
const MAX_INCIDENTS = 60;
const MAX_ERROR_RATE = 0.6;

// ------------------------------------------------------------------ selectors

const live = (i: Incident, now: ISODateTime) => i.startsAt <= now && now < i.endsAt;
const forPlatform = (i: Incident, platform?: Platform) => !platform || i.platform === platform || i.platform === "all";

/** Incidents active at state.now, optionally for one platform (platform "all" incidents always match). */
export function activeIncidents(state: SimState, platform?: Platform): Incident[] {
  return (state.chaos?.incidents ?? []).filter((i) => live(i, state.now) && forPlatform(i, platform));
}

/** Status-page phase at `now`. */
export function incidentPhase(i: Incident, now: ISODateTime): IncidentPhase {
  if (now < i.startsAt) return "scheduled";
  if (now >= i.endsAt) return "resolved";
  const ups = visibleUpdates(i, now);
  return ups.at(-1)?.phase ?? "investigating";
}

/** Status-page updates published so far. */
export function visibleUpdates(i: Incident, now: ISODateTime): IncidentUpdate[] {
  return (i.updates ?? []).filter((u) => u.at <= now);
}

const activeOfKind = (state: SimState, platform: Platform, kind: IncidentKind) => activeIncidents(state, platform).filter((i) => i.kind === kind);

/** Multiplier for reviewAd opts.backlogMultiplier (1 when no review_backlog incident). */
export function reviewDelayMultiplier(state: SimState, platform: Platform): number {
  return Math.max(1, ...activeOfKind(state, platform, "review_backlog").map((i) => i.params?.reviewDelayMultiplier ?? 3));
}

/** Extra hours of reporting lag platforms should add to `availableAt` during reporting_delay incidents. */
export function reportingExtraDelayHours(state: SimState, platform: Platform): number {
  return Math.max(0, ...activeOfKind(state, platform, "reporting_delay").map((i) => i.params?.extraDelayHours ?? 6));
}

export function isBillingHold(state: SimState, platform: Platform): boolean {
  return activeOfKind(state, platform, "billing_hold").length > 0;
}

/** Probability that the next mutating command for `platform` fails with a transient error. */
export function transientErrorRate(state: SimState, platform: Platform): number {
  const level = state.settings?.chaosLevel ?? 1;
  const base = BASE_ERROR_RATE[level];
  if (!base) return 0;
  const mult = Math.max(1, ...activeOfKind(state, platform, "api_errors").map((i) => i.params?.errorRateMultiplier ?? 8));
  return Math.min(MAX_ERROR_RATE, base * mult);
}

/** In-product banners for a platform right now (one per active incident that has banner text). */
export function activeBanners(state: SimState, platform: Platform): Array<{ incidentId: string; kind: IncidentKind; severity: "minor" | "major"; text: string }> {
  return activeIncidents(state, platform)
    .filter((i) => i.banner)
    .map((i) => ({ incidentId: i.id, kind: i.kind, severity: i.severity ?? "minor", text: i.banner! }));
}

// ------------------------------------------------------------------ transient errors

function platformOf(type: string): Platform | null {
  if (type.startsWith("meta.")) return "meta";
  if (type.startsWith("google.")) return "google";
  return null;
}

function pickError(templates: ErrorTemplate[], type: string, roll: number): ErrorTemplate {
  const weights = templates.map((t) => t.weight * (t.boost && t.boost.pattern.test(type) ? t.boost.factor : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = roll * total;
  for (let i = 0; i < templates.length; i++) {
    r -= weights[i]!;
    if (r < 0) return templates[i]!;
  }
  return templates[templates.length - 1]!;
}

/** SimSystem.injectFailure: transient, platform-shaped errors for mutating meta.* / google.* commands. */
export function injectFailure(state: SimState, cmd: Command, ctx: Ctx): SimError | null {
  const platform = platformOf(cmd.type);
  if (!platform) return null;
  const rate = transientErrorRate(state, platform);
  if (rate <= 0) return null;
  // At the default "realistic" level, first-run setup is never sabotaged: onboarding-critical commands
  // (tag install, dataset, conversion actions, billing, verification) and a platform's first
  // FIRST_RUN_GRACE commands are exempt unless an api_errors incident is active. A learner or agent
  // that doesn't retry would otherwise silently end up with no tag and no conversions.
  if ((state.settings?.chaosLevel ?? 1) <= 1 && !activeOfKind(state, platform, "api_errors").length) {
    if (ONBOARDING_CRITICAL.test(cmd.type) || isFirstRun(state, platform)) return null;
  }
  // Forked stream: doesn't shift the handler's ctx.rng sequence.
  const r = ctx.rng.fork("chaos:inject");
  if (!r.chance(rate)) return null;
  const t = pickError(platform === "meta" ? META_ERRORS : GOOGLE_ERRORS, cmd.type, r.next());
  return { code: t.error.code ?? "transient", retryAfterSeconds: t.error.retryAfterSeconds ?? 30, ...t.error, transient: true };
}

/** Setup commands exempt from random transient errors at chaos level 0-1. */
export const ONBOARDING_CRITICAL =
  /^(meta\.(dataset\.(create|connectAccount|setupConnection|setTrackedEvents)|billing\.(addPaymentMethod|setPrimary|setPaymentModel)|page\.create|instagram\.connect|business\.(addDomain|verifyDomain))|google\.(customer\.setup|billing\.(setup|setPaymentMethod)|verification\.(submit|submitFinancialServices)|tag\.install|conversionAction\.create|conversionGoal\.setAccountDefault|merchant\.link\.(request|accept)))$/;
/** A platform's first commands in a workspace never hit a random transient error at chaos level 0-1. */
export const FIRST_RUN_GRACE = 25;

function isFirstRun(state: SimState, platform: Platform): boolean {
  let n = 0;
  for (const l of state.log) {
    if (l.ok && l.type.startsWith(platform + ".") && ++n >= FIRST_RUN_GRACE) return false;
  }
  return true;
}

// ------------------------------------------------------------------ incidents

function buildIncident(
  draft: SimState,
  ctx: Ctx,
  p: { kind: IncidentKind; platform: Platform | "all"; startsAt: ISODateTime; durationHours: number; source: "auto" | "manual"; title?: string; message?: string; params?: Incident["params"] },
): Incident {
  const tpl = INCIDENT_TEMPLATES[p.kind];
  const textPlatform: Platform = p.platform === "all" ? "meta" : p.platform;
  const t = tpl.text[textPlatform];
  const r = ctx.rng.fork(`incident:${p.kind}:${p.platform}:${p.startsAt}`);
  const endsAt = addHours(p.startsAt, Math.max(1, Math.round(p.durationHours)));
  const u = updateTexts(textPlatform, t.component, t.issue);
  const span = Math.max(1, Math.round(p.durationHours));
  const identifiedAt = addHours(p.startsAt, Math.max(0, Math.min(span - 1, Math.round(span * r.range(0.15, 0.4)))));
  const monitoringAt = addHours(p.startsAt, Math.max(0, Math.min(span - 1, Math.round(span * r.range(0.6, 0.85)))));
  const updates: IncidentUpdate[] = [{ at: p.startsAt, phase: "investigating", text: u.investigating }];
  if (identifiedAt > p.startsAt) updates.push({ at: identifiedAt, phase: "identified", text: u.identified });
  if (monitoringAt > identifiedAt) updates.push({ at: monitoringAt, phase: "monitoring", text: u.monitoring });
  updates.push({ at: endsAt, phase: "resolved", text: u.resolved });
  return {
    id: `inc_${ctx.nextId("chaos_incident")}`,
    kind: p.kind,
    platform: p.platform,
    startsAt: p.startsAt,
    endsAt,
    title: p.title ?? t.title,
    message: p.message ?? t.message,
    severity: tpl.severity,
    component: t.component,
    banner: t.banner || undefined,
    updates,
    params: { ...tpl.params(r), ...(p.params ?? {}) },
    source: p.source,
  };
}

function pruneIncidents(draft: SimState) {
  const cutoff = addHours(draft.now, -KEEP_RESOLVED_HOURS);
  draft.chaos.incidents = draft.chaos.incidents.filter((i) => i.endsAt > cutoff);
  if (draft.chaos.incidents.length > MAX_INCIDENTS) draft.chaos.incidents.splice(0, draft.chaos.incidents.length - MAX_INCIDENTS);
}

function scheduleIncidents(draft: SimState, ctx: Ctx, from: ISODateTime) {
  const level = draft.settings?.chaosLevel ?? 1;
  const mult = INCIDENT_LEVEL_MULT[level];
  if (!mult) return;
  for (const platform of PLATFORMS) {
    const r = ctx.rng.fork(`schedule:${platform}`);
    // Draw for every kind every hour, so the stream shape is independent of state.
    const rolls = INCIDENT_KINDS.map(() => r.next());
    const durRolls = INCIDENT_KINDS.map(() => r.next());
    let concurrent = draft.chaos.incidents.filter((i) => i.source === "auto" && forPlatform(i, platform) && i.endsAt > from).length;
    INCIDENT_KINDS.forEach((kind, k) => {
      const tpl = INCIDENT_TEMPLATES[kind];
      const pHour = Math.min(0.5, (tpl.perDay * mult) / 24);
      if (rolls[k]! >= pHour) return;
      if (concurrent >= MAX_CONCURRENT[level]) return;
      if (draft.chaos.incidents.some((i) => i.kind === kind && forPlatform(i, platform) && i.endsAt > from)) return;
      const [lo, hi] = tpl.durationHours;
      const stretch = level === 3 ? 1.5 : 1;
      const hours = Math.round((lo + (hi - lo) * durRolls[k]!) * stretch);
      draft.chaos.incidents.push(buildIncident(draft, ctx, { kind, platform, startsAt: from, durationHours: hours, source: "auto" }));
      concurrent++;
    });
  }
}

// ------------------------------------------------------------------ UI glitches

export type UiSurface = "table" | "chart" | "summary" | "columns" | "save" | "publish" | "action" | (string & {});

export interface UiGlitch {
  kind: IncidentKind;
  /** null for background glitches (chaos level 2-3) outside an incident. */
  incidentId: string | null;
  surface: string;
  platform: Platform;
  /** Apply the glitch at most once per (incidentId ?? hour, key): e.g. reset columns once, not on every render. */
  onceKey: string;
  /** ui_stale_data: render data as of this time (state.now - staleHours). */
  staleHours?: number;
  asOf?: ISODateTime;
  /** ui_spinner_hang: keep the spinner for this long before continuing. */
  hangMs?: number;
  /** ui_spinner_hang: "succeeds" = dispatch after the hang; "asks_retry" = don't dispatch, show `retry` and let the user retry. */
  outcome?: "succeeds" | "asks_retry";
  retry?: { title: string; message: string };
  slowText?: string;
  /** ui_columns_reset: switch the column preset to this default. */
  resetToPreset?: string;
  /** ui_blank_table: render the table's normal empty state until the user reloads/refreshes. */
  blankUntilReload?: boolean;
  /** ui_toast_error: dispatch normally, but show this error toast instead of the success message. */
  toast?: { title: string; message: string };
}

const SURFACE_KINDS: Record<string, IncidentKind[]> = {
  table: ["ui_blank_table", "ui_stale_data"],
  chart: ["ui_stale_data"],
  summary: ["ui_stale_data"],
  insights: ["ui_stale_data"],
  columns: ["ui_columns_reset"],
  save: ["ui_spinner_hang", "ui_toast_error"],
  publish: ["ui_spinner_hang", "ui_toast_error"],
  action: ["ui_toast_error"],
};

function kindsForSurface(surface: string): IncidentKind[] {
  return SURFACE_KINDS[surface] ?? SURFACE_KINDS[surface.split(/[.:/]/)[0] ?? ""] ?? [];
}

function inferPlatform(key: string): Platform | undefined {
  if (key.startsWith("meta")) return "meta";
  if (key.startsWith("google")) return "google";
  return undefined;
}

const unit = (...parts: Array<string | number>) => hash(...parts) / 4294967296;

function describe(kind: IncidentKind, platform: Platform, base: Omit<UiGlitch, "kind" | "platform">, u: number, state: SimState, staleH?: number): UiGlitch {
  const t = UI_TEXT[platform];
  const g: UiGlitch = { ...base, kind, platform };
  switch (kind) {
    case "ui_stale_data": {
      const h = staleH ?? 2 + Math.floor(u * 6);
      g.staleHours = h;
      g.asOf = addHours(state.now, -h);
      break;
    }
    case "ui_spinner_hang":
      g.hangMs = 8000 + Math.floor(u * 37000);
      g.outcome = unit(base.onceKey, "outcome") < 0.35 ? "asks_retry" : "succeeds";
      g.retry = { ...t.retry };
      g.slowText = t.slow;
      break;
    case "ui_columns_reset":
      g.resetToPreset = t.defaultColumnsPreset;
      break;
    case "ui_blank_table":
      g.blankUntilReload = true;
      break;
    case "ui_toast_error":
      g.toast = { ...t.toast };
      break;
    default:
      break;
  }
  return g;
}

/**
 * Deterministically decide whether a UI surface should glitch right now.
 *   surface: "table" | "chart" | "summary" | "columns" | "save" | "publish" | "action" (prefixes like "table:campaigns" work)
 *   key:     a stable id for the surface instance, e.g. "meta:campaigns-table" or "google:ad:123:save:attempt-2".
 *            Prefix with "meta"/"google" or pass `platform`.
 * Same (state.seed, incident, surface, key) => same answer, so re-renders are stable. Returns null when level is 0.
 */
export function uiGlitchFor(state: SimState, surface: UiSurface, key: string, platform?: Platform): UiGlitch | null {
  const level = state.settings?.chaosLevel ?? 1;
  if (level === 0) return null;
  const kinds = kindsForSurface(surface);
  if (!kinds.length) return null;
  const plat = platform ?? inferPlatform(key);
  for (const inc of activeIncidents(state, plat)) {
    if (!kinds.includes(inc.kind)) continue;
    const share = inc.params?.surfaceShare ?? 0.5;
    const u = unit(state.seed, inc.id, surface, key);
    if (u >= share) continue;
    const p: Platform = plat ?? (inc.platform === "all" ? "meta" : inc.platform);
    return describe(inc.kind, p, { incidentId: inc.id, surface, onceKey: `${inc.id}:${key}` }, u / share, state, inc.params?.extraDelayHours);
  }
  const bg = BACKGROUND_UI_GLITCH[level];
  if (bg > 0) {
    const u = unit(state.seed, "bg", surface, key, state.now);
    if (u < bg) {
      const kind = kinds[Math.floor(unit(state.seed, "bgkind", surface, key, state.now) * kinds.length)]!;
      return describe(kind, plat ?? "meta", { incidentId: null, surface, onceKey: `bg:${state.now}:${key}` }, u / bg, state);
    }
  }
  return null;
}

// ------------------------------------------------------------------ status page

const COMPONENTS: Record<Platform, string[]> = {
  meta: ["Ads Manager", "Marketing API", "Ads Reporting", "Ad Review", "Billing & Payments"],
  google: ["Google Ads (web interface)", "Google Ads API", "Reporting", "Ad review", "Billing"],
};

function statusPage(state: SimState, platform: Platform) {
  const act = activeIncidents(state, platform);
  const components = COMPONENTS[platform].map((name) => {
    const hits = act.filter((i) => i.component === name || (i.platform === "all" && INCIDENT_TEMPLATES[i.kind].text[platform].component === name));
    const status = hits.some((i) => i.severity === "major") ? "partial_outage" : hits.length ? "degraded_performance" : "operational";
    return { name, status, incidentIds: hits.map((i) => i.id) };
  });
  const view = (i: Incident) => ({ ...i, phase: incidentPhase(i, state.now), updates: visibleUpdates(i, state.now) });
  return {
    platform,
    name: platform === "meta" ? "Meta Business status (simulated)" : "Google Ads Status Dashboard (simulated)",
    overall: components.some((c) => c.status === "partial_outage") ? "partial_outage" : components.some((c) => c.status !== "operational") ? "degraded_performance" : "operational",
    components,
    active: act.map(view),
    recent: (state.chaos?.incidents ?? []).filter((i) => forPlatform(i, platform) && i.endsAt <= state.now).slice(-10).reverse().map(view),
    banners: activeBanners(state, platform),
  };
}

// ------------------------------------------------------------------ system

const platformEnum = z.enum(["meta", "google"]);
const incidentKind = z.enum(INCIDENT_KINDS as [IncidentKind, ...IncidentKind[]]);

export const chaosSystem: SimSystem = {
  id: "chaos",
  init(draft) {
    draft.chaos = { incidents: [] };
  },
  injectFailure,
  tick(draft, ctx, w) {
    draft.chaos ??= { incidents: [] };
    draft.chaos.incidents ??= [];
    // The clock still reads w.from here; incidents are stamped from the current hour.
    scheduleIncidents(draft, ctx, w.from);
    // Resolve appeals/reviews that are due by the end of this hour.
    const saved = draft.now;
    draft.now = w.to;
    policyTick(draft, ctx);
    draft.now = saved;
    if (w.dayStart) pruneIncidents(draft);
  },
  commands: [
    defineCommand({
      type: "chaos.incident.start",
      description:
        "Start a simulated platform incident (reporting delay, API errors, review backlog, billing hold, or a UI glitch). Used by scenarios and for practice. Incidents end automatically after durationHours.",
      schema: z.object({
        kind: incidentKind,
        platform: z.enum(["meta", "google", "all"]),
        durationHours: z.number().int().min(1).max(168).default(3),
        startsInHours: z.number().int().min(0).max(168).default(0),
        title: z.string().max(200).optional(),
        message: z.string().max(1000).optional(),
        params: z
          .object({
            errorRateMultiplier: z.number().min(1).max(100).optional(),
            reviewDelayMultiplier: z.number().min(1).max(20).optional(),
            extraDelayHours: z.number().int().min(0).max(72).optional(),
            surfaceShare: z.number().min(0).max(1).optional(),
          })
          .optional(),
      }),
      handler(draft, p, ctx) {
        draft.chaos ??= { incidents: [] };
        const inc = buildIncident(draft, ctx, {
          kind: p.kind,
          platform: p.platform,
          startsAt: addHours(draft.now, p.startsInHours),
          durationHours: p.durationHours,
          source: "manual",
          title: p.title,
          message: p.message,
          params: p.params,
        });
        draft.chaos.incidents.push(inc);
        ctx.ref(inc.id);
        return inc;
      },
    }),
    defineCommand({
      type: "chaos.incident.resolve",
      description: "Resolve a simulated incident now.",
      schema: z.object({ id: z.string() }),
      handler(draft, p) {
        const inc = draft.chaos?.incidents.find((i) => i.id === p.id) ?? fail({ code: "not_found", field: "id", message: `Incident ${p.id} not found.` });
        if (inc.endsAt <= draft.now) fail({ code: "invalid_parameter", field: "id", message: "This incident is already resolved." });
        inc.endsAt = draft.now < inc.startsAt ? inc.startsAt : draft.now;
        const resolved = inc.updates?.find((u) => u.phase === "resolved");
        inc.updates = (inc.updates ?? []).filter((u) => u.at < inc.endsAt && u.phase !== "resolved");
        inc.updates.push({ at: inc.endsAt, phase: "resolved", text: resolved?.text ?? "This issue has been resolved." });
        return inc;
      },
    }),
    defineCommand({
      type: "policy.account.requestReview",
      description:
        "Request review of a restricted Meta ad account (Account Quality) or appeal a suspended / on-hold Google Ads account. The decision arrives after a simulated delay as a notification.",
      schema: z.object({ accountId: z.string() }),
      handler(draft, p, ctx) {
        if (!draft.accounts[p.accountId]) fail({ code: "not_found", field: "accountId", message: `Ad account ${p.accountId} not found.` });
        const r = requestAccountReview(draft, p.accountId, ctx);
        if (!r.ok) fail({ code: r.code, message: r.message, title: "Can't request review" });
        ctx.ref(p.accountId);
        return r;
      },
    }),
    defineCommand({
      type: "policy.account.acknowledgeStrike",
      description:
        "Google Ads: acknowledge a policy strike after fixing the violating ads. The account hold lifts once the 3-day (strike 1) or 7-day (strike 2) minimum has passed.",
      schema: z.object({ accountId: z.string() }),
      handler(draft, p, ctx) {
        const r = acknowledgeStrike(draft, p.accountId, ctx);
        if (!r.ok) fail({ code: r.code, message: r.message });
        ctx.ref(p.accountId);
        return r;
      },
    }),
  ],
  queries: [
    defineQuery({
      name: "chaos.incidents",
      description: "Simulated platform incidents. scope 'active' (default) = live now, 'recent' = active + resolved in the last 7 days + scheduled.",
      schema: z.object({ platform: platformEnum.optional(), scope: z.enum(["active", "recent"]).default("active") }),
      handler(state, p) {
        const list = p.scope === "active" ? activeIncidents(state, p.platform) : (state.chaos?.incidents ?? []).filter((i) => forPlatform(i, p.platform));
        return list.map((i) => ({ ...i, phase: incidentPhase(i, state.now), updates: visibleUpdates(i, state.now) }));
      },
    }),
    defineQuery({
      name: "chaos.status",
      description: "Status page for a simulated platform (Meta Business status / Google Ads Status Dashboard style): component statuses, active and recent incidents, in-product banners, current transient error rate.",
      schema: z.object({ platform: platformEnum }),
      handler(state, p) {
        return { ...statusPage(state, p.platform), transientErrorRate: transientErrorRate(state, p.platform), chaosLevel: state.settings.chaosLevel };
      },
    }),
    defineQuery({
      name: "chaos.uiGlitch",
      description: "Whether a UI surface should glitch right now (deterministic). surface: table|chart|summary|columns|save|publish|action. key: stable id of the surface instance.",
      schema: z.object({ surface: z.string().min(1).max(100), key: z.string().min(1).max(300), platform: platformEnum.optional() }),
      handler(state, p) {
        return uiGlitchFor(state, p.surface, p.key, p.platform);
      },
    }),
    defineQuery({
      name: "policy.account",
      description: "Account Quality / policy standing for an ad account: status (good_standing, warning, at_risk, on_hold, restricted, suspended), strikes, hold end, active violations and pending review.",
      schema: z.object({ accountId: z.string() }),
      handler(state, p) {
        const rec = accountPolicyRecord(state, p.accountId);
        return {
          accountId: p.accountId,
          status: rec?.status ?? "good_standing",
          strikes: rec?.strikes ?? 0,
          holdUntil: rec?.holdUntil ?? null,
          strikeAcknowledged: rec?.strikeAcknowledged ?? null,
          reason: rec?.reason ?? null,
          deliveryBlocked: policyDeliveryBlocked(state, p.accountId),
          history: accountPolicyHistory(state, p.accountId),
          // falsePositive is hidden: learners only find out through an appeal.
          violations: (rec?.violations ?? []).map((v) => Object.fromEntries(Object.entries(v).filter(([k]) => k !== "falsePositive"))),
          review: rec?.review ? { requestedAt: rec.review.requestedAt, resolveAt: rec.review.resolveAt, status: rec.review.status } : null,
          canRequestReview: !!rec && ["restricted", "suspended", "on_hold"].includes(rec.status) && rec.review?.status !== "pending" && rec.reviewsDenied < (rec.platform === "meta" ? 1 : 3),
        };
      },
    }),
    defineQuery({
      name: "policy.appeals",
      description: "Ad review requests / appeals and their status. Pending appeals don't reveal the decision.",
      schema: z.object({ accountId: z.string().optional(), platform: platformEnum.optional() }),
      handler(state, p) {
        return listAppeals(state, p).map((a) => ({
          id: a.id,
          platform: a.platform,
          accountId: a.accountId,
          reviewId: a.reviewId,
          ref: a.ref,
          submittedAt: a.submittedAt,
          resolveAt: a.resolveAt,
          status: a.status,
          resolution: a.status === "resolved" ? a.resolution : null,
        }));
      },
    }),
    defineQuery({
      name: "policy.catalog",
      description: "Policies the simulated ad review checks, with real policy names, sections, explanations and links to the platform's policy pages.",
      schema: z.object({ platform: platformEnum.optional() }),
      handler(_state, p) {
        return listPolicies(p.platform);
      },
    }),
    defineQuery({
      name: "policy.preview",
      description:
        "Run the simulated ad review on ad text/creative without publishing (like Google's inline policy warnings). Deterministic; never produces false positives. Review timing reflects current review backlog.",
      schema: z.object({ ad: adReviewInputSchema }),
      handler(state, p) {
        const input = p.ad as AdReviewInput;
        const rng = createRng(hash(state.seed, "policy.preview", JSON.stringify(input)));
        return reviewAd(input, rng, { now: state.now, noFalsePositives: true, backlogMultiplier: reviewDelayMultiplier(state, input.platform) });
      },
    }),
  ],
};
