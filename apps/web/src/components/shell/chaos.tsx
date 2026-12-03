"use client";
// Chaos indicator (sim bar) and incident banners (below the sim bar).
// Incidents come from the chaos team's activeIncidents() via engine-compat (guarded).
// ui_* incidents are rendered inside platform UIs by the glitch toolkit, so banners show
// only the "announced" kinds a real platform would put in a status banner.

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Activity, X, Zap } from "lucide-react";
import type { Settings } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/components/ui/cn";
import { activeIncidentsFor, type Incident } from "./engine-compat";
import { fmtSimDateTime } from "./format";

export const CHAOS_LEVELS: Array<{ level: Settings["chaosLevel"]; name: string; blurb: string }> = [
  { level: 0, name: "Off", blurb: "Everything works every time. Good for a first walkthrough, but not how the platforms behave." },
  { level: 1, name: "Realistic", blurb: "Occasional transient errors, review delays and reporting lag at roughly real-world rates." },
  { level: 2, name: "Rough day", blurb: "Incidents happen more often: delayed data, slow reviews, flaky saves. Practice staying calm." },
  { level: 3, name: "Chaos", blurb: "Everything that can go wrong does, often. Great for drills, exhausting for daily practice." },
];

const BANNER_KINDS = new Set(["reporting_delay", "api_errors", "review_backlog", "billing_hold"]);
const PLATFORM_NAME = { meta: "Meta Ads (simulated)", google: "Google Ads (simulated)", all: "Both platforms (simulated)" } as const;

export function ChaosIndicator() {
  const { state } = useSim();
  if (!state) return null;
  const level = state.settings.chaosLevel;
  const incidents = activeIncidentsFor(state);
  const meta = CHAOS_LEVELS[level];
  return (
    <Popover
      label="Chaos and incidents"
      align="end"
      trigger={(p) => (
        <button
          type="button"
          {...p}
          aria-label={`Chaos level ${meta.name}${incidents.length ? `, ${incidents.length} active incident${incidents.length === 1 ? "" : "s"}` : ""}`}
          className="ps-focus inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12px] font-semibold text-ps-bar-ink hover:bg-ps-bar-2"
        >
          <Zap className={cn("size-3.5", level === 0 ? "text-ps-bar-ink-2" : level >= 2 ? "text-ps-warn" : "text-ps-marker")} aria-hidden="true" />
          <span className="hidden xl:inline">{meta.name}</span>
          {incidents.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded bg-ps-alert px-1 text-[10px] leading-4 text-white">
              <span className="ps-pulse size-1.5 rounded-full bg-white" aria-hidden="true" />
              {incidents.length}
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col">
          <div className="border-b border-ps-rule px-4 py-3">
            <p className="font-semibold">Chaos: {meta.name}</p>
            <p className="text-sm text-ps-ink-2">{meta.blurb}</p>
          </div>
          {incidents.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ps-ink-2">No incidents right now. Both platforms are operating normally.</p>
          ) : (
            <ul className="divide-y divide-ps-rule">
              {incidents.map((i) => (
                <li key={i.id} className="px-4 py-3">
                  <p className="text-sm font-semibold">{i.title}</p>
                  <p className="text-sm text-ps-ink-2">{i.message}</p>
                  <p className="mt-1 text-xs text-ps-ink-3">
                    {PLATFORM_NAME[i.platform]} · until {fmtSimDateTime(i.endsAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-ps-rule px-4 py-2 text-right">
            <Link href="/settings#simulation" onClick={close} className="ps-focus rounded text-sm font-medium text-ps-ink-2 hover:text-ps-ink">
              Change chaos level
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}

/** Platform-style status banners for active announced incidents. Dismissed per incident for this session. */
export function IncidentBanners() {
  const { state } = useSim();
  const [dismissed, setDismissed] = useState<string[]>([]);
  if (!state) return null;
  const list = activeIncidentsFor(state).filter((i: Incident) => BANNER_KINDS.has(i.kind) && !dismissed.includes(i.id));
  if (!list.length) return null;
  return (
    <div className="ps-surface flex flex-col">
      {list.map((i) => {
        const Icon = i.kind === "billing_hold" ? AlertTriangle : Activity;
        return (
          <div
            key={i.id}
            role="status"
            className={cn(
              "flex items-center gap-2 border-b px-3 py-1.5 text-[13px]",
              i.kind === "billing_hold" ? "border-ps-alert/30 bg-ps-alert-soft text-ps-ink" : "border-ps-warn/30 bg-ps-warn-soft text-ps-ink",
            )}
          >
            <Icon className={cn("size-4 shrink-0", i.kind === "billing_hold" ? "text-ps-alert" : "text-ps-warn")} aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate">
              <span className="font-semibold">{PLATFORM_NAME[i.platform]}: {i.title}.</span> <span className="text-ps-ink-2">{i.message}</span>
            </p>
            <button
              type="button"
              aria-label={`Dismiss: ${i.title}`}
              onClick={() => setDismissed((d) => [...d, i.id])}
              className="ps-focus rounded p-0.5 text-ps-ink-3 hover:text-ps-ink"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
