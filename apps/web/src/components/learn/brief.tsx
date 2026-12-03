"use client";
// OWNER: scenarios team. /learn/[scenarioId]: the brief (business context, problem, constraints),
// the mission (goals, time limit), how grading works, and Start.

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarDays, Clock, Flag, History, Lightbulb, Play, Scale, ShieldAlert, Target } from "lucide-react";
import { createWorkspace, query, type ScenarioDetail, type ScenarioStatus } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { ButtonLink, Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { DifficultyBadge, PlatformBadges, goalTargetText, startHref, useStartScenario } from "./shared";

export function ScenarioBriefRoute() {
  const params = useParams<{ scenarioId: string }>();
  const id = decodeURIComponent(params.scenarioId ?? "");
  const detail = useMemo(() => query<ScenarioDetail | null>(createWorkspace({ seed: 1 }), "scenario.get", { scenarioId: id }), [id]);
  if (!detail) {
    return (
      <main className="ps-surface flex-1 px-4 py-16">
        <EmptyState className="mx-auto max-w-lg bg-ps-card" title="Scenario not found" description="It may have been renamed or removed." action={<ButtonLink href="/learn">Back to scenarios</ButtonLink>} />
      </main>
    );
  }
  return <ScenarioBrief d={detail} />;
}

function ScenarioBrief({ d }: { d: ScenarioDetail }) {
  const { state, ready, query: q } = useSim();
  const { start, starting } = useStartScenario();
  const status = state?.scenario ? q<ScenarioStatus>("scenario.status") : null;
  const mine = status && status.scenarioId === d.id && !status.sandbox ? status : null;
  const outcomes = d.rubric.filter((r) => r.category === "outcome");
  const process = d.rubric.filter((r) => r.category === "process");
  const goTo = d.brief.startHere?.href ?? (d.platforms[0] === "google" ? "/google" : "/meta");

  return (
    <main className="ps-surface flex-1">
      <div className="border-b border-ps-rule bg-ps-paper-2/60">
        <div className="mx-auto w-full max-w-6xl px-4 pb-8 pt-6 sm:px-6">
          <ButtonLink href="/learn" variant="ghost" size="sm" icon={<ArrowLeft className="size-4" aria-hidden="true" />} className="-ml-2">
            All scenarios
          </ButtonLink>
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <PlatformBadges platforms={d.platforms} />
            <DifficultyBadge difficulty={d.difficulty} />
          </div>
          <h1 className="ps-display mt-2 max-w-3xl text-2xl sm:text-3xl">{d.title}</h1>
          <p className="mt-3 max-w-3xl text-lg text-ps-ink-2">{d.brief.summary}</p>
          <p className="ps-tnum mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ps-ink-3">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-4" aria-hidden="true" /> {d.timeLimitDays} sim days to finish
            </span>
            <span className="inline-flex items-center gap-1">
              <History className="size-4" aria-hidden="true" /> {d.historyDays} days of account history
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-4" aria-hidden="true" /> ~{d.estMinutes} min
            </span>
            <span className="inline-flex items-center gap-1">
              <Lightbulb className="size-4" aria-hidden="true" /> {d.hintCount} hints available
            </span>
          </p>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 pb-20 pt-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <article className="min-w-0 space-y-8">
          <section aria-labelledby="h-role">
            <h2 id="h-role" className="text-xs font-semibold uppercase tracking-wide text-ps-ink-3">
              Your role
            </h2>
            <p className="mt-2 text-base">{d.brief.role}</p>
          </section>
          <section aria-labelledby="h-context">
            <h2 id="h-context" className="text-xs font-semibold uppercase tracking-wide text-ps-ink-3">
              The situation
            </h2>
            <p className="mt-2 text-base leading-relaxed text-ps-ink-2">{d.brief.context}</p>
          </section>
          <figure className="rounded-lg border border-ps-rule bg-ps-card px-5 py-4">
            <blockquote className="text-lg font-medium leading-snug">{d.brief.problem}</blockquote>
            <figcaption className="mt-2 text-sm text-ps-ink-3">The client</figcaption>
          </figure>
          <section aria-labelledby="h-constraints">
            <h2 id="h-constraints" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ps-ink-3">
              <ShieldAlert className="size-3.5" aria-hidden="true" /> Constraints
            </h2>
            <ul className="mt-2 space-y-1.5">
              {d.brief.constraints.map((c) => (
                <li key={c} className="flex gap-2 text-sm">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-ps-ink-3" />
                  {c}
                </li>
              ))}
            </ul>
          </section>
          {d.brief.facts && d.brief.facts.length > 0 && (
            <section aria-labelledby="h-facts">
              <h2 id="h-facts" className="text-xs font-semibold uppercase tracking-wide text-ps-ink-3">
                Useful numbers
              </h2>
              <dl className="mt-2 divide-y divide-ps-rule rounded-xl border border-ps-rule bg-ps-card">
                {d.brief.facts.map((f) => (
                  <div key={f.label} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm sm:flex-row sm:gap-4">
                    <dt className="text-ps-ink-3 sm:w-48 sm:shrink-0">{f.label}</dt>
                    <dd className="ps-tnum font-medium">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <section aria-labelledby="h-grading">
            <h2 id="h-grading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ps-ink-3">
              <Scale className="size-3.5" aria-hidden="true" /> How you&apos;re graded
            </h2>
            <p className="mt-2 text-sm text-ps-ink-2">
              {Math.round(d.outcomeWeight * 100)}% results, {100 - Math.round(d.outcomeWeight * 100)}% process. Pass at {d.passScore}/100. Each hint costs a few points. Results are graded on every conversion that eventually reports, not just what the platform shows on the last day, and compared with what the same account would have done if nobody touched it. Changing nothing earns no credit for results.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <RubricList title="Results" items={outcomes.map(rubricLabel)} />
              <RubricList title="How you got there" items={process.map(rubricLabel)} />
            </div>
          </section>
        </article>

        <aside className="lg:sticky lg:top-14 lg:self-start">
          <div className="rounded-xl border border-ps-rule bg-ps-card shadow-ps">
            <div className="border-b border-ps-rule px-4 py-3">
              <h2 className="flex items-center gap-1.5 font-semibold">
                <Flag className="size-4 text-ps-money" aria-hidden="true" /> Mission
              </h2>
              <p className="mt-0.5 text-sm text-ps-ink-2">Hit these within {d.timeLimitDays} sim days.</p>
            </div>
            <ul className="space-y-3 px-4 py-3">
              {d.goals.map((g) => (
                <li key={g.id} className="flex gap-2.5">
                  <Target className="mt-0.5 size-4 shrink-0 text-ps-ink-3" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium">{g.label}</p>
                    <p className="ps-tnum text-sm text-ps-ink-2">Target: {goalTargetText(g)}</p>
                    {g.description && <p className="mt-0.5 text-xs text-ps-ink-3">{g.description}</p>}
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-ps-rule px-4 py-4">
              {!ready ? (
                <Spinner label="Loading" />
              ) : mine && mine.status === "active" ? (
                <div className="space-y-2">
                  <p className="ps-tnum text-sm text-ps-ink-2">
                    Running in this workspace · day {mine.dayNumber} of {mine.timeLimitDays}
                  </p>
                  <ButtonLink href={startHref(mine)} variant="primary" className="w-full" icon={<Play className="size-4" aria-hidden="true" />}>
                    Continue
                  </ButtonLink>
                </div>
              ) : mine && mine.grade ? (
                <div className="space-y-2">
                  <ButtonLink href={`/learn/${encodeURIComponent(d.id)}/report`} variant="primary" className="w-full">
                    View grade report ({mine.grade.overall}/100)
                  </ButtonLink>
                  <Button className="w-full" loading={starting === d.id} onClick={() => start(d.id, d.title, goTo)}>
                    Try again
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <Button variant="money" size="lg" className="w-full" loading={starting === d.id} icon={<Play className="size-4" aria-hidden="true" />} onClick={() => start(d.id, d.title, goTo)}>
                    Start scenario
                  </Button>
                  <p className="text-xs text-ps-ink-3">Builds the account and {d.historyDays} days of history in a new workspace. Your current workspace stays as it is.</p>
                </div>
              )}
            </div>
            {d.rules.forbid.length > 0 && (
              <details className="border-t border-ps-rule px-4 py-3 text-sm">
                <summary className="ps-focus cursor-pointer font-medium text-ps-ink-2">Not allowed in this scenario</summary>
                <ul className="mt-2 space-y-1 text-xs text-ps-ink-2">
                  {d.rules.forbid.map((f) => (
                    <li key={f.pattern}>{f.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

/** Required checks are marked: the run can't pass without them. */
const rubricLabel = (r: ScenarioDetail["rubric"][number]) => (r.required ? `${r.label} (required to pass)` : r.label);

function RubricList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-xl border border-ps-rule bg-ps-card px-4 py-3">
      <p className="text-sm font-semibold">{title}</p>
      <ul className="mt-2 space-y-1">
        {items.map((i) => (
          <li key={i} className="flex gap-2 text-sm text-ps-ink-2">
            <span aria-hidden="true" className="mt-2 size-1 shrink-0 rounded-full bg-ps-ink-3" />
            {i}
          </li>
        ))}
      </ul>
    </div>
  );
}
