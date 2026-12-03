"use client";
// OWNER: scenarios team. /learn: the scenario library with filters and the current workspace's run.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Play, Search } from "lucide-react";
import { query, createWorkspace, type Difficulty, type Platform, type ScenarioStatus, type ScenarioSummary } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { BusinessNav } from "@/components/shell/home-dashboard";
import { DifficultyBadge, forgetProgress, letterTone, startHref, useSavedProgress, useSavedResults, type SavedProgress, type SavedResult } from "./shared";

/** The catalog is static engine data, so read it once from a throwaway state. */
let catalogCache: ScenarioSummary[] | null = null;
export function scenarioCatalog(): ScenarioSummary[] {
  catalogCache ??= query<ScenarioSummary[]>(createWorkspace({ seed: 1 }), "scenario.catalog", {});
  return catalogCache;
}

type PlatformFilter = "all" | Platform;
type DifficultyFilter = "all" | Difficulty;

const PLATFORM_OPTS: Array<{ id: PlatformFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "meta", label: "Meta Ads" },
  { id: "google", label: "Google Ads" },
];
const DIFF_OPTS: Array<{ id: DifficultyFilter; label: string }> = [
  { id: "all", label: "Any level" },
  { id: "beginner", label: "Beginner" },
  { id: "intermediate", label: "Intermediate" },
  { id: "advanced", label: "Advanced" },
];

