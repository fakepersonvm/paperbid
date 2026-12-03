"use client";
// OWNER: scenarios team. /learn/[scenarioId]/report: the grade report with outcome and process
// scores, every rubric check with feedback, the debrief, and "Keep playing in sandbox".

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, BookOpen, CheckCircle2, CircleDot, ExternalLink, RotateCcw, Send, Sparkles, TriangleAlert, XCircle } from "lucide-react";
import { createWorkspace, query, type CheckResult, type ScenarioDetail, type ScenarioGrade, type ScenarioStatus } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { toast } from "@/components/ui/toast";
import { fmtValue, goalTargetText, letterTone, saveResult, startHref, useStartScenario } from "./shared";
import { baselineNote, hasBaseline } from "./goal-baseline";

export function ScenarioReportRoute() {
  const params = useParams<{ scenarioId: string }>();
  const id = decodeURIComponent(params.scenarioId ?? "");
  const { state, ready, query: q, dispatch } = useSim();
  const detail = useMemo(() => query<ScenarioDetail | null>(createWorkspace({ seed: 1 }), "scenario.get", { scenarioId: id }), [id]);
  const status = state?.scenario ? q<ScenarioStatus>("scenario.status") : null;
  const mine = status?.scenarioId === id ? status : null;
  const grade = mine?.grade ?? null;
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (grade && state) saveResult(id, { overall: grade.overall, letter: grade.letter, passed: grade.passed, at: grade.gradedAt, workspaceId: state.id });
  }, [grade, id, state]);

  if (!ready) {
    return (
      <main className="ps-surface flex flex-1 items-center justify-center py-24">
        <Spinner label="Loading" />
      </main>
    );
  }
  if (!detail) {
    return (
      <main className="ps-surface flex-1 px-4 py-16">
        <EmptyState className="mx-auto max-w-lg bg-ps-card" title="Scenario not found" action={<ButtonLink href="/learn">Back to scenarios</ButtonLink>} />
      </main>
    );
  }
  if (!mine || !grade) {
    const active = mine?.status === "active";
    return (
      <main className="ps-surface flex-1 px-4 py-16">
        <EmptyState
          className="mx-auto max-w-lg bg-ps-card"
          title={active ? "This scenario is still running" : mine?.status === "abandoned" ? "This attempt was abandoned" : "No grade in this workspace"}
          description={
            active
              ? `You have ${Math.floor(mine.daysLeft)} sim days left. Submit now to get your grade, or keep working.`
              : "Grade reports live in the workspace where you played the scenario. Switch to that workspace, or start a new attempt."
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {active ? (
                <>
                  <ButtonLink href={startHref(mine)}>Keep working</ButtonLink>
                  <Button
                    variant="money"
                    loading={submitting}
                    icon={<Send className="size-4" aria-hidden="true" />}
                    onClick={async () => {
                      setSubmitting(true);
                      const r = await dispatch({ type: "scenario.submit", payload: {} });
                      setSubmitting(false);
                      if (!r.ok) toast({ title: r.error?.title ?? "Couldn't submit", description: r.error?.message, variant: "error" });
                    }}
                  >
                    Submit for grading
                  </Button>
                </>
              ) : (
                <ButtonLink href={`/learn/${encodeURIComponent(id)}`}>Open the brief</ButtonLink>
              )}
            </div>
          }
        />
      </main>
    );
  }
  return <Report d={detail} status={mine} g={grade} />;
}

