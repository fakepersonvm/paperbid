"use client";
// Sim clock + fast-forward: +1 hour, +1 day, +1 week, run to date, and auto-play
// (1 sim hour per real second). Long jumps run day by day inside the sim client (engine
// advanceIter with event-loop yields), so the page stays responsive, the bar shows progress for
// any fast-forward (including ones started by other pages) and Stop ends it after the current day.

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, FastForward, Pause, Play, Square } from "lucide-react";
import type { SimState } from "@paperbid/engine";
import { useClientStatus, useSim } from "@/lib/sim/provider";
import { toast } from "@/components/ui/toast";
import { Popover } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { fmtMoney, fmtSimDate, fmtSimTime, simDayNumber } from "./format";

const MAX_RUN_DAYS = 365;

function totalSpent(s: SimState | null) {
  if (!s) return 0;
  return Object.values(s.accounts).reduce((a, x) => a + x.amountSpent, 0);
}

export function ClockControls({ compact }: { compact?: boolean }) {
  const { state, client } = useSim();
  const { advancing } = useClientStatus();
  const [playing, setPlaying] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const [stoppable, setStoppable] = useState(false);
  const inFlight = useRef(false);
  const [flash, setFlash] = useState(0);
  const stateRef = useRef<SimState | null>(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const run = useCallback(
    async (hours: number, { quiet = false }: { quiet?: boolean } = {}) => {
      if (inFlight.current || hours <= 0) return;
      inFlight.current = true;
      const ctl = new AbortController();
      abort.current = ctl;
      setStoppable(true);
      const before = totalSpent(stateRef.current);
      const startNow = stateRef.current?.now;
      try {
        const last = await client.advance(hours, { signal: ctl.signal });
        const done = startNow ? Math.round((new Date(last.now).getTime() - new Date(startNow).getTime()) / 3_600_000) : hours;
        if (!quiet) setFlash((f) => f + 1);
        if (!quiet && done >= 24) {
          const spent = totalSpent(last) - before;
          const days = Math.round(done / 24);
          toast({
            title: `${ctl.signal.aborted ? "Stopped after" : "Fast-forwarded"} ${days} day${days === 1 ? "" : "s"}`,
            description:
              spent > 0.004
                ? `${fmtMoney(spent)} of paper money spent since ${startNow ? fmtSimDate(startNow) : "then"}.`
                : "No paper money was spent. Campaigns need to be active and approved to deliver.",
            variant: "success",
          });
        }
      } catch (e) {
        toast({ title: "Couldn't advance the clock", description: (e as Error).message, variant: "error" });
        setPlaying(false);
      } finally {
        inFlight.current = false;
        abort.current = null;
        setStoppable(false);
      }
    },
    [client],
  );

  // Show the bar for multi-day jumps (short ones finish before it would paint).
  const busy = advancing && advancing.hoursTotal > 24 ? { done: advancing.hoursDone, total: advancing.hoursTotal } : null;

  // Auto-play: 1 sim hour per real second.
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      if (!inFlight.current) void run(1, { quiet: true });
    }, 1000);
    return () => clearInterval(t);
  }, [playing, run]);

  if (!state) {
    return <div className="h-7 w-48 animate-pulse rounded-md bg-ps-bar-2" aria-hidden="true" />;
  }

  const day = simDayNumber(state.startedAt, state.now);
  // Before any ad account exists, moving the clock only burns sim days (and shifts "Day N" and
  // date ranges) for nothing, so the controls wait for onboarding.
  const noAccounts = Object.keys(state.accounts).length === 0;
  const disabled = !!advancing || noAccounts;
  const why = (label: string) => (noAccounts ? "Create ad accounts first" : label);

  return (
    <div className="flex items-center gap-1" role="group" aria-label="Sim clock">
      <div
        key={flash}
        className={cn("ps-tnum flex flex-col items-start gap-0.5 whitespace-nowrap rounded-md px-1 py-1 leading-none text-ps-bar-ink sm:flex-row sm:items-baseline sm:gap-1.5 sm:px-2", flash > 0 && "ps-ticked")}
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="sr-only">Sim time:</span>
        <span className="text-[11px] font-semibold sm:text-[13px]">
          {/* On phones the date and time stack on two lines. The weekday and "UTC" only show on wide screens so the bar fits phones and tablets (768-1279px). */}
          <span className="xl:hidden">{fmtSimDate(state.now, { month: "short", day: "numeric" })}</span>
          <span className="hidden xl:inline">{fmtSimDate(state.now)}</span>
        </span>
        <span className="text-[11px] text-ps-marker sm:text-[13px]">
          <span className="xl:hidden">{fmtSimTime(state.now).replace(/\s*UTC$/, "")}</span>
          <span className="hidden xl:inline">{fmtSimTime(state.now)}</span>
        </span>
        {!compact && <span className="hidden text-[11px] text-ps-bar-ink-2 xl:inline">Day {day}</span>}
      </div>

      {busy ? (
        <div className="flex items-center gap-2 pl-1">
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-ps-bar-2" role="progressbar" aria-label="Fast-forwarding" aria-valuemin={0} aria-valuemax={busy.total} aria-valuenow={busy.done}>
            <div className="h-full bg-ps-marker transition-[width]" style={{ width: `${(busy.done / busy.total) * 100}%` }} />
          </div>
          <span className="ps-tnum hidden text-[11px] text-ps-bar-ink-2 md:inline">
            Day {Math.min(Math.ceil(busy.total / 24), Math.floor(busy.done / 24) + 1)} of {Math.ceil(busy.total / 24)}
          </span>
          {stoppable && (
            <Button variant="bar" size="xs" onClick={() => abort.current?.abort()} icon={<Square className="size-3" aria-hidden="true" />}>
              Stop
            </Button>
          )}
        </div>
      ) : (
        <>
          <Tooltip content={why(playing ? "Pause auto-play" : "Auto-play: 1 sim hour every second")}>
            <button
              type="button"
              disabled={noAccounts && !playing}
              onClick={() => setPlaying((p) => !p)}
              aria-pressed={playing}
              aria-label={playing ? "Pause auto-play" : "Start auto-play"}
              className={cn(
                "ps-focus inline-flex size-7 items-center justify-center rounded-md transition-colors disabled:opacity-40",
                playing ? "bg-ps-marker text-ps-marker-ink" : "text-ps-bar-ink hover:bg-ps-bar-2",
              )}
            >
              {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
            </button>
          </Tooltip>
          {/* +1h / +1d / +1w: in the bar from 1024px; below that they're in the fast-forward panel. */}
          <div className="hidden items-center lg:flex">
            {(
              [
                [1, "+1h", "Advance 1 hour"],
                [24, "+1d", "Advance 1 day"],
                [168, "+1w", "Advance 1 week"],
              ] as const
            ).map(([h, label, desc]) => (
              <Tooltip key={h} content={why(desc)}>
                <button
                  type="button"
                  disabled={disabled || playing}
                  onClick={() => void run(h)}
                  aria-label={desc}
                  className="ps-focus ps-tnum h-7 rounded-md px-1.5 text-[12px] font-semibold text-ps-bar-ink hover:bg-ps-bar-2 disabled:opacity-40"
                >
                  {label}
                </button>
              </Tooltip>
            ))}
          </div>
          <RunToDate now={state.now} disabled={disabled || playing} disabledReason={noAccounts ? "Create ad accounts first" : undefined} onRun={(h) => void run(h)} />
        </>
      )}
    </div>
  );
}

