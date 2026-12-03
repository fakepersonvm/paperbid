"use client";
// OWNER: scenarios team. The in-scenario HUD: a corner panel that follows the learner through the
// Meta and Google UIs with goal progress, sim days left, hints and Submit. Mounted by the sim bar.

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, Clock, FileText, GraduationCap, Lightbulb, Send, Trophy } from "lucide-react";
import { useSim } from "@/lib/sim/provider";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/components/ui/cn";
import { toast } from "@/components/ui/toast";
import { fmtValue, goalTargetText, recordProgress, useLocalString, writeLocal } from "./shared";
import type { GoalProgress, ScenarioStatus } from "@paperbid/engine";

const OPEN_KEY = (ws: string) => `paperbid:hud-open:${ws}`;

export function ScenarioHud() {
  const { state, query } = useSim();
  const pathname = usePathname() ?? "";
  const status = useMemo(() => (state?.scenario ? query<ScenarioStatus>("scenario.status") : null), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const wsId = state?.id ?? "";
  const open = useLocalString(OPEN_KEY(wsId)) !== "0";
  const toggle = () => writeLocal(OPEN_KEY(wsId), open ? "0" : "1");
  // Keep the Learn library's "In progress · day N of M" / Resume in sync (localStorage, this browser).
  useEffect(() => {
    if (wsId) recordProgress(wsId, status);
  }, [wsId, status]);

  if (!status || status.sandbox || status.status === "abandoned") return null;
  if (pathname.startsWith("/learn") || pathname.startsWith("/onboarding") || pathname.startsWith("/settings")) return null;

  return (
    <div className="ps-surface pointer-events-none fixed bottom-4 right-4 z-[650] flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2 bg-transparent">
      {open ? <HudPanel status={status} onCollapse={toggle} /> : <HudPill status={status} onOpen={toggle} />}
    </div>
  );
}

function HudPill({ status, onOpen }: { status: ScenarioStatus; onOpen: () => void }) {
  const met = status.goals.filter((g) => g.met).length;
  const ended = status.status !== "active";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={false}
      className="ps-focus pointer-events-auto inline-flex h-10 items-center gap-2 rounded-full border border-black/10 bg-ps-bar px-3.5 text-[13px] font-medium text-ps-bar-ink shadow-ps hover:bg-ps-bar-2"
    >
      <GraduationCap className="size-4 text-ps-marker" aria-hidden="true" />
      {ended && status.grade ? (
        <span>
          Graded <span className="ps-tnum font-semibold">{status.grade.overall}</span>/100
        </span>
      ) : (
        <span className="ps-tnum">
          Day {status.dayNumber} of {status.timeLimitDays}
        </span>
      )}
      <span aria-hidden="true" className="flex gap-1">
        {status.goals.map((g) => (
          <span key={g.id} className={cn("size-2 rounded-full", g.met ? "bg-ps-money" : g.score > 0 ? "bg-ps-marker" : "bg-ps-bar-ink-2/40")} />
        ))}
      </span>
      <span className="sr-only">
        {met} of {status.goals.length} goals met. Open scenario panel.
      </span>
    </button>
  );
}

