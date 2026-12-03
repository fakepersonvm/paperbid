"use client";
// Experiments: list (status, split, goals, results with confidence intervals) with schedule / end / apply /
// convert actions, and the new experiment flow for custom experiments (Search/Display), ad variations,
// Performance Max experiments, video and Demand Gen A/B tests and AI Max experiments. Sources:
// https://support.google.com/google-ads/answer/6261395 (experiments), /6318732 (custom experiments),
// /7362458 (ad variations), /12160775 (PMax experiments). Verified 2026-11. OWNER: google ui-create.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FlaskConical, Plus } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GChoiceCard, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTextField, KeyValue, StatusDot } from "../ui";
import { safeQuery, useGHref, useGRun, useGoogle } from "../hooks";
import { CAMPAIGN_TYPES, EXPERIMENT_STATUS, addDays, type GoogleCampaignType, type GoogleExperiment, type GoogleExperimentType } from "../lib/engine";
import { gDate, pct } from "../lib/format";
import { NoAccount } from "../wizard/campaign-wizard";

const TYPES: Array<{ id: GoogleExperimentType; label: string; description: string; campaignTypes: GoogleCampaignType[] }> = [
  { id: "SEARCH_CUSTOM", label: "Custom experiment", description: "Test bidding, keywords, landing pages and more on a Search campaign", campaignTypes: ["SEARCH"] },
  { id: "DISPLAY_CUSTOM", label: "Custom experiment (Display)", description: "Test bidding and targeting on a Display campaign", campaignTypes: ["DISPLAY"] },
  { id: "AD_VARIATION", label: "Ad variations", description: "Test ad text changes across one or many campaigns with find and replace", campaignTypes: ["SEARCH"] },
  { id: "AI_MAX", label: "AI Max experiment", description: "Measure the impact of turning on AI Max for a Search campaign", campaignTypes: ["SEARCH"] },
  { id: "PERFORMANCE_MAX_UPLIFT", label: "Performance Max uplift", description: "Measure incremental conversions from adding Performance Max", campaignTypes: ["PERFORMANCE_MAX"] },
  { id: "PERFORMANCE_MAX_VS_SHOPPING", label: "Performance Max vs. Shopping", description: "Compare Performance Max with a Standard Shopping campaign", campaignTypes: ["SHOPPING"] },
  { id: "PERFORMANCE_MAX_ASSET_OPTIMIZATION", label: "Final URL expansion / asset optimization", description: "A/B test asset optimization settings in Performance Max", campaignTypes: ["PERFORMANCE_MAX"] },
  { id: "VIDEO", label: "Video experiment", description: "Compare 2 to 4 video campaigns with different ads", campaignTypes: ["VIDEO"] },
  { id: "DEMAND_GEN", label: "Demand Gen experiment", description: "A/B test creatives, audiences or bidding in Demand Gen", campaignTypes: ["DEMAND_GEN"] },
];

const METRICS = ["CLICKS", "CONVERSIONS", "CONVERSION_VALUE", "COST", "CPC", "CPA", "ROAS", "IMPRESSIONS", "CTR"] as const;
const METRIC_LABEL: Record<string, string> = { CLICKS: "Clicks", CONVERSIONS: "Conversions", CONVERSION_VALUE: "Conv. value", COST: "Cost", CPC: "Avg. CPC", CPA: "Cost / conv.", ROAS: "Conv. value / cost", IMPRESSIONS: "Impr.", CTR: "CTR" };

