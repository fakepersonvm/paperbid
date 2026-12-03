"use client";
/**
 * Glitch toolkit: realistic platform glitches for simulated UIs. OWNER: shell team.
 *
 * Real ad platforms misbehave: tables show numbers that are hours old until you refresh, a
 * Publish spinner hangs, a column preset silently resets, a table renders empty, or a
 * "Something went wrong" toast appears even though the change saved. The chaos system
 * schedules ui_* incidents (packages/engine/src/chaos/types.ts); these helpers decide, per
 * surface, whether to act them out. Everything is deterministic per (incident, surface, key)
 * and respects Settings > chaos level (0 = never). Resolving (refresh/reload/retry) clears a
 * glitch for that surface until the next incident.
 *
 * Surfaces are "<platform>.<area>[.<part>]"; the last segment hints which kinds apply:
 *   table | report | columns | publish | save | action
 *   e.g. "meta.campaigns.table", "google.keywords.table", "meta.publish", "google.campaign.save"
 *
 * Usage
 *   import { useGlitch, useStaleValue, StaleData, useBlankTable, useColumnsReset,
 *            useHangingAction, HangingSpinner, glitchToast, useGlitchToast } from "@/components/glitch";
 *
 *   // Any glitch for a surface
 *   const g = useGlitch("meta.campaigns.table", accountId);   // g.glitch, g.kind, g.active, g.resolve()
 *
 *   // Stale numbers until refresh (ui_stale_data)
 *   const { value: rows, stale, refresh } = useStaleValue(liveRows, "meta.campaigns.table", accountId);
 *   <button onClick={refresh}>Refresh</button>
 *   // or render-prop: <StaleData value={liveRows} surface="google.campaigns.table">{(rows, s) => …}</StaleData>
 *
 *   // Empty table until reload (ui_blank_table)
 *   const { blank, reload } = useBlankTable("google.keywords.table");
 *   rows = blank ? [] : rows;
 *
 *   // Column preset resets to default once per incident (ui_columns_reset)
 *   useColumnsReset("meta.campaigns.columns", () => setPreset("performance"));
 *
 *   // Hanging Publish/Save spinner (ui_spinner_hang): runs fn after a long wait, or asks to retry
 *   const pub = useHangingAction("meta.publish");
 *   <button onClick={() => pub.run(() => dispatch({...}))}>Publish</button>
 *   <HangingSpinner state={pub} label="Publishing" />
 *
 *   // Toast: shows a generic error toast instead of the success toast during ui_toast_error
 *   const showToast = useGlitchToast("google.campaign.save");
 *   showToast({ title: "Campaign saved", variant: "success" });
 *   // or outside hooks: glitchToast(state, "meta.ad.save", { title: "Ad published" })
 */

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { SimState } from "@paperbid/engine";
import { useSimState } from "@/lib/sim/provider";
import { toast, type ToastInput } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { uiGlitchFor, type UiGlitch } from "@/components/shell/engine-compat";

export type { UiGlitch } from "@/components/shell/engine-compat";

// ---- resolved glitches (per browser session) -------------------------------------------

const resolved = new Set<string>();
let version = 0;
const subs = new Set<() => void>();
const resolvedKey = (g: UiGlitch, surface: string, key: string) => `${g.incident?.id ?? g.kind}|${surface}|${key}`;
function markResolved(k: string) {
  resolved.add(k);
  version++;
  subs.forEach((s) => s());
}
const useResolvedVersion = () =>
  useSyncExternalStore(
    (l) => {
      subs.add(l);
      return () => subs.delete(l);
    },
    () => version,
    () => 0,
  );

// ---- core hook -------------------------------------------------------------------------

export interface GlitchHandle {
  glitch: UiGlitch | null;
  kind: string | null;
  active: boolean;
  /** Clear this glitch for this surface (user refreshed / reloaded / retried). */
  resolve: () => void;
}

function glitchOf(state: SimState | null, surface: string, key: string, kinds?: string[]): UiGlitch | null {
  const g = uiGlitchFor(state, surface, key);
  if (!g) return null;
  if (kinds && !kinds.includes(g.kind)) return null;
  if (resolved.has(resolvedKey(g, surface, key))) return null;
  return g;
}

/** The active UI glitch for a surface, or null. Optionally restrict to some kinds. */
export function useGlitch(surface: string, key = "", kinds?: string[]): GlitchHandle {
  const state = useSimState();
  useResolvedVersion();
  const glitch = glitchOf(state, surface, key, kinds);
  const resolve = useCallback(() => {
    if (glitch) markResolved(resolvedKey(glitch, surface, key));
  }, [glitch, surface, key]);
  return { glitch, kind: glitch?.kind ?? null, active: !!glitch, resolve };
}

// ---- ui_stale_data ---------------------------------------------------------------------

/** Returns the last value seen before a ui_stale_data glitch began, until refresh(). */
export function useStaleValue<T>(value: T, surface: string, key = ""): { value: T; stale: boolean; refresh: () => void } {
  const g = useGlitch(surface, key, ["ui_stale_data"]);
  const [snapshot, setSnapshot] = useState(value);
  if (!g.active && snapshot !== value) setSnapshot(value);
  return { value: g.active ? snapshot : value, stale: g.active, refresh: g.resolve };
}

