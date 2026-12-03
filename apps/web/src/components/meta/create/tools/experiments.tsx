"use client";
// OWNER: meta ui-create. Experiments: A/B tests (2-5 versions, 1-30 days; variables creative,
// audience, placement, custom or campaign comparison; key metric; end early when a winner is found)
// and lift studies (conversion lift / brand lift with a holdout group). Results come from delivery
// (MetaExperiment.results / meta.experiment.results).
// Sources (verified 2026-11): spec/tools.ts EXPERIMENT_*; https://www.facebook.com/business/help/1738164643098669 ;
// https://www.facebook.com/business/help/1693381447650068

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FlaskConical, Plus, Trophy } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { useMetaRun, useSafeQuery, metaHref } from "@/lib/meta/create/hooks";
import { fmtDate, fmtDateTime, fromLocalInput, money, num, toLocalInput } from "@/lib/meta/create/format";
import {
  AB_TEST_KEY_METRICS,
  EXPERIMENT_LIMITS,
  adSetsOf,
  campaignsOf,
  withDraft,
  type MetaAbTestVariable,
  type MetaExperiment,
  type MetaExperimentType,
} from "@/lib/meta/create/engine";
import { AccountGate, Card, MetaToolPage } from "../ui/page-shell";
import { KV, MBadge, MBanner, MButton, MCheckbox, MEmpty, MField, MInput, MNumberInput, MRadio, MSelect, MTextInput, TABLE } from "../ui/primitives";

const TYPE_LABEL: Record<MetaExperimentType, string> = { AB_TEST: "A/B test", CONVERSION_LIFT: "Conversion lift", BRAND_LIFT: "Brand lift" };
const VAR_LABEL: Record<MetaAbTestVariable, string> = { CREATIVE: "Creative", AUDIENCE: "Audience", PLACEMENT: "Placement", CUSTOM: "Custom", CAMPAIGN_COMPARISON: "Campaign comparison" };
const METRIC_LABEL: Record<string, string> = { cost_per_result: "Cost per result", cost_per_purchase: "Cost per purchase", cost_per_lead: "Cost per lead", cost_per_landing_page_view: "Cost per landing page view", cost_per_link_click: "Cost per link click", cost_per_app_install: "Cost per app install", cost_per_thruplay: "Cost per ThruPlay", cpm: "CPM (cost per 1,000 impressions)", purchase_roas: "Purchase ROAS" };
const STATUS_TONE: Record<MetaExperiment["status"], "gray" | "blue" | "green" | "yellow"> = { draft: "gray", scheduled: "blue", running: "green", completed: "gray", cancelled: "yellow" };