export function LearnLibrary() {
  const { state, query: q } = useSim();
  const router = useRouter();
  const params = useSearchParams();
  const deepLink = params.get("scenario");
  useEffect(() => {
    if (deepLink) router.replace(`/learn/${encodeURIComponent(deepLink)}`);
  }, [deepLink, router]);

  const all = scenarioCatalog();
  const [platform, setPlatform] = useState<PlatformFilter>("all");
  const [difficulty, setDifficulty] = useState<DifficultyFilter>("all");
  const [skill, setSkill] = useState<string | null>(null);
  const [text, setText] = useState("");
  const results = useSavedResults();
  const progress = useSavedProgress();

  const skills = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of all) for (const k of s.skills) counts.set(k, (counts.get(k) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  }, [all]);

  const list = all.filter((s) => {
    const t = text.trim().toLowerCase();
    return (
      (platform === "all" || s.platforms.includes(platform)) &&
      (difficulty === "all" || s.difficulty === difficulty) &&
      (!skill || s.skills.includes(skill)) &&
      (!t || `${s.title} ${s.summary} ${s.skills.join(" ")}`.toLowerCase().includes(t))
    );
  });

  const current = state?.scenario ? q<ScenarioStatus>("scenario.status") : null;
  const done = Object.keys(results).length;

  return (
    <main className="ps-surface flex-1">
      <div className="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-6 px-4 pb-16 pt-6 sm:px-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <BusinessNav active="/learn" />
        <div className="min-w-0">
          <header>
            <h1 className="ps-display text-2xl">Scenarios</h1>
            <p className="mt-0.5 max-w-3xl text-sm text-ps-ink-3">
              Inherit an account with weeks of history and a real problem. Fix it in the simulated Meta and Google UIs against the clock, then get graded on the results and on how you got
              there. {all.length} scenarios{done ? `, ${done} completed in this browser` : ""}. Each runs in its own workspace, so your sandbox stays untouched.
            </p>
          </header>

          {current && !current.sandbox && current.status !== "abandoned" && <CurrentRun status={current} />}

          <section aria-label="Scenarios" className="relative mt-5 overflow-hidden rounded-lg border border-ps-rule bg-ps-card shadow-[0_1px_2px_rgb(29_33_41/0.06)]">
            <div className="flex flex-wrap items-center gap-3 border-b border-ps-rule px-4 py-3" role="group" aria-label="Filters">
              <Segmented label="Platform" value={platform} options={PLATFORM_OPTS} onChange={setPlatform} />
              <Segmented label="Difficulty" value={difficulty} options={DIFF_OPTS} onChange={setDifficulty} />
              <label className="flex items-center gap-2 text-sm text-ps-ink-2">
                <span>Skill</span>
                <select
                  value={skill ?? ""}
                  onChange={(e) => setSkill(e.target.value || null)}
                  className="ps-focus h-8 w-44 rounded-md border border-ps-rule-strong bg-ps-card px-2 text-sm text-ps-ink"
                >
                  <option value="">Any skill</option>
                  {skills.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
              <label className="relative ml-auto w-full sm:w-52">
                <span className="sr-only">Search scenarios</span>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ps-ink-3" aria-hidden="true" />
                <input
                  type="search"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Search scenarios"
                  className="ps-focus h-8 w-full rounded-md border border-ps-rule-strong bg-ps-card pl-8 pr-3 text-sm placeholder:text-ps-ink-3"
                />
              </label>
            </div>
            {list.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-ps-ink-2">No scenarios match. Try another platform, level or skill.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="ps-tnum w-full min-w-[48rem] text-sm">
                  <thead>
                    <tr className="border-b border-ps-rule text-left text-xs text-ps-ink-3">
                      <th scope="col" className="px-4 py-2 font-medium">Scenario</th>
                      <th scope="col" className="px-3 py-2 font-medium">Platform</th>
                      <th scope="col" className="px-3 py-2 font-medium">Level</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Sim days</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Time</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ps-rule">
                    {list.map((s) => (
                      <ScenarioRow
                        key={s.id}
                        s={s}
                        result={results[s.id]}
                        progress={current?.scenarioId === s.id && current.status === "active" && state ? { workspaceId: state.id, dayNumber: current.dayNumber, timeLimitDays: current.timeLimitDays, href: startHref(current) } : progress[s.id]}
                        here={!!state && (current?.scenarioId === s.id && current.status === "active" ? true : progress[s.id]?.workspaceId === state.id)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ id: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-md border border-ps-rule-strong bg-ps-card">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)} className={cn("ps-focus border-r border-ps-rule px-2.5 py-1 text-[13px] font-medium last:border-r-0", value === o.id ? "bg-ps-paper-2 text-ps-ink" : "text-ps-ink-2 hover:bg-ps-paper hover:text-ps-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ScenarioRow({ s, result, progress, here }: { s: ScenarioSummary; result?: SavedResult; progress?: SavedProgress; here: boolean }) {
  const { client } = useSim();
  const router = useRouter();
  const [resuming, setResuming] = useState(false);
  const resume = async () => {
    if (!progress) return;
    setResuming(true);
    try {
      if (!here) await client.switchWorkspace(progress.workspaceId);
      router.push(progress.href);
    } catch {
      forgetProgress(s.id);
      toast({ title: "Couldn't resume this scenario", description: "Its workspace was deleted. Start the scenario again from its brief.", variant: "error" });
    } finally {
      setResuming(false);
    }
  };
  return (
    <tr className="hover:bg-ps-paper/60">
      <td className="max-w-[28rem] px-4 py-3">
        <Link href={`/learn/${encodeURIComponent(s.id)}`} className="ps-focus rounded font-semibold text-ps-ink hover:text-ps-primary hover:underline">
          {s.title}
        </Link>
        <span className="block truncate text-ps-ink-2" title={s.summary}>
          {s.summary}
        </span>
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-ps-ink-2">{s.platforms.map((p) => (p === "meta" ? "Meta Ads" : "Google Ads")).join(", ")}</td>
      <td className="px-3 py-3">
        <DifficultyBadge difficulty={s.difficulty} />
      </td>
      <td className="px-3 py-3 text-right text-ps-ink-2">{s.timeLimitDays}</td>
      <td className="whitespace-nowrap px-3 py-3 text-right text-ps-ink-2">~{s.estMinutes} min</td>
      <td className="whitespace-nowrap px-4 py-3 text-right">
        {progress ? (
          <Button size="xs" variant="primary" loading={resuming} icon={<Play className="size-3" aria-hidden="true" />} onClick={() => void resume()}>
            Resume{progress.timeLimitDays ? ` · day ${progress.dayNumber}/${progress.timeLimitDays}` : ""}
          </Button>
        ) : result ? (
          <Badge tone={result.passed ? letterTone(result.letter) : "alert"}>
            {result.passed ? "Passed" : "Not passed"} {result.overall}/100 · {result.letter}
          </Badge>
        ) : (
          <span className="text-ps-ink-3">Not started</span>
        )}
      </td>
    </tr>
  );
}

function CurrentRun({ status }: { status: ScenarioStatus }) {
  const active = status.status === "active";
  const met = status.goals.filter((g) => g.met).length;
  return (
    <section aria-label="Current scenario" className="mt-5 flex flex-col gap-4 rounded-lg border border-ps-primary/40 bg-ps-card p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold">{status.title}</h2>
        <p className="text-sm text-ps-ink-3">{active ? "In progress in this workspace" : status.status === "expired" ? "Time's up" : "Submitted"}</p>
        <p className="ps-tnum mt-1 text-sm text-ps-ink-2">
          {active ? `Day ${status.dayNumber} of ${status.timeLimitDays} · ${met}/${status.goals.length} goals met · ${status.hints.length} hint${status.hints.length === 1 ? "" : "s"} used` : status.grade ? `Final grade ${status.grade.overall}/100 (${status.grade.letter})` : ""}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {active ? (
          <>
            <ButtonLink href={`/learn/${encodeURIComponent(status.scenarioId)}`} size="sm">
              Brief
            </ButtonLink>
            <ButtonLink href={startHref(status)} size="sm" variant="primary">
              Continue
            </ButtonLink>
          </>
        ) : (
          <ButtonLink href={`/learn/${encodeURIComponent(status.scenarioId)}/report`} size="sm" variant="primary">
            View grade report
          </ButtonLink>
        )}
      </div>
    </section>
  );
}