function HudPanel({ status, onCollapse }: { status: ScenarioStatus; onCollapse: () => void }) {
  const { dispatch } = useSim();
  const router = useRouter();
  const [confirmHint, setConfirmHint] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [busy, setBusy] = useState<"hint" | "submit" | null>(null);
  const [showHints, setShowHints] = useState(false);
  const ended = status.status !== "active";
  const limit = status.timeLimitDays ?? 1;
  // The panel floats over the page's bottom-right corner, where forms keep their primary buttons
  // ("Save", "Publish"). Reserve its height at the end of the page so those can always be scrolled
  // clear of it.
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const body = document.body;
    const prev = body.style.paddingBottom;
    const ro = new ResizeObserver(() => {
      body.style.paddingBottom = `${Math.ceil(el.getBoundingClientRect().height) + 24}px`;
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      body.style.paddingBottom = prev;
    };
  }, []);
  const elapsed = Math.min(1, Math.max(0, 1 - status.hoursLeft / (limit * 24)));

  const reveal = async () => {
    setBusy("hint");
    const r = await dispatch<{ title: string; body: string }>({ type: "scenario.hint", payload: {} });
    setBusy(null);
    setConfirmHint(false);
    if (!r.ok) toast({ title: r.error?.title ?? "No hint", description: r.error?.message, variant: "error" });
    else setShowHints(true);
  };

  const submit = async () => {
    setBusy("submit");
    const r = await dispatch({ type: "scenario.submit", payload: {} });
    setBusy(null);
    setSubmitOpen(false);
    if (!r.ok) toast({ title: r.error?.title ?? "Couldn't submit", description: r.error?.message, variant: "error" });
    else router.push(`/learn/${encodeURIComponent(status.scenarioId)}/report`);
  };

  return (
    <section ref={panelRef} aria-label="Scenario" className="pointer-events-auto w-[22rem] max-w-full overflow-hidden rounded-xl border border-ps-rule bg-ps-card text-ps-ink shadow-ps">
      <header className="flex items-start gap-2 bg-ps-bar px-3.5 py-2.5 text-ps-bar-ink">
        <GraduationCap className="mt-0.5 size-4 shrink-0 text-ps-marker" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-ps-bar-ink-2">Scenario</p>
          <h2 className="truncate text-sm font-semibold leading-tight">{status.title}</h2>
        </div>
        <button type="button" onClick={onCollapse} aria-label="Minimize scenario panel" className="ps-focus -mr-1 rounded p-1 text-ps-bar-ink-2 hover:bg-ps-bar-2 hover:text-ps-bar-ink">
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      </header>

      {ended ? (
        <div className="space-y-3 px-3.5 py-3">
          <div className="flex items-center gap-3">
            <Trophy className="size-8 text-ps-marker" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold">{status.status === "expired" ? "Time's up" : "Submitted"}</p>
              {status.grade && (
                <p className="ps-tnum text-sm text-ps-ink-2">
                  {status.grade.overall}/100 · grade {status.grade.letter} · {status.grade.passed ? "passed" : "not passed"}
                </p>
              )}
            </div>
          </div>
          <ButtonLink href={`/learn/${encodeURIComponent(status.scenarioId)}/report`} variant="primary" size="sm" className="w-full" icon={<FileText className="size-4" aria-hidden="true" />}>
            View grade report
          </ButtonLink>
        </div>
      ) : (
        <div className="space-y-3 px-3.5 py-3">
          <div>
            <div className="flex items-center justify-between text-xs text-ps-ink-2">
              <span className="ps-tnum inline-flex items-center gap-1">
                <Clock className="size-3.5" aria-hidden="true" /> Day {status.dayNumber} of {limit}
              </span>
              <span className="ps-tnum">{status.daysLeft >= 1 ? `${Math.floor(status.daysLeft)} day${Math.floor(status.daysLeft) === 1 ? "" : "s"} left` : `${status.hoursLeft} h left`}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ps-paper-2" role="progressbar" aria-label="Time used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(elapsed * 100)}>
              <div className={cn("h-full rounded-full", status.daysLeft < 2 ? "bg-ps-alert" : "bg-ps-ink-3")} style={{ width: `${elapsed * 100}%` }} />
            </div>
          </div>

          <ul className="space-y-2" aria-label="Goals">
            {status.goals.map((g) => (
              <GoalRow key={g.id} g={g} />
            ))}
          </ul>
          <p className="text-[11px] leading-snug text-ps-ink-3">Live values use reported data, so recent conversions may still be arriving. Your final grade counts them all.</p>

          {status.hints.length > 0 && (
            <div className="rounded-lg border border-ps-rule">
              <button type="button" onClick={() => setShowHints((s) => !s)} aria-expanded={showHints} className="ps-focus flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-ps-ink-2">
                <span className="inline-flex items-center gap-1.5">
                  <Lightbulb className="size-3.5 text-ps-warn" aria-hidden="true" /> Hints ({status.hints.length}/{status.hintsTotal})
                </span>
                <ChevronDown className={cn("size-3.5 transition-transform", showHints && "rotate-180")} aria-hidden="true" />
              </button>
              {showHints && (
                <ol className="max-h-48 space-y-2 overflow-y-auto border-t border-ps-rule px-3 py-2 text-xs">
                  {status.hints.map((h) => (
                    <li key={h.index}>
                      <p className="font-semibold">{h.title}</p>
                      <p className="mt-0.5 text-ps-ink-2">{h.body}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {status.nextHintCost !== null &&
              (confirmHint ? (
                <span className="flex w-full items-center gap-2 rounded-lg bg-ps-warn-soft px-2.5 py-1.5 text-xs text-ps-warn">
                  <span className="flex-1">Reveal a hint? Costs {status.nextHintCost} points.</span>
                  <Button size="xs" variant="secondary" onClick={() => setConfirmHint(false)}>
                    Cancel
                  </Button>
                  <Button size="xs" variant="primary" loading={busy === "hint"} onClick={reveal}>
                    Reveal
                  </Button>
                </span>
              ) : (
                <Button size="sm" variant="secondary" icon={<Lightbulb className="size-4" aria-hidden="true" />} onClick={() => setConfirmHint(true)}>
                  Hint
                </Button>
              ))}
            <ButtonLink href={`/learn/${encodeURIComponent(status.scenarioId)}`} size="sm" variant="ghost" icon={<FileText className="size-4" aria-hidden="true" />}>
              Brief
            </ButtonLink>
            <Button size="sm" variant="money" className="ml-auto" icon={<Send className="size-4" aria-hidden="true" />} onClick={() => setSubmitOpen(true)}>
              Submit
            </Button>
          </div>
        </div>
      )}

      <Dialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        title="Submit for grading?"
        description={`You still have ${status.daysLeft >= 1 ? `${Math.floor(status.daysLeft)} sim days` : `${status.hoursLeft} sim hours`}. Grading freezes the results; you can keep playing in the same world as a sandbox afterwards.`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSubmitOpen(false)}>
              Keep working
            </Button>
            <Button variant="money" loading={busy === "submit"} onClick={submit}>
              Submit now
            </Button>
          </div>
        }
      >
        <ul className="space-y-1.5 text-sm">
          {status.goals.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3">
              <span className="text-ps-ink-2">{g.label}</span>
              <span className="ps-tnum font-medium">{fmtValue(g.value, g.format)}</span>
            </li>
          ))}
        </ul>
      </Dialog>
    </section>
  );
}

function GoalRow({ g }: { g: GoalProgress }) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="flex min-w-0 items-center gap-1.5">
          {g.met ? <CheckCircle2 className="size-3.5 shrink-0 text-ps-money" aria-label="Met" /> : <span aria-hidden="true" className="size-3.5 shrink-0 rounded-full border-2 border-ps-rule-strong" />}
          <span className="truncate">{g.label}</span>
        </span>
        <span className="ps-tnum shrink-0 font-semibold">{fmtValue(g.value, g.format)}</span>
      </div>
      <div className="ml-5 mt-1 flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-ps-paper-2">
          <div className={cn("h-full rounded-full", g.met ? "bg-ps-money" : "bg-ps-marker")} style={{ width: `${Math.max(3, g.score * 100)}%` }} />
        </div>
        <span className="ps-tnum shrink-0 text-[11px] text-ps-ink-3">{goalTargetText(g)}</span>
      </div>
      {g.note && !g.met && <p className="ml-5 mt-0.5 text-[11px] text-ps-ink-3">{g.note}</p>}
    </li>
  );
}