function RunToDate({ now, disabled, disabledReason, onRun }: { now: string; disabled: boolean; disabledReason?: string; onRun: (hours: number) => void }) {
  const today = now.slice(0, 10);
  const hour = Number(now.slice(11, 13));
  const minDate = new Date(new Date(today + "T00:00:00Z").getTime() + 86_400_000).toISOString().slice(0, 10);
  const maxDate = new Date(new Date(today + "T00:00:00Z").getTime() + MAX_RUN_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [date, setDate] = useState(minDate);
  const [atHour, setAtHour] = useState(hour);
  // Keep the default fresh: after +1h/+1d/+1w the stored date can fall to or behind today,
  // which would open the popover on "Pick a time after now". Adjust during render (React's
  // "derive state from props" pattern) so it never shows stale.
  const [seenNow, setSeenNow] = useState(now);
  if (seenNow !== now) {
    setSeenNow(now);
    if (date < minDate) {
      setDate(minDate);
      setAtHour(hour);
    }
  }
  const target = new Date(`${date}T${String(atHour).padStart(2, "0")}:00:00.000Z`).getTime();
  const hours = Number.isFinite(target) ? Math.round((target - new Date(now).getTime()) / 3_600_000) : 0;
  const valid = hours > 0 && hours <= MAX_RUN_DAYS * 24;

  return (
    <Popover
      label="Run to date"
      align="end"
      trigger={(p) => (
        <Tooltip content={disabledReason ?? "Run to a date"}>
          <button
            type="button"
            {...p}
            disabled={disabled}
            aria-label="Run to date"
            className="ps-focus inline-flex size-7 items-center justify-center rounded-md text-ps-bar-ink hover:bg-ps-bar-2 disabled:opacity-40"
          >
            <CalendarClock className="size-3.5" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    >
      {(close) => (
        <form
          className="flex flex-col gap-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            close();
            onRun(hours);
          }}
        >
          <div>
            <p className="font-semibold">Fast-forward</p>
            <p className="text-sm text-ps-ink-2">Jump ahead and let your campaigns run. Time only moves forward.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 lg:hidden">
            {(
              [
                [1, "+1 hour"],
                [24, "+1 day"],
                [168, "+1 week"],
                [720, "+30 days"],
              ] as const
            ).map(([h, l]) => (
              <Button
                key={h}
                size="sm"
                onClick={() => {
                  close();
                  onRun(h);
                }}
              >
                {l}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Run until
              <input
                type="date"
                value={date}
                min={minDate}
                max={maxDate}
                onChange={(e) => setDate(e.target.value)}
                className="ps-focus h-9 rounded-md border border-ps-rule-strong bg-ps-card px-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Time (UTC)
              <select
                value={atHour}
                onChange={(e) => setAtHour(Number(e.target.value))}
                className="ps-focus h-9 rounded-md border border-ps-rule-strong bg-ps-card px-2 text-sm"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {new Date(Date.UTC(2026, 0, 1, h)).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "UTC" })}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="ps-tnum text-xs text-ps-ink-3">
            {valid ? `${Math.floor(hours / 24)} days, ${hours % 24} hours of simulated delivery.` : `Pick a time after now (up to ${MAX_RUN_DAYS} days ahead).`}
          </p>
          <Button type="submit" variant="primary" size="sm" disabled={!valid} icon={<FastForward className="size-4" aria-hidden="true" />}>
            Run to {valid ? fmtSimDate(new Date(target).toISOString()) : "date"}
          </Button>
        </form>
      )}
    </Popover>
  );
}
