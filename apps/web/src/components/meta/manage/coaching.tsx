"use client";
// Paperbid coaching tips (Settings > coaching). Small, dismissable, clearly marked as Paperbid (not
// part of the Meta UI), and they never change the learner's setup. OWNER: meta ui-manage.

import { useSyncExternalStore } from "react";
import { GraduationCap, X } from "lucide-react";
import { useSimSelector, useSimState } from "@/lib/sim/provider";
import { reviewCoachingFor } from "@/lib/meta/manage/review";

const KEY = "paperbid:meta:coaching-dismissed";
const subs = new Set<() => void>();
let cache: string | null = null;

function read(): string {
  try {
    cache ??= localStorage.getItem(KEY) ?? "[]";
  } catch {
    cache = "[]";
  }
  return cache;
}
function dismiss(id: string) {
  const list = JSON.parse(read()) as string[];
  if (!list.includes(id)) list.push(id);
  cache = JSON.stringify(list);
  try {
    localStorage.setItem(KEY, cache);
  } catch {
    /* private mode */
  }
  subs.forEach((s) => s());
}

export function useCoachingOn(): boolean {
  return useSimSelector((s) => s.settings.coaching) ?? false;
}

export function CoachTip({ id, title, children, className }: { id: string; title: string; children: React.ReactNode; className?: string }) {
  const on = useCoachingOn();
  const dismissed = useSyncExternalStore(
    (l) => {
      subs.add(l);
      return () => subs.delete(l);
    },
    () => (JSON.parse(read()) as string[]).includes(id),
    () => true,
  );
  if (!on || dismissed) return null;
  return (
    <aside aria-label="Paperbid tip" className={`ps-surface flex items-start gap-2 rounded-lg border border-dashed border-ps-money/50 bg-ps-money-soft px-3 py-2 text-[13px] text-ps-ink ${className ?? ""}`}>
      <GraduationCap className="mt-0.5 size-4 shrink-0 text-ps-money" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          <span className="mr-1.5 rounded bg-ps-money px-1 py-px text-[10px] font-bold tracking-wide text-ps-money-ink uppercase">Paperbid tip</span>
          {title}
        </p>
        <div className="mt-0.5 text-ps-ink-2">{children}</div>
      </div>
      <button type="button" onClick={() => dismiss(id)} aria-label="Dismiss tip" className="ps-focus rounded p-0.5 text-ps-ink-3 hover:text-ps-ink">
        <X className="size-4" />
      </button>
    </aside>
  );
}

/**
 * Coaching for a rejected ad whose rejection the engine flags as a review mistake (the policy
 * finding's coachingHint). Renders nothing unless Settings > coaching is on and a hint exists.
 */
export function ReviewCoachTip({ adId, className }: { adId: string; className?: string }) {
  const state = useSimState();
  const coaching = state ? reviewCoachingFor(state, adId) : null;
  if (!coaching) return null;
  return (
    <CoachTip id={coaching.id} title="About this rejection" className={className}>
      {coaching.hint}
    </CoachTip>
  );
}