export function ExperimentsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const href = useGHref();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const list = Object.values(ctx.g.experiments).filter((e) => e.customerId === ctx.accountId && e.status !== "REMOVED");
  const resultOf = (e: GoogleExperiment): GoogleExperiment["result"] => e.result ?? safeQuery<{ result?: GoogleExperiment["result"] }>(ctx.state, "google.experiment.results", { experimentId: e.id })?.result ?? null;
  const verdict = (e: GoogleExperiment) => {
    const r = resultOf(e);
    if (!r) return "Not enough data yet";
    return { NOT_ENOUGH_DATA: "Not enough data yet", DIRECTIONAL: "Directional results", SIGNIFICANT_WIN: "Statistically significant: trial is better", SIGNIFICANT_LOSS: "Statistically significant: trial is worse", NO_DIFFERENCE: "No significant difference" }[r.verdict];
  };
  return (
    <GPage title="Experiments" subtitle="Test changes on a portion of your traffic before applying them" actions={<Link className="inline-flex h-9 items-center gap-1 rounded-full bg-(--g-primary) px-5 text-sm font-medium text-(--g-on-primary)" href={href("/google/aw/experiments/new")}><Plus className="size-4" /> Experiment</Link>}>
      {list.length === 0 ? (
        <GCard>
          <GEmpty icon={<FlaskConical className="size-10" />} title="Test before you commit" action={<Link className="font-medium text-(--g-primary)" href={href("/google/aw/experiments/new")}>Create an experiment</Link>}>
            Experiments split traffic between your original campaign and a trial copy, then report the difference with confidence intervals.
          </GEmpty>
        </GCard>
      ) : (
        <div className="space-y-4">
          {list.map((e) => {
            const st = EXPERIMENT_STATUS[e.status];
            const base = ctx.g.campaigns[e.baseCampaignId];
            const r = resultOf(e);
            return (
              <GCard
                key={e.id}
                title={e.name}
                description={`${TYPES.find((t) => t.id === e.type)?.label ?? e.type} · ${base?.name ?? "—"}`}
                actions={<StatusDot tone={st.tone} label={st.label} title={st.explanation} />}
              >
                <KeyValue
                  items={[
                    ["Dates", `${gDate(e.startDate)} – ${e.endDate ? gDate(e.endDate) : "No end date"}`],
                    ["Experiment split", `${e.trafficSplitPercent}% trial / ${100 - e.trafficSplitPercent}% original${e.type === "SEARCH_CUSTOM" ? ` (${e.splitType === "SEARCH_BASED" ? "search-based" : "cookie-based"})` : ""}`],
                    ["Goals", e.goals.map((g) => `${METRIC_LABEL[g.metric]} ${g.direction === "INCREASE" ? "↑" : g.direction === "DECREASE" ? "↓" : "="}`).join(", ") || "—"],
                    ["Trial campaign", e.trialCampaignId ? (ctx.g.campaigns[e.trialCampaignId]?.name ?? e.trialCampaignId) : "—"],
                    ["Results", verdict(e)],
                  ]}
                />
                {r && r.metrics.length > 0 && (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-(--g-text-2)">
                          <th className="py-1">Metric</th>
                          <th className="py-1 text-right">Original</th>
                          <th className="py-1 text-right">Trial</th>
                          <th className="py-1 text-right">Change</th>
                          <th className="py-1 text-right">Confidence interval</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.metrics.map((m) => (
                          <tr key={m.metric} className="border-t border-(--g-surface-3)">
                            <td className="py-1.5">{METRIC_LABEL[m.metric] ?? m.metric}</td>
                            <td className="py-1.5 text-right tabular-nums">{m.base.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                            <td className="py-1.5 text-right tabular-nums">{m.trial.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                            <td className={`py-1.5 text-right tabular-nums ${m.significant ? (m.relativeChange > 0 ? "text-(--g-green)" : "text-(--g-red)") : ""}`}>
                              {m.relativeChange > 0 ? "+" : ""}
                              {pct(m.relativeChange, 1)}
                              {m.significant && " *"}
                            </td>
                            <td className="py-1.5 text-right text-xs text-(--g-text-2)">
                              [{pct(m.ciLow, 1)}, {pct(m.ciHigh, 1)}] at {Math.round(m.confidence * 100)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-1 text-[11px] text-(--g-text-2)">* Statistically significant at 95% confidence. Directional results use 80% confidence.</p>
                  </div>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {e.status === "SETUP" && (
                    <GButton size="sm" variant="primary" onClick={() => void run("google.experiment.schedule", { experimentId: e.id }, { success: "Experiment scheduled", surface: "action" })}>
                      Schedule
                    </GButton>
                  )}
                  {(e.status === "ENABLED" || e.status === "SCHEDULED") && (
                    <GButton size="sm" variant="outline" onClick={() => void run("google.experiment.end", { experimentId: e.id }, { success: "Experiment ended", surface: "action" })}>
                      End experiment
                    </GButton>
                  )}
                  {(e.status === "ENABLED" || e.status === "ENDED" || e.status === "HALTED") && e.type !== "PERFORMANCE_MAX_UPLIFT" && (
                    <>
                      <GButton size="sm" variant="primary" onClick={() => window.confirm("Apply the trial changes to the original campaign?") && void run("google.experiment.apply", { experimentId: e.id, mode: "APPLY_TO_ORIGINAL" }, { success: "Changes applied to the original campaign", surface: "action" })}>
                        Apply experiment
                      </GButton>
                      {(e.type === "SEARCH_CUSTOM" || e.type === "DISPLAY_CUSTOM" || e.type === "AI_MAX") && (
                        <GButton size="sm" variant="outline" onClick={() => window.confirm("Convert the trial into a new campaign and pause the original?") && void run("google.experiment.apply", { experimentId: e.id, mode: "CONVERT_TO_NEW" }, { success: "Converted to a new campaign", surface: "action" })}>
                          Convert to new campaign
                        </GButton>
                      )}
                    </>
                  )}
                  {e.trialCampaignId && (e.status === "SETUP" || e.status === "SCHEDULED") && (
                    <Link className="inline-flex h-8 items-center rounded-full px-3 text-sm font-medium text-(--g-primary) hover:bg-(--g-hover)" href={href("/google/aw/settings", { campaignId: e.trialCampaignId })}>
                      Edit trial campaign
                    </Link>
                  )}
                  <GButton size="sm" variant="text" onClick={() => void run("google.experiment.remove", { experimentId: e.id }, { success: "Experiment removed" })}>
                    Remove
                  </GButton>
                </div>
              </GCard>
            );
          })}
        </div>
      )}
    </GPage>
  );
}

export function NewExperimentPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const href = useGHref();
  const router = useRouter();
  const [type, setType] = useState<GoogleExperimentType | null>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [base, setBase] = useState("");
  const [split, setSplit] = useState("50");
  const [splitType, setSplitType] = useState<"SEARCH_BASED" | "COOKIE_BASED">("SEARCH_BASED");
  const [sync, setSync] = useState(true);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [goals, setGoals] = useState<Array<{ metric: (typeof METRICS)[number]; direction: "INCREASE" | "DECREASE" | "NO_CHANGE" }>>([{ metric: "CONVERSIONS", direction: "INCREASE" }]);
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [field, setField] = useState<"HEADLINES" | "DESCRIPTIONS" | "FINAL_URL">("HEADLINES");
  const [arms, setArms] = useState<string[]>(["", ""]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const spec = TYPES.find((t) => t.id === type);
  const startDate = start || addDays(ctx.today, 1);
  const eligible = Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED" && !c.experiment && spec?.campaignTypes.includes(c.type));
  const shared = base ? ctx.g.budgets[ctx.g.campaigns[base]?.budgetId ?? ""]?.explicitlyShared : false;
  const multiArm = type === "VIDEO" || type === "DEMAND_GEN";
  const save = async () => {
    setErr(null);
    if (!type) return;
    if (!name.trim()) return setErr("Enter an experiment name");
    if (!multiArm && type !== "AD_VARIATION" && !base) return setErr("Select a base campaign");
    if (shared) return setErr("Campaigns with shared budgets can't be used in experiments");
    if (startDate < ctx.today) return setErr("Start date can't be before today");
    if (end && end <= startDate) return setErr("End date must be after start date");
    const n = Number(split);
    if (!(n >= 1 && n <= 99)) return setErr("Enter an experiment split between 1% and 99%");
    setBusy(true);
    const armList = arms.filter(Boolean);
    const r = await run<{ id: string }>(
      "google.experiment.create",
      {
        customerId: ctx.accountId,
        type,
        name: name.trim(),
        description: desc,
        baseCampaignId: multiArm ? armList[0] : type === "AD_VARIATION" ? (base || eligible[0]?.id) : base,
        trafficSplitPercent: n,
        splitType,
        syncEnabled: sync,
        startDate,
        endDate: end || null,
        goals,
        ...(type === "AD_VARIATION" ? { adVariation: { scope: base ? "SELECTED_CAMPAIGNS" : "ALL_CAMPAIGNS", campaignIds: base ? [base] : [], find, replace, field } } : {}),
        ...(multiArm ? { arms: armList.map((cid, i) => ({ name: `Arm ${i + 1}`, campaignIds: [cid], isControl: i === 0, trafficSplitPercent: Math.round(100 / armList.length) })) } : {}),
      },
      { success: "Experiment created", successDescription: type === "SEARCH_CUSTOM" || type === "DISPLAY_CUSTOM" ? "A trial campaign was created. Make your changes to it, then schedule the experiment." : undefined, surface: "save", quietErrors: true },
    );
    setBusy(false);
    if (!r.ok) return setErr(`${r.error?.message}${r.error?.platformCode ? ` (${r.error.platformCode})` : ""}`);
    const trial = r.data?.id ? r.state.google.experiments[r.data.id]?.trialCampaignId : null;
    router.push(trial && (type === "SEARCH_CUSTOM" || type === "DISPLAY_CUSTOM" || type === "AI_MAX") ? href("/google/aw/settings", { campaignId: trial }) : href("/google/aw/experiments"));
  };
  return (
    <GPage title="New experiment" width="narrow">
      <div className="space-y-5">
        <GCard title="Select an experiment type">
          <div className="grid gap-3 sm:grid-cols-2">
            {TYPES.map((t) => (
              <GChoiceCard key={t.id} selected={type === t.id} onSelect={() => (setType(t.id), setBase(""))} title={t.label} description={t.description} />
            ))}
          </div>
        </GCard>
        {type && (
          <GCard title="Experiment setup">
            <div className="space-y-4">
              <GTextField label="Experiment name" value={name} onChange={setName} max={1024} double={false} />
              <GTextField label="Description" optional value={desc} onChange={setDesc} double={false} />
              {!multiArm && (
                <GField label={type === "AD_VARIATION" ? "Campaigns (leave empty for all Search campaigns)" : "Base campaign"}>
                  <GSelect value={base} onChange={(e) => setBase(e.target.value)} options={[{ value: "", label: eligible.length ? (type === "AD_VARIATION" ? "All Search campaigns" : "Select a campaign") : `No eligible ${spec?.campaignTypes.map((c) => CAMPAIGN_TYPES[c].label).join("/")} campaigns` }, ...eligible.map((c) => ({ value: c.id, label: c.name }))]} />
                </GField>
              )}
              {shared && <GBanner tone="error">Campaigns with shared budgets can&apos;t be used in experiments.</GBanner>}
              {multiArm && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">Experiment arms (2 to 4 campaigns)</p>
                  {arms.map((a, i) => (
                    <GSelect key={i} value={a} onChange={(e) => setArms(arms.map((x, j) => (j === i ? e.target.value : x)))} options={[{ value: "", label: `Arm ${i + 1}${i === 0 ? " (control)" : ""}` }, ...eligible.map((c) => ({ value: c.id, label: c.name }))]} />
                  ))}
                  {arms.length < 4 && (
                    <GButton size="sm" variant="text" onClick={() => setArms([...arms, ""])}>
                      <Plus className="size-4" /> Arm
                    </GButton>
                  )}
                </div>
              )}
              {type === "AD_VARIATION" && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <GField label="Text to change">
                    <GSelect value={field} onChange={(e) => setField(e.target.value as typeof field)} options={[{ value: "HEADLINES", label: "Headlines" }, { value: "DESCRIPTIONS", label: "Descriptions" }, { value: "FINAL_URL", label: "Final URL" }]} />
                  </GField>
                  <GTextField label="Find" value={find} onChange={setFind} double={false} />
                  <GTextField label="Replace with" value={replace} onChange={setReplace} double={false} />
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <GField label="Experiment split" hint="Share of traffic sent to the trial">
                  <GInput className="w-28" suffix="%" value={split} onChange={(e) => setSplit(e.target.value)} />
                </GField>
                {type === "SEARCH_CUSTOM" && (
                  <GField label="Experiment type split">
                    <GRadio name="st" value="SEARCH_BASED" checked={splitType === "SEARCH_BASED"} onChange={() => setSplitType("SEARCH_BASED")} label="Search-based" description="Each search is randomly assigned" />
                    <GRadio name="st" value="COOKIE_BASED" checked={splitType === "COOKIE_BASED"} onChange={() => setSplitType("COOKIE_BASED")} label="Cookie-based" description="Each user sees only one version" />
                  </GField>
                )}
              </div>
              {(type === "SEARCH_CUSTOM" || type === "DISPLAY_CUSTOM") && <GCheckbox checked={sync} onChange={setSync} label="Enable sync" description="Changes to the original campaign are copied to the trial while the experiment runs" />}
              <div className="grid gap-4 sm:grid-cols-2">
                <GField label="Start date">
                  <GInput type="date" value={startDate} onChange={(e) => setStart(e.target.value)} />
                </GField>
                <GField label="End date" optional>
                  <GInput type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
                </GField>
              </div>
              <div>
                <p className="mb-1 text-sm font-medium">Experiment goals (up to 2)</p>
                {goals.map((g, i) => (
                  <div key={i} className="mb-2 flex gap-2">
                    <GSelect className="w-48" value={g.metric} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? { ...x, metric: e.target.value as typeof x.metric } : x)))} options={METRICS.map((m) => ({ value: m, label: METRIC_LABEL[m]! }))} aria-label="Metric" />
                    <GSelect className="w-36" value={g.direction} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? { ...x, direction: e.target.value as typeof x.direction } : x)))} options={[{ value: "INCREASE", label: "Increase" }, { value: "DECREASE", label: "Decrease" }, { value: "NO_CHANGE", label: "No change" }]} aria-label="Direction" />
                  </div>
                ))}
                {goals.length < 2 && (
                  <GButton size="sm" variant="text" onClick={() => setGoals([...goals, { metric: "CLICKS", direction: "INCREASE" }])}>
                    <Plus className="size-4" /> Goal
                  </GButton>
                )}
              </div>
              <p className="text-xs text-(--g-text-2)">Trial campaigns count toward your account&apos;s campaign limits. Results show once there&apos;s enough data; use at least 4–6 weeks for conversion goals.</p>
            </div>
          </GCard>
        )}
        {err && <GBanner tone="error">{err}</GBanner>}
        {type && (
          <div className="flex justify-end gap-2">
            <GButton variant="text" onClick={() => history.back()}>
              Cancel
            </GButton>
            <GButton variant="primary" loading={busy} onClick={() => void save()}>
              {type === "SEARCH_CUSTOM" || type === "DISPLAY_CUSTOM" || type === "AI_MAX" ? "Save and edit trial" : "Save"}
            </GButton>
          </div>
        )}
      </div>
    </GPage>
  );
}
