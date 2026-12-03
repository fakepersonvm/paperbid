"use client";
// OWNER: scenarios team. Shared bits for the Learn surfaces: formatting, badges, the start flow and
// the per-browser record of finished scenarios.

import { useCallback, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { Difficulty, Platform, ScenarioGrade, ScenarioStatus, ValueFormat } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";

export function fmtValue(v: number | null | undefined, f: ValueFormat): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  switch (f) {
    case "money":
      return v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 });
    case "int":
      return Math.round(v).toLocaleString("en-US");
    case "decimal":
      return v.toLocaleString("en-US", { maximumFractionDigits: 1 });
    case "percent":
      return `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
    case "ratio":
      return `${v.toFixed(2)}x`;
  }
}

/** "at least 50 purchases", "at most $45.00". The unit is only added to plain counts. */
export const goalTargetText = (g: { op: ">=" | "<="; target: number; format: ValueFormat; unit?: string | null }) =>
  `${g.op === ">=" ? "at least" : "at most"} ${fmtValue(g.target, g.format)}${g.unit && (g.format === "int" || g.format === "decimal") ? ` ${g.unit}` : ""}`;

export const PLATFORM_NAME: Record<Platform, string> = { meta: "Meta Ads", google: "Google Ads" };

export function PlatformBadges({ platforms }: { platforms: Platform[] }) {
  return (
    <>
      {platforms.map((p) => (
        <Badge key={p} tone="outline">
          <span aria-hidden="true" className={p === "meta" ? "size-1.5 rounded-full bg-ps-focus" : "size-1.5 rounded-full bg-ps-money"} />
          {PLATFORM_NAME[p]}
        </Badge>
      ))}
    </>
  );
}

const DIFFICULTY: Record<Difficulty, { label: string; tone: BadgeTone }> = {
  beginner: { label: "Beginner", tone: "money" },
  intermediate: { label: "Intermediate", tone: "warn" },
  advanced: { label: "Advanced", tone: "alert" },
};

export function DifficultyBadge({ difficulty }: { difficulty: Difficulty }) {
  const d = DIFFICULTY[difficulty];
  return <Badge tone={d.tone}>{d.label}</Badge>;
}

export const difficultyLabel = (d: Difficulty) => DIFFICULTY[d].label;

export function letterTone(letter: ScenarioGrade["letter"]): BadgeTone {
  return letter === "A" || letter === "B" ? "money" : letter === "C" ? "warn" : "alert";
}

/** Where the learner should go first for a scenario. */
export function startHref(status: Pick<ScenarioStatus, "startHere" | "platforms"> | null): string {
  if (status?.startHere?.href) return status.startHere.href;
  return status?.platforms[0] === "google" ? "/google" : "/meta";
}

// ---------------------------------------------------------------------------------------------
// localStorage-backed values (per-browser conveniences; always optional)
// ---------------------------------------------------------------------------------------------

const LOCAL_EVENT = "paperbid:local";

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LOCAL_EVENT));
}

function subscribeLocal(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(LOCAL_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(LOCAL_EVENT, cb);
  };
}

/** A localStorage string that re-renders on change (null on the server or when storage is blocked). */
export function useLocalString(key: string): string | null {
  return useSyncExternalStore(subscribeLocal, () => readLocal(key), () => null);
}

// ---------------------------------------------------------------------------------------------
// Finished results (this browser only; each scenario runs in its own workspace)
// ---------------------------------------------------------------------------------------------

const RESULTS_KEY = "paperbid:learn:results";
export interface SavedResult {
  overall: number;
  letter: ScenarioGrade["letter"];
  passed: boolean;
  at: string;
  workspaceId: string;
}

function parseResults(raw: string | null): Record<string, SavedResult> {
  try {
    return raw ? (JSON.parse(raw) as Record<string, SavedResult>) : {};
  } catch {
    return {};
  }
}

/** Best result per scenario in this browser. */
export function useSavedResults(): Record<string, SavedResult> {
  const raw = useLocalString(RESULTS_KEY);
  return parseResults(raw);
}

export function saveResult(scenarioId: string, r: SavedResult) {
  const all = parseResults(readLocal(RESULTS_KEY));
  const prev = all[scenarioId];
  if (prev && prev.workspaceId !== r.workspaceId && r.overall < prev.overall) return;
  if (prev && prev.overall === r.overall && prev.workspaceId === r.workspaceId) return;
  all[scenarioId] = r;
  writeLocal(RESULTS_KEY, JSON.stringify(all));
}

// ---------------------------------------------------------------------------------------------
// Runs in progress (this browser only): which workspace holds an active run, and how far along it is,
// so the library can show "In progress · day 5 of 14" and Resume from any workspace.
// ---------------------------------------------------------------------------------------------

const PROGRESS_KEY = "paperbid:learn:progress";
export interface SavedProgress {
  workspaceId: string;
  dayNumber: number;
  timeLimitDays: number | null;
  href: string;
}

function parseProgress(raw: string | null): Record<string, SavedProgress> {
  try {
    return raw ? (JSON.parse(raw) as Record<string, SavedProgress>) : {};
  } catch {
    return {};
  }
}

export function useSavedProgress(): Record<string, SavedProgress> {
  return parseProgress(useLocalString(PROGRESS_KEY));
}

/** Record (or clear, when the run has ended) the current workspace's scenario progress. No-op when unchanged. */
export function recordProgress(workspaceId: string, status: Pick<ScenarioStatus, "scenarioId" | "status" | "sandbox" | "dayNumber" | "timeLimitDays" | "startHere" | "platforms"> | null) {
  const all = parseProgress(readLocal(PROGRESS_KEY));
  let changed = false;
  // A workspace holds at most one run: drop entries for this workspace that no longer match.
  for (const [id, p] of Object.entries(all)) {
    if (p.workspaceId === workspaceId && (!status || status.sandbox || status.status !== "active" || status.scenarioId !== id)) {
      delete all[id];
      changed = true;
    }
  }
  if (status && !status.sandbox && status.status === "active") {
    const next: SavedProgress = { workspaceId, dayNumber: status.dayNumber, timeLimitDays: status.timeLimitDays, href: startHref(status) };
    const prev = all[status.scenarioId];
    if (!prev || prev.workspaceId !== next.workspaceId || prev.dayNumber !== next.dayNumber || prev.href !== next.href) {
      all[status.scenarioId] = next;
      changed = true;
    }
  }
  if (changed) writeLocal(PROGRESS_KEY, JSON.stringify(all));
}

export function forgetProgress(scenarioId: string) {
  const all = parseProgress(readLocal(PROGRESS_KEY));
  if (!all[scenarioId]) return;
  delete all[scenarioId];
  writeLocal(PROGRESS_KEY, JSON.stringify(all));
}

// ---------------------------------------------------------------------------------------------
// Start flow
// ---------------------------------------------------------------------------------------------

/**
 * Start a scenario. Scenarios build their own world, so they run in a fresh workspace unless the
 * current one is empty. The learner's sandbox workspace is never touched.
 */
export function useStartScenario() {
  const { client, state } = useSim();
  const router = useRouter();
  const [starting, setStarting] = useState<string | null>(null);
  const start = useCallback(
    async (scenarioId: string, title: string, goTo: string) => {
      setStarting(scenarioId);
      try {
        const empty = state && Object.keys(state.accounts).length === 0 && !state.scenario && state.log.length === 0;
        if (!empty) await client.createWorkspace({ name: `Scenario: ${title}` });
        const r = await client.dispatch<{ deadline: string }>({ type: "scenario.start", payload: { scenarioId } });
        if (!r.ok) {
          toast({ title: r.error?.title ?? "Couldn't start the scenario", description: r.error?.message, variant: "error" });
          return;
        }
        toast({ title: `Scenario started: ${title}`, description: "The scenario panel in the corner tracks your goals and the days left." });
        router.push(goTo);
      } catch (e) {
        toast({ title: "Couldn't start the scenario", description: (e as Error).message, variant: "error" });
      } finally {
        setStarting(null);
      }
    },
    [client, state, router],
  );
  return { start, starting };
}
