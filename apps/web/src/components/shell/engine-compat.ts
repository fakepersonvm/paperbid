// Guarded access to engine exports owned by other teams (chaos, market) that may land after
// the shell. Everything here degrades gracefully when an export is missing.
//   activeIncidentsFor(state, platform?)  -> Incident[]   (chaos team's activeIncidents)
//   uiGlitchFor(state, surface, key)      -> UiGlitch|null (chaos team's uiGlitchFor)
//   fictionalBrands()                     -> FictionalBrandTemplate[] (market team's FICTIONAL_BRANDS)
// OWNER: shell team.

import * as engine from "@paperbid/engine";
import type { Platform, SimState } from "@paperbid/engine";

export type IncidentKind =
  | "reporting_delay"
  | "api_errors"
  | "review_backlog"
  | "billing_hold"
  | "ui_stale_data"
  | "ui_spinner_hang"
  | "ui_columns_reset"
  | "ui_blank_table"
  | "ui_toast_error";

/** Mirrors packages/engine/src/chaos/types.ts Incident. */
export interface Incident {
  id: string;
  kind: IncidentKind | string;
  platform: Platform | "all";
  startsAt: string;
  endsAt: string;
  title: string;
  message: string;
}

/** A UI glitch that a surface should render right now. */
export interface UiGlitch {
  kind: IncidentKind | string;
  incident: Incident | null;
  /** Stable per (incident, surface, key) number in [0,1) for deterministic variation. */
  roll: number;
  title?: string;
  message?: string;
  [k: string]: unknown;
}

const mod = engine as unknown as Record<string, unknown>;
const fn = <T extends (...a: never[]) => unknown>(name: string): T | null => (typeof mod[name] === "function" ? (mod[name] as T) : null);

function rawIncidents(state: SimState): Incident[] {
  const list = (state.chaos as { incidents?: unknown } | undefined)?.incidents;
  return Array.isArray(list) ? (list as Incident[]) : [];
}

/** Incidents active at the sim clock, optionally for one platform (includes "all"). */
export function activeIncidentsFor(state: SimState | null | undefined, platform?: Platform): Incident[] {
  if (!state) return [];
  const real = fn<(s: SimState, p?: Platform) => unknown>("activeIncidents");
  if (real) {
    try {
      const r = real(state, platform);
      if (Array.isArray(r)) return r as Incident[];
    } catch {
      /* fall through to the local filter */
    }
  }
  const now = state.now;
  return rawIncidents(state).filter(
    (i) => i.startsAt <= now && now < i.endsAt && (!platform || i.platform === "all" || i.platform === platform),
  );
}

/** Tiny deterministic hash (FNV-1a) so glitches don't flicker between renders. */
export function stableRoll(...parts: string[]): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x1_0000_0000;
}

/** Which surfaces each ui_* incident affects when the chaos team's uiGlitchFor is missing. */
const FALLBACK_SURFACE_KINDS: Record<string, IncidentKind[]> = {
  table: ["ui_stale_data", "ui_blank_table", "ui_columns_reset"],
  report: ["ui_stale_data", "ui_blank_table"],
  publish: ["ui_spinner_hang", "ui_toast_error"],
  save: ["ui_spinner_hang", "ui_toast_error"],
  action: ["ui_toast_error", "ui_spinner_hang"],
  columns: ["ui_columns_reset"],
};

/**
 * The UI glitch (if any) a surface should show. `surface` is "<platform>.<area>" like
 * "meta.campaigns.table" or "google.publish"; the last segment selects kinds in the fallback.
 */
export function uiGlitchFor(state: SimState | null | undefined, surface: string, key = ""): UiGlitch | null {
  if (!state || state.settings.chaosLevel === 0) return null;
  const real = fn<(s: SimState, surface: string, key?: string) => unknown>("uiGlitchFor");
  if (real) {
    try {
      const r = real(state, surface, key) as Partial<UiGlitch> | null | undefined;
      if (!r) return null;
      const incident = (r.incident as Incident | undefined) ?? null;
      return { ...r, kind: String(r.kind ?? incident?.kind ?? "ui_toast_error"), incident, roll: r.roll ?? stableRoll(incident?.id ?? "", surface, key) };
    } catch {
      return null;
    }
  }
  const platform = surface.split(".")[0];
  const p = platform === "meta" || platform === "google" ? platform : undefined;
  const area = surface.split(".").at(-1) ?? "";
  const kinds = FALLBACK_SURFACE_KINDS[area] ?? (Object.values(FALLBACK_SURFACE_KINDS).flat() as IncidentKind[]);
  // Not every surface glitches during an incident: a stable ~60% of (surface, key) pairs do.
  const hit = activeIncidentsFor(state, p).find((i) => (kinds as string[]).includes(i.kind) && stableRoll(i.id, surface, key, "hit") < 0.6);
  if (!hit) return null;
  return { kind: hit.kind, incident: hit, roll: stableRoll(hit.id, surface, key), title: hit.title, message: hit.message };
}

/** Shape the shell relies on from the market team's FICTIONAL_BRANDS (extra fields are fine). */
export interface FictionalBrandTemplate {
  id: string;
  name: string;
  vertical: string;
  description: string;
  website?: string;
  aov?: number;
  tagline?: string;
  difficulty?: string;
  [k: string]: unknown;
}

export function fictionalBrands(): FictionalBrandTemplate[] {
  const list = mod.FICTIONAL_BRANDS;
  if (!Array.isArray(list)) return [];
  return (list as Array<Record<string, unknown>>)
    .filter((b) => b && typeof b === "object")
    .map((b) => ({
      ...b,
      id: String(b.id ?? b.templateId ?? b.name),
      name: String(b.name ?? b.id),
      vertical: String(b.vertical ?? ""),
      description: String(b.description ?? b.tagline ?? ""),
    }));
}