function Report({ d, status, g }: { d: ScenarioDetail; status: ScenarioStatus; g: ScenarioGrade }) {
  const { dispatch } = useSim();
  const router = useRouter();
  const { start, starting } = useStartScenario();
  const [continuing, setContinuing] = useState(false);
  const outcome = g.checks.filter((c) => c.category === "outcome");
  const process = g.checks.filter((c) => c.category === "process");
  const goTo = d.brief.startHere?.href ?? (d.platforms[0] === "google" ? "/google" : "/meta");

  const sandbox = async () => {
    setContinuing(true);
    const r = await dispatch({ type: "scenario.continueAsSandbox", payload: {} });
    setContinuing(false);
    if (!r.ok) toast({ title: r.error?.title ?? "Couldn't switch to sandbox", description: r.error?.message, variant: "error" });
    else {
      toast({ title: "Sandbox mode", description: "The scenario panel is gone and every action is allowed. The world keeps running." });
      router.push(goTo);
    }
  };

  const showBaseline = hasBaseline(g.goals);
  const noBaseline = baselineNote(g, d.version);

  return (
    <main className="ps-surface flex-1">
      <div className="border-b border-ps-rule bg-ps-paper-2/60">
        <div className="mx-auto w-full max-w-5xl px-4 pb-8 pt-6 sm:px-6">
          <ButtonLink href="/learn" variant="ghost" size="sm" icon={<ArrowLeft className="size-4" aria-hidden="true" />} className="-ml-2">
            All scenarios
          </ButtonLink>
          <div className="mt-4 flex flex-col gap-6 sm:flex-row sm:items-center">
            <ScoreRing score={g.overall} letter={g.letter} passed={g.passed} />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ps-ink-3">{status.status === "expired" ? "Time's up" : "Submitted"} · grade report</p>
              <h1 className="ps-display mt-1 text-2xl sm:text-3xl">{d.title}</h1>
              <p className="mt-2 text-base text-ps-ink-2">{g.verdict}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge tone={g.passed ? "money" : "alert"} dot>
                  {g.passed ? "Passed" : "Not passed"} (pass at {d.passScore})
                </Badge>
                {g.hintPenalty > 0 && <Badge tone="warn">−{g.hintPenalty} for hints</Badge>}
              </div>
            </div>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <ScoreBar label="Results" sub={`${Math.round(d.outcomeWeight * 100)}% of your grade`} value={g.outcomeScore} />
            <ScoreBar label="How you got there" sub={`${100 - Math.round(d.outcomeWeight * 100)}% of your grade`} value={g.processScore} />
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-5xl space-y-10 px-4 pb-20 pt-8 sm:px-6">
        <section aria-labelledby="h-goals">
          <h2 id="h-goals" className="text-lg font-semibold">
            Goals
          </h2>
          <div className="mt-3 overflow-hidden rounded-xl border border-ps-rule bg-ps-card">
            <table className="w-full text-sm">
              <thead className="bg-ps-paper-2/60 text-left text-xs text-ps-ink-3">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Goal
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Target
                  </th>
                  {showBaseline && (
                    <th scope="col" className="hidden px-4 py-2 text-right font-medium sm:table-cell">
                      If nothing changed
                    </th>
                  )}
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Final
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ps-rule">
                {g.goals.map((goal) => (
                  <tr key={goal.id}>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        {goal.met ? <CheckCircle2 className="size-4 text-ps-money" aria-label="Met" /> : <XCircle className="size-4 text-ps-alert" aria-label="Not met" />}
                        {goal.label}
                      </span>
                      {goal.note && <p className="ml-5.5 text-xs text-ps-ink-3">{goal.note}</p>}
                      {showBaseline && goal.baseline !== undefined && <p className="ml-5.5 text-xs text-ps-ink-3 sm:hidden">If nothing changed: {fmtValue(goal.baseline, goal.format)}</p>}
                    </td>
                    <td className="ps-tnum px-4 py-2.5 text-ps-ink-2">{goalTargetText(goal)}</td>
                    {showBaseline && <td className="ps-tnum hidden px-4 py-2.5 text-right text-ps-ink-2 sm:table-cell">{goal.baseline !== undefined ? fmtValue(goal.baseline, goal.format) : "Not computed"}</td>}
                    <td className="ps-tnum px-4 py-2.5 text-right font-semibold">{fmtValue(goal.value, goal.format)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {noBaseline && <p className="mt-2 text-xs text-ps-ink-3">{noBaseline}</p>}
        </section>

        <div className="grid gap-8 lg:grid-cols-2">
          <CheckSection title="Results" description="Outcomes on the account." checks={outcome} />
          <CheckSection title="How you got there" description="What you did, from the change log and edits." checks={process} />
        </div>

        <section aria-labelledby="h-stats">
          <h2 id="h-stats" className="sr-only">
            Stats
          </h2>
          <dl className="ps-tnum grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Sim days used" value={`${g.stats.daysUsed}`} />
            <Stat label="Spend" value={fmtValue(g.stats.spend, "money")} />
            <Stat label="Changes made" value={`${g.stats.commands}${g.stats.failedCommands ? ` (+${g.stats.failedCommands} failed)` : ""}`} />
            <Stat label="Learning resets · budget jumps" value={`${g.stats.learningResets} · ${g.stats.budgetJumps}`} />
          </dl>
        </section>

        <section aria-labelledby="h-debrief" className="rounded-2xl border border-ps-rule bg-ps-card">
          <div className="border-b border-ps-rule px-5 py-4">
            <h2 id="h-debrief" className="flex items-center gap-2 text-lg font-semibold">
              <BookOpen className="size-5 text-ps-money" aria-hidden="true" /> Debrief
            </h2>
          </div>
          <div className="grid gap-8 px-5 py-5 md:grid-cols-2">
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ps-ink-3">What was going on</h3>
                <p className="mt-2 leading-relaxed">{g.debrief.diagnosis}</p>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ps-ink-3">The right approach</h3>
                <ol className="mt-2 space-y-2">
                  {g.debrief.steps.map((s, i) => (
                    <li key={s} className="flex gap-3 text-sm">
                      <span className="ps-tnum flex size-6 shrink-0 items-center justify-center rounded-full bg-ps-ink text-xs font-semibold text-ps-paper">{i + 1}</span>
                      <span className="pt-0.5">{s}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="space-y-6">
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ps-ink-3">
                  <TriangleAlert className="size-3.5" aria-hidden="true" /> Common mistakes
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {g.debrief.pitfalls.map((p) => (
                    <li key={p} className="flex gap-2 text-sm text-ps-ink-2">
                      <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-ps-alert" />
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ps-ink-3">
                  <Sparkles className="size-3.5" aria-hidden="true" /> On the real platform
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ps-ink-2">{g.debrief.realWorld}</p>
                {g.debrief.sources && g.debrief.sources.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {g.debrief.sources.map((s) => (
                      <li key={s.url}>
                        <a href={s.url} target="_blank" rel="noreferrer" className="ps-focus inline-flex items-center gap-1 text-sm text-ps-focus underline-offset-2 hover:underline">
                          {s.label} <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>

        <section aria-label="Next steps" className="flex flex-col gap-3 rounded-2xl border-2 border-ps-ink bg-ps-card p-5 sm:flex-row sm:items-center">
          <div className="flex-1">
            <p className="font-semibold">What next?</p>
            <p className="text-sm text-ps-ink-2">Keep playing in this world as a sandbox (the clock keeps running, nothing is graded), try the scenario again from scratch, or pick another one.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!status.sandbox && (
              <Button variant="primary" loading={continuing} onClick={sandbox}>
                Keep playing in sandbox
              </Button>
            )}
            <Button loading={starting === d.id} icon={<RotateCcw className="size-4" aria-hidden="true" />} onClick={() => start(d.id, d.title, goTo)}>
              Try again
            </Button>
            <ButtonLink href="/learn" variant="ghost">
              More scenarios
            </ButtonLink>
          </div>
        </section>
      </div>
    </main>
  );
}

function ScoreRing({ score, letter, passed }: { score: number; letter: string; passed: boolean }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-36 shrink-0" role="img" aria-label={`Score ${score} out of 100, grade ${letter}`}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" className="stroke-ps-rule" />
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} className={passed ? "stroke-ps-money" : "stroke-ps-alert"} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="ps-display ps-tnum text-5xl">{score}</span>
        <Badge tone={letterTone(letter as ScenarioGrade["letter"])} className="mt-1">
          Grade {letter}
        </Badge>
      </div>
    </div>
  );
}

function ScoreBar({ label, sub, value }: { label: string; sub: string; value: number }) {
  return (
    <div className="rounded-xl border border-ps-rule bg-ps-card px-4 py-3">
      <div className="flex items-baseline justify-between">
        <p className="font-semibold">{label}</p>
        <p className="ps-tnum text-xl font-bold">{value}</p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-ps-paper-2" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <div className={cn("h-full rounded-full", value >= 70 ? "bg-ps-money" : value >= 40 ? "bg-ps-marker" : "bg-ps-alert")} style={{ width: `${value}%` }} />
      </div>
      <p className="mt-1 text-xs text-ps-ink-3">{sub}</p>
    </div>
  );
}

function CheckSection({ title, description, checks }: { title: string; description: string; checks: CheckResult[] }) {
  return (
    <section aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-ps-ink-3">{description}</p>
      <ul className="mt-3 space-y-2">
        {checks.map((c) => (
          <li key={c.id} className="rounded-xl border border-ps-rule bg-ps-card px-4 py-3">
            <div className="flex items-start gap-2.5">
              {c.status === "pass" ? (
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ps-money" aria-label="Passed" />
              ) : c.status === "partial" ? (
                <CircleDot className="mt-0.5 size-5 shrink-0 text-ps-warn" aria-label="Partly" />
              ) : (
                <XCircle className="mt-0.5 size-5 shrink-0 text-ps-alert" aria-label="Missed" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium">{c.label}</p>
                  <span className="ps-tnum shrink-0 text-xs text-ps-ink-3">{Math.round(c.score * 100)}%</span>
                </div>
                <p className="ps-tnum mt-0.5 font-[family-name:var(--font-ps-mono)] text-xs text-ps-ink-2">{c.detail}</p>
                <p className="mt-1.5 text-sm text-ps-ink-2">{c.feedback}</p>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-ps-rule bg-ps-card px-4 py-3">
      <dt className="text-xs text-ps-ink-3">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold">{value}</dd>
    </div>
  );
}