export function StaleData<T>({
  value,
  surface,
  glitchKey = "",
  children,
}: {
  value: T;
  surface: string;
  glitchKey?: string;
  children: (value: T, s: { stale: boolean; refresh: () => void }) => ReactNode;
}) {
  const s = useStaleValue(value, surface, glitchKey);
  return <>{children(s.value, { stale: s.stale, refresh: s.refresh })}</>;
}

// ---- ui_blank_table / ui_columns_reset -------------------------------------------------

export function useBlankTable(surface: string, key = ""): { blank: boolean; reload: () => void } {
  const g = useGlitch(surface, key, ["ui_blank_table"]);
  return { blank: g.active, reload: g.resolve };
}

/** Calls onReset once per ui_columns_reset incident for this surface. */
export function useColumnsReset(surface: string, onReset: () => void, key = "") {
  const g = useGlitch(surface, key, ["ui_columns_reset"]);
  const { resolve } = g;
  const id = g.glitch ? resolvedKey(g.glitch, surface, key) : null;
  useEffect(() => {
    if (!id) return;
    onReset();
    resolve();
    // onReset intentionally excluded: fire once per incident, not per render.
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---- ui_spinner_hang -------------------------------------------------------------------

export interface HangingActionState {
  /** True while the action is running (including a simulated hang). */
  pending: boolean;
  /** True once the wait is long enough that a real UI would say "taking longer than usual". */
  slow: boolean;
  /** True when the hang ended with "Something went wrong. Try again" (nothing was saved). */
  needsRetry: boolean;
  run: <R>(fn: () => Promise<R> | R) => Promise<R | undefined>;
  retry: () => void;
  dismiss: () => void;
}

/**
 * Wrap a save/publish. During ui_spinner_hang the spinner waits 6–20s (wall clock), then
 * either runs the action or (about 1 in 3) fails with a retry prompt without running it.
 */
export function useHangingAction(surface: string, key = ""): HangingActionState {
  const g = useGlitch(surface, key, ["ui_spinner_hang"]);
  const [pending, setPending] = useState(false);
  const [slow, setSlow] = useState(false);
  const [retryFn, setRetryFn] = useState<null | (() => void)>(null);

  const run = useCallback(
    async <R,>(fn: () => Promise<R> | R): Promise<R | undefined> => {
      setRetryFn(null);
      setPending(true);
      setSlow(false);
      try {
        if (g.glitch) {
          const roll = g.glitch.roll;
          const wait = 6000 + Math.round(roll * 14000);
          const slowTimer = setTimeout(() => setSlow(true), 4000);
          await new Promise((r) => setTimeout(r, wait));
          clearTimeout(slowTimer);
          g.resolve();
          if (roll < 0.35) {
            setRetryFn(() => () => void run(fn));
            return undefined;
          }
        }
        return await fn();
      } finally {
        setPending(false);
        setSlow(false);
      }
    },
    [g],
  );

  return {
    pending,
    slow,
    needsRetry: !!retryFn,
    run,
    retry: () => retryFn?.(),
    dismiss: () => setRetryFn(null),
  };
}

/** Inline status for a useHangingAction. Renders nothing when idle. */
export function HangingSpinner({ state, label = "Saving", className }: { state: HangingActionState; label?: string; className?: string }) {
  if (state.needsRetry)
    return (
      <div role="alert" className={cn("inline-flex flex-wrap items-center gap-2 text-sm", className)}>
        <span>Something went wrong. Please try again.</span>
        <button type="button" onClick={state.retry} className="font-semibold underline underline-offset-2">
          Try again
        </button>
      </div>
    );
  if (!state.pending) return null;
  return (
    <div className={cn("inline-flex items-center gap-2 text-sm", className)} aria-live="polite">
      <Spinner label={label} />
      <span>
        {label}…{state.slow && " This is taking longer than usual."}
      </span>
    </div>
  );
}

// ---- ui_toast_error --------------------------------------------------------------------

/**
 * With coaching on, chaos-made errors carry a short tag so a beginner can tell the simulator did it on
 * purpose. Empty when coaching is off (then the copy matches the platform exactly).
 */
export function simulatedGlitchNote(state: Pick<SimState, "settings"> | null | undefined): string {
  return state?.settings.coaching ? " [Simulated glitch: Paperbid's Realistic mode did this on purpose. Change it in Settings > Simulation.]" : "";
}

function genericErrorToast(surface: string, state?: SimState | null): ToastInput {
  const platform = surface.split(".")[0];
  const note = simulatedGlitchNote(state);
  // Generic error copy as the platforms show it (verified 2026-11 in live UIs).
  if (platform === "google") return { title: "An error occurred", description: `Something went wrong. Please try again later.${note}`, variant: "error" };
  return {
    title: "Something went wrong",
    description: `We're working on getting this fixed as soon as we can. You may be able to try again.${note}`,
    variant: "error",
  };
}

/**
 * Show `success` normally, or the platform's generic error toast if a ui_toast_error glitch is
 * active for the surface (the action still succeeded; learners should check before redoing it).
 * Returns true when the glitch toast was shown.
 */
export function glitchToast(state: SimState | null, surface: string, success?: ToastInput, key = ""): boolean {
  const g = glitchOf(state, surface, key, ["ui_toast_error"]);
  if (g) {
    toast(genericErrorToast(surface, state));
    markResolved(resolvedKey(g, surface, key));
    return true;
  }
  if (success) toast(success);
  return false;
}

export function useGlitchToast(surface: string, key = "") {
  const state = useSimState();
  return useCallback((success?: ToastInput) => glitchToast(state, surface, success, key), [state, surface, key]);
}