export function ExperimentsPage() {
  return (
    <MetaToolPage tool="Experiments" title="Experiments" subtitle="Test strategies to learn what works best, and measure the incremental impact of your ads.">
      <AccountGate>{(accountId) => <List accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function List({ accountId }: { accountId: string }) {
  const state = useSimState();
  const list = Object.values(state?.meta.experiments ?? {}).filter((e) => e.accountId === accountId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="space-y-4">
      <Link href={metaHref(accountId, "/meta/experiments/new")} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-(--m-green) px-4 text-sm font-semibold text-(--m-on-green) hover:bg-(--m-green-hover)">
        <Plus className="size-4" /> Create test
      </Link>
      <Card>
        {list.length === 0 ? (
          <MEmpty icon={<FlaskConical className="size-6" />} title="No tests yet" body="A/B tests compare 2 to 5 versions of your ads to find what performs best. Lift tests use a holdout group to measure the conversions your ads caused." />
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  {["Test name", "Type", "Status", "Schedule", "Key metric", "Result"].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((e) => {
                  const winner = e.results?.winnerCellId ? e.cells.find((c) => c.id === e.results!.winnerCellId) : null;
                  return (
                    <tr key={e.id} className={TABLE.tr}>
                      <td className={TABLE.td}>
                        <Link className="font-semibold text-(--m-blue) hover:underline" href={metaHref(accountId, `/meta/experiments/${e.id}`)}>
                          {e.name}
                        </Link>
                        <p className="text-[11px] text-(--m-ink-3)">{e.cells.length} {e.type === "AB_TEST" ? "versions" : "groups"}</p>
                      </td>
                      <td className={TABLE.td}>
                        {TYPE_LABEL[e.type]}
                        {e.variable && <span className="block text-[11px] text-(--m-ink-3)">{VAR_LABEL[e.variable]}</span>}
                      </td>
                      <td className={TABLE.td}>
                        <MBadge tone={STATUS_TONE[e.status]}>{e.status.charAt(0).toUpperCase() + e.status.slice(1)}</MBadge>
                      </td>
                      <td className={TABLE.td}>
                        {fmtDate(e.startTime)} - {fmtDate(e.endTime)}
                      </td>
                      <td className={TABLE.td}>{METRIC_LABEL[e.keyMetric] ?? e.keyMetric}</td>
                      <td className={TABLE.td}>{winner ? <span className="flex items-center gap-1 font-semibold"><Trophy className="size-3.5 text-(--m-yellow)" /> {winner.name}</span> : e.results?.lift ? `${e.results.lift.liftPercent.toFixed(1)}% lift` : <span className="text-(--m-ink-3)">{e.status === "completed" ? "No winner" : "In progress"}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function NewExperimentPage() {
  return (
    <MetaToolPage tool="Experiments" title="Create a test">
      <AccountGate>{(accountId) => <NewTest accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function NewTest({ accountId }: { accountId: string }) {
  const state = useSimState();
  const run = useMetaRun();
  const router = useRouter();
  const [type, setType] = useState<MetaExperimentType>("AB_TEST");
  const [variable, setVariable] = useState<MetaAbTestVariable>("CREATIVE");
  const [compare, setCompare] = useState<"campaign" | "adset">("adset");
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [metric, setMetric] = useState<string>("cost_per_result");
  const [secondary, setSecondary] = useState<string[]>([]);
  const now = state?.now ?? new Date().toISOString();
  const [start, setStart] = useState<string>(() => new Date(new Date(now).getTime() + 3_600_000).toISOString());
  const [end, setEnd] = useState<string>(() => new Date(new Date(now).getTime() + 7 * 86_400_000 + 3_600_000).toISOString());
  const [early, setEarly] = useState(true);
  const [holdout, setHoldout] = useState<number | null>(EXPERIMENT_LIMITS.liftHoldoutPctDefault);
  const [error, setError] = useState<string | null>(null);
  const campaigns = useMemo(() => (state ? campaignsOf(state, accountId).filter((c) => c.status !== "ARCHIVED").map((c) => withDraft(c)) : []), [state, accountId]);
  const adSets = useMemo(() => (state ? campaigns.flatMap((c) => adSetsOf(state, c.id).filter((s) => s.status !== "ARCHIVED").map((s) => ({ ...withDraft(s), campaignName: c.name }))) : []), [state, campaigns]);
  const level = type === "AB_TEST" && variable !== "CAMPAIGN_COMPARISON" ? compare : "campaign";
  const options = level === "campaign" ? campaigns.map((c) => ({ id: c.id, name: c.name, sub: c.publishedAt ? "" : "Draft", inTest: !!c.experimentId })) : adSets.map((s) => ({ id: s.id, name: s.name, sub: s.campaignName, inTest: !!s.experimentId }));
  const days = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000);
  const maxCells = type === "AB_TEST" ? EXPERIMENT_LIMITS.maxCells : 1;
  const create = async () => {
    setError(null);
    const cells =
      type === "AB_TEST"
        ? picked.map((id, i) => ({ name: `Version ${String.fromCharCode(65 + i)}: ${options.find((o) => o.id === id)?.name ?? id}`, ...(level === "campaign" ? { campaignIds: [id] } : { adSetIds: [id] }) }))
        : [{ name: "Test group", campaignIds: picked }, { name: "Holdout group", campaignIds: [] as string[] }];
    const r = await run<{ id: string }>({ type: "meta.experiment.create", payload: { accountId, name: name.trim() || `${TYPE_LABEL[type]} ${fmtDate(now)}`, type, variable: type === "AB_TEST" ? variable : null, cells, keyMetric: metric, secondaryMetrics: secondary, startTime: start, endTime: end, endEarlyOnWinner: type === "AB_TEST" ? early : false, holdoutPercent: type !== "AB_TEST" ? holdout ?? EXPERIMENT_LIMITS.liftHoldoutPctDefault : undefined } }, { quiet: true, success: "Test created" });
    if (r.ok && r.data?.id) router.push(metaHref(accountId, `/meta/experiments/${r.data.id}`));
    else setError(r.error?.message ?? "Couldn't create the test.");
  };
  const valid = (type === "AB_TEST" ? picked.length >= EXPERIMENT_LIMITS.minCells : picked.length >= 1) && days >= EXPERIMENT_LIMITS.minDays && days <= EXPERIMENT_LIMITS.maxDays;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        {error && <MBanner tone="error">{error}</MBanner>}
        <Card className="space-y-3 p-4">
          <h2 className="text-[15px] font-bold">Test type</h2>
          <MRadio name="tt" checked={type === "AB_TEST"} onChange={() => setType("AB_TEST")} label="A/B test" description="Compare 2 to 5 versions of campaigns or ad sets to see which one performs best. Your audience is split randomly so versions don't overlap." />
          <MRadio name="tt" checked={type === "CONVERSION_LIFT"} onChange={() => { setType("CONVERSION_LIFT"); setPicked(picked.slice(0, 5)); }} label="Conversion lift" description="Measure the additional conversions your ads caused, using a holdout group that doesn't see your ads." />
          <MRadio name="tt" checked={type === "BRAND_LIFT"} onChange={() => setType("BRAND_LIFT")} label="Brand lift" description="Measure the impact of your ads on ad recall and brand awareness with polls. Usually needs a larger budget." />
        </Card>
        {type === "AB_TEST" && (
          <Card className="space-y-3 p-4">
            <h2 className="text-[15px] font-bold">Variable</h2>
            <MSelect value={variable} onChange={(e) => { setVariable(e.target.value as MetaAbTestVariable); setPicked([]); }} options={(Object.keys(VAR_LABEL) as MetaAbTestVariable[]).map((v) => ({ value: v, label: VAR_LABEL[v] }))} />
            {variable !== "CAMPAIGN_COMPARISON" && (
              <MField label="Compare">
                <MSelect value={compare} onChange={(e) => { setCompare(e.target.value as "campaign" | "adset"); setPicked([]); }} options={[{ value: "adset", label: "Ad sets" }, { value: "campaign", label: "Campaigns" }]} />
              </MField>
            )}
            <p className="text-[12px] text-(--m-ink-3)">Keep everything else the same so the results tell you the effect of the {VAR_LABEL[variable].toLowerCase()} only. Duplicate an ad set in Ads Manager and change one thing to create a version.</p>
          </Card>
        )}
        <Card className="space-y-2 p-4">
          <h2 className="text-[15px] font-bold">{type === "AB_TEST" ? `Select ${level === "campaign" ? "campaigns" : "ad sets"} to compare` : "Select campaigns to include"}</h2>
          <p className="text-[12px] text-(--m-ink-3)">{type === "AB_TEST" ? `Choose ${EXPERIMENT_LIMITS.minCells} to ${EXPERIMENT_LIMITS.maxCells}.` : "Campaigns in the test group run normally; a holdout group of people won't see them."}</p>
          {options.length === 0 && <MBanner tone="info">Create campaigns in Ads Manager first.</MBanner>}
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {options.map((o) => (
              <MCheckbox key={o.id} disabled={o.inTest || (!picked.includes(o.id) && type === "AB_TEST" && picked.length >= maxCells)} checked={picked.includes(o.id)} onChange={(v) => setPicked(v ? [...picked, o.id] : picked.filter((x) => x !== o.id))} label={o.name} description={[o.sub, o.inTest ? "Already in a test" : ""].filter(Boolean).join(" · ") || undefined} />
            ))}
          </div>
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="text-[15px] font-bold">Test details</h2>
          <MField label="Test name">
            <MTextInput value={name} debounceMs={0} placeholder={`${TYPE_LABEL[type]} ${fmtDate(now)}`} onCommit={setName} />
          </MField>
          <MField label="Key metric" hint="The metric that decides the winner.">
            <MSelect value={metric} onChange={(e) => setMetric(e.target.value)} options={AB_TEST_KEY_METRICS.map((m) => ({ value: m, label: METRIC_LABEL[m] ?? m }))} />
          </MField>
          <MField label="Additional metrics" optional>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {AB_TEST_KEY_METRICS.filter((m) => m !== metric).map((m) => (
                <MCheckbox key={m} checked={secondary.includes(m)} onChange={(v) => setSecondary(v ? [...secondary, m] : secondary.filter((x) => x !== m))} label={METRIC_LABEL[m] ?? m} />
              ))}
            </div>
          </MField>
          <div className="grid gap-3 sm:grid-cols-2">
            <MField label="Start">
              <MInput type="datetime-local" step={3600} value={toLocalInput(start)} onChange={(e) => setStart(fromLocalInput(e.target.value) ?? start)} />
            </MField>
            <MField label="End" error={days < EXPERIMENT_LIMITS.minDays || days > EXPERIMENT_LIMITS.maxDays ? "Tests must run for at least 1 day and no longer than 30 days." : null}>
              <MInput type="datetime-local" step={3600} value={toLocalInput(end)} onChange={(e) => setEnd(fromLocalInput(e.target.value) ?? end)} />
            </MField>
          </div>
          {days < EXPERIMENT_LIMITS.recommendedMinDays && days >= 1 && <p className="text-[12px] text-(--m-yellow)">We recommend running tests for at least {EXPERIMENT_LIMITS.recommendedMinDays} days to get reliable results.</p>}
          {type === "AB_TEST" ? (
            <MCheckbox checked={early} onChange={setEarly} label="End test early if a winner is found" description={`The test ends when one version has at least an ${Math.round(EXPERIMENT_LIMITS.winnerConfidence * 100)}% chance of winning.`} />
          ) : (
            <MField label="Holdout group" hint="Share of your audience that won't see your ads.">
              <MNumberInput className="w-28" value={holdout} suffix="%" min={1} max={50} onCommit={setHoldout} />
            </MField>
          )}
        </Card>
      </div>
      <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <Card className="p-4">
          <h3 className="text-[15px] font-bold">Summary</h3>
          <KV k="Type" v={TYPE_LABEL[type]} />
          {type === "AB_TEST" && <KV k="Variable" v={VAR_LABEL[variable]} />}
          <KV k={type === "AB_TEST" ? "Versions" : "Campaigns"} v={picked.length} />
          <KV k="Duration" v={`${days} days`} />
          <KV k="Key metric" v={METRIC_LABEL[metric] ?? metric} />
          <MButton className="mt-3 w-full" variant="success" disabled={!valid} onClick={() => void create()}>
            Publish test
          </MButton>
        </Card>
        <p className="text-[12px] text-(--m-ink-3)">Campaigns and ad sets keep running after the test ends. Budgets aren&apos;t changed by the test.</p>
      </div>
    </div>
  );
}

export function ExperimentRoute() {
  const p = useParams<{ experimentId: string }>();
  return <ExperimentDetailPage experimentId={p.experimentId} />;
}

interface ResultsQuery {
  cells?: { id: string; spend: number; results: number; keyMetricValue: number | null; winProbability: number | null }[];
  winner?: { cellId: string; name: string; confidence: number | null } | null;
  lift?: { incrementalConversions: number; liftPercent: number; confidence: number } | null;
  summary?: string;
}

export function ExperimentDetailPage({ experimentId }: { experimentId: string }) {
  const state = useSimState();
  const e = state?.meta.experiments[experimentId];
  return (
    <MetaToolPage tool="Experiments" title={e?.name ?? "Test"} subtitle={e ? `${TYPE_LABEL[e.type]}${e.variable ? ` · ${VAR_LABEL[e.variable]}` : ""} · ${fmtDate(e.startTime)} - ${fmtDate(e.endTime)}` : undefined}>
      <AccountGate>{(accountId) => (e ? <Detail experiment={e} accountId={accountId} /> : <Card><MEmpty title="Test not found" action={<Link className="text-(--m-blue) hover:underline" href={metaHref(accountId, "/meta/experiments")}>Back to Experiments</Link>} /></Card>)}</AccountGate>
    </MetaToolPage>
  );
}

function Detail({ experiment: e, accountId }: { experiment: MetaExperiment; accountId: string }) {
  const state = useSimState();
  const run = useMetaRun();
  const router = useRouter();
  const q = useSafeQuery<ResultsQuery>("meta.experiment.results", { experimentId: e.id });
  const fromQ = q?.cells?.length
    ? {
        perCell: Object.fromEntries(q.cells.map((c) => [c.id, { spend: c.spend, results: c.results, keyMetricValue: c.keyMetricValue }])),
        winProbability: Object.fromEntries(q.cells.filter((c) => c.winProbability !== null).map((c) => [c.id, c.winProbability as number])),
        winnerCellId: q.winner?.cellId ?? null,
        lift: q.lift ?? null,
      }
    : null;
  const res = fromQ ?? { perCell: e.results?.perCell ?? {}, winProbability: e.results?.winProbability ?? {}, winnerCellId: e.results?.winnerCellId ?? null, lift: e.results?.lift ?? null };
  const lowerBetter = e.keyMetric !== "purchase_roas";
  const cellName = (id: string) => e.cells.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <MBadge tone={STATUS_TONE[e.status]}>{e.status.charAt(0).toUpperCase() + e.status.slice(1)}</MBadge>
        <span className="text-[13px] text-(--m-ink-3)">Results updated {e.results ? fmtDateTime(e.results.updatedAt) : "when the test starts delivering"}</span>
        <div className="ml-auto flex gap-2">
          {(e.status === "running" || e.status === "scheduled") && (
            <MButton variant="outline" onClick={() => void run({ type: "meta.experiment.end", payload: { experimentId: e.id } }, { success: "Test ended" })}>
              End test
            </MButton>
          )}
          <MButton variant="outline" onClick={async () => { const r = await run<{ id: string }>({ type: "meta.experiment.duplicate", payload: { experimentId: e.id } }, { success: "Test duplicated" }); if (r.ok && r.data?.id) router.push(metaHref(accountId, `/meta/experiments/${r.data.id}`)); }}>
            Duplicate
          </MButton>
          <MButton variant="ghost" onClick={async () => { const r = await run({ type: "meta.experiment.delete", payload: { experimentId: e.id } }, { success: "Test deleted" }); if (r.ok) router.push(metaHref(accountId, "/meta/experiments")); }}>
            Delete
          </MButton>
        </div>
      </div>
      {q?.summary && !res.winnerCellId && <MBanner tone="info">{q.summary}</MBanner>}
      {res.winnerCellId && (
        <MBanner tone="success" title={`${cellName(res.winnerCellId)} is the winner`}>
          It has a {Math.round((res.winProbability[res.winnerCellId] ?? 0) * 100)}% chance of getting the best {(METRIC_LABEL[e.keyMetric] ?? e.keyMetric).toLowerCase()} if you ran the test again. Consider moving budget to the winning version.
        </MBanner>
      )}
      {e.type !== "AB_TEST" && res.lift && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <p className="text-[12px] text-(--m-ink-3)">Lift</p>
            <p className="text-[22px] font-bold">{res.lift.liftPercent.toFixed(1)}%</p>
          </Card>
          <Card className="p-4">
            <p className="text-[12px] text-(--m-ink-3)">Incremental conversions</p>
            <p className="text-[22px] font-bold">{num(res.lift.incrementalConversions)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-[12px] text-(--m-ink-3)">Confidence</p>
            <p className="text-[22px] font-bold">{Math.round(res.lift.confidence * 100)}%</p>
          </Card>
        </div>
      )}
      <Card>
        <div className={TABLE.wrap + " rounded-none border-0"}>
          <table className={TABLE.table}>
            <thead>
              <tr>
                {[e.type === "AB_TEST" ? "Version" : "Group", "Included", "Amount spent", "Results", METRIC_LABEL[e.keyMetric] ?? e.keyMetric, e.type === "AB_TEST" ? "Chance to win" : "Share"].map((h) => (
                  <th key={h} className={TABLE.th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {e.cells.map((c) => {
                const r = res.perCell[c.id];
                const p = res.winProbability[c.id] ?? null;
                const names = [...c.campaignIds.map((id) => state?.meta.campaigns[id]?.name ?? id), ...c.adSetIds.map((id) => state?.meta.adSets[id]?.name ?? id)];
                return (
                  <tr key={c.id} className={cn(TABLE.tr, res.winnerCellId === c.id && "bg-(--m-green-soft)")}>
                    <td className={TABLE.td + " font-semibold"}>
                      {res.winnerCellId === c.id && <Trophy className="mr-1 inline size-3.5 text-(--m-yellow)" />}
                      {c.name}
                      {c.isHoldout && <MBadge className="ml-1">Holdout</MBadge>}
                    </td>
                    <td className={TABLE.td + " max-w-64 text-[12px]"}>{names.join(", ") || "—"}</td>
                    <td className={TABLE.td}>{r ? money(r.spend) : "—"}</td>
                    <td className={TABLE.td}>{r ? num(r.results) : "—"}</td>
                    <td className={TABLE.td}>{r?.keyMetricValue !== null && r?.keyMetricValue !== undefined ? (e.keyMetric === "purchase_roas" ? r.keyMetricValue.toFixed(2) : money(r.keyMetricValue)) : "—"}</td>
                    <td className={TABLE.td}>
                      {e.type === "AB_TEST" ? (
                        p === null ? (
                          "—"
                        ) : (
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-24 rounded-full bg-(--m-rule-2)">
                              <div className="h-2 rounded-full bg-(--m-blue)" style={{ width: `${Math.round(p * 100)}%` }} />
                            </div>
                            {Math.round(p * 100)}%
                          </div>
                        )
                      ) : (
                        `${Math.round(c.share * 100)}%`
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-[12px] text-(--m-ink-3)">
        {lowerBetter ? "Lower" : "Higher"} {(METRIC_LABEL[e.keyMetric] ?? e.keyMetric).toLowerCase()} is better. {e.endEarlyOnWinner ? "This test ends early once a winner is found." : ""} Chance to win estimates how likely each version is to win if the test ran again.
      </p>
    </div>
  );
}
