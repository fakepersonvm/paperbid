"use client";
// OWNER: meta ui-create. Automated rules (Ads Manager > Rules): apply to all active or selected
// campaigns / ad sets / ads; actions turn on/off, notify, adjust daily or lifetime budget, adjust
// manual bid; conditions on metrics over a time range; schedule continuously, daily or custom; run now;
// history of actions taken. Rules change entities directly (not drafts), like Meta.
// Sources (verified 2026-11): spec/tools.ts RULE_*; https://www.facebook.com/business/help/1188085964605553

import { useMemo, useState } from "react";
import { History, Play, Plus, Trash2 } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { useMetaRun } from "@/lib/meta/create/hooks";
import { fmtDateTime } from "@/lib/meta/create/format";
import {
  RULE_ACTIONS,
  RULE_LIMITS,
  RULE_METRICS,
  RULE_OPERATORS,
  RULE_SCHEDULES,
  RULE_TIME_RANGES,
  adSetsOf,
  adsOf,
  campaignsOf,
  type MetaAutomatedRule,
  type MetaLevel,
  type MetaRuleAction,
  type MetaRuleCondition,
  type MetaRuleMetric,
} from "@/lib/meta/create/engine";
import { AccountGate, Card, MetaToolPage } from "../ui/page-shell";
import { MBadge, MBanner, MButton, MCheckbox, MDialog, MEmpty, MField, MNumberInput, MRadio, MSelect, MTextInput, MToggle, TABLE } from "../ui/primitives";

const METRIC_LABEL: Record<MetaRuleMetric, string> = {
  spend: "Spent",
  results: "Results",
  cost_per_result: "Cost per result",
  impressions: "Impressions",
  reach: "Reach",
  frequency: "Frequency",
  cpm: "CPM",
  link_clicks: "Link clicks",
  cpc_link: "CPC (cost per link click)",
  ctr_link: "CTR (link click-through rate)",
  purchases: "Purchases",
  cost_per_purchase: "Cost per purchase",
  purchase_roas: "Purchase ROAS",
  leads: "Leads",
  cost_per_lead: "Cost per lead",
  lifetime_spend: "Lifetime spent",
  hours_since_creation: "Hours since creation",
  daily_budget: "Daily budget",
};
const OP_LABEL: Record<string, string> = { GREATER_THAN: "is greater than", LESS_THAN: "is smaller than", EQUAL: "is equal to", IN_RANGE: "is between", NOT_IN_RANGE: "is not between" };
const RANGE_LABEL: Record<string, string> = { TODAY: "Today", YESTERDAY: "Yesterday", LAST_2_DAYS: "Last 2 days", LAST_3_DAYS: "Last 3 days", LAST_7_DAYS: "Last 7 days", LAST_14_DAYS: "Last 14 days", LAST_30_DAYS: "Last 30 days", LIFETIME: "Maximum" };
const LEVEL_LABEL: Record<MetaLevel, string> = { campaign: "All active campaigns", adset: "All active ad sets", ad: "All active ads" };
const MONEY_METRICS = new Set(["spend", "cost_per_result", "cpm", "cpc_link", "cost_per_purchase", "cost_per_lead", "lifetime_spend", "daily_budget"]);

type Draft = Omit<MetaAutomatedRule, "id" | "accountId" | "status" | "createdAt" | "updatedAt" | "runRequestedAt" | "lastEvaluatedAt" | "history">;

const blank = (): Draft => ({
  name: "",
  applyTo: { level: "adset", mode: "all_active", entityIds: [] },
  action: { type: "TURN_OFF", amount: null, unit: null, maxBudget: null, minBudget: null, frequencyHours: null },
  conditions: [{ metric: "lifetime_spend", operator: "GREATER_THAN", value: 50, value2: null }, { metric: "results", operator: "LESS_THAN", value: 1, value2: null }],
  timeRange: "LIFETIME",
  attributionWindow: "7d_click_1d_view",
  schedule: { type: "CONTINUOUSLY", custom: [] },
  notify: { onAction: true, dailyDigest: false },
});

export function RulesPage() {
  return (
    <MetaToolPage tool="Ads Manager" title="Automated rules" subtitle="Automatically check your campaigns, ad sets and ads and update them or notify you when conditions are met.">
      <AccountGate>{(accountId) => <Body accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function Body({ accountId }: { accountId: string }) {
  const state = useSimState();
  const run = useMetaRun();
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const rules = Object.values(state?.meta.rules ?? {}).filter((r) => r.accountId === accountId && r.status !== "DELETED").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const hist = historyFor ? state?.meta.rules[historyFor] : null;
  const nameOf = (id: string) => state?.meta.campaigns[id]?.name ?? state?.meta.adSets[id]?.name ?? state?.meta.ads[id]?.name ?? id;
  return (
    <div className="space-y-4">
      <MButton variant="success" icon={<Plus className="size-4" />} disabled={rules.length >= RULE_LIMITS.maxRulesPerAccount} onClick={() => setEditing({ id: null, draft: blank() })}>
        Create rule
      </MButton>
      <Card>
        {rules.length === 0 ? (
          <MEmpty title="No rules yet" body="Example: turn off ad sets that have spent more than $50 with no results. Rules run on the schedule you choose and change your ads directly." />
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  {["On/off", "Rule name", "Applied to", "Action", "Conditions", "Last run", ""].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <MToggle checked={r.status === "ACTIVE"} label={`Turn ${r.name} ${r.status === "ACTIVE" ? "off" : "on"}`} onChange={(v) => void run({ type: "meta.rule.setStatus", payload: { ruleId: r.id, status: v ? "ACTIVE" : "INACTIVE" } })} />
                    </td>
                    <td className={TABLE.td}>
                      <p className="font-semibold">{r.name}</p>
                      <p className="text-[11px] text-(--m-ink-3)">{RULE_SCHEDULES.find((s) => s.id === r.schedule.type)?.label} · {RANGE_LABEL[r.timeRange]}</p>
                    </td>
                    <td className={TABLE.td}>{r.applyTo.mode === "all_active" ? LEVEL_LABEL[r.applyTo.level] : `${r.applyTo.entityIds.length} selected ${r.applyTo.level === "adset" ? "ad sets" : `${r.applyTo.level}s`}`}</td>
                    <td className={TABLE.td}>
                      {RULE_ACTIONS.find((a) => a.id === r.action.type)?.label.replace(" by", "")}
                      {r.action.amount !== null && ` ${r.action.unit === "PERCENT" ? `${r.action.amount}%` : `$${r.action.amount}`}`}
                    </td>
                    <td className={TABLE.td + " text-[12px]"}>
                      {r.conditions.map((c, i) => (
                        <p key={i}>
                          {METRIC_LABEL[c.metric]} {OP_LABEL[c.operator]} {MONEY_METRICS.has(c.metric) ? "$" : ""}
                          {c.value}
                          {c.value2 !== null ? ` and ${c.value2}` : ""}
                        </p>
                      ))}
                    </td>
                    <td className={TABLE.td}>{r.lastEvaluatedAt ? fmtDateTime(r.lastEvaluatedAt) : "Not run yet"}</td>
                    <td className={TABLE.td + " whitespace-nowrap text-right"}>
                      <MButton size="xs" variant="ghost" icon={<Play className="size-3.5" />} onClick={() => void run({ type: "meta.rule.runNow", payload: { ruleId: r.id } }, { success: "Rule will run at the next check", successDescription: "Fast-forward the sim clock to see results." })}>
                        Run
                      </MButton>
                      <MButton size="xs" variant="ghost" icon={<History className="size-3.5" />} onClick={() => setHistoryFor(r.id)}>
                        History
                      </MButton>
                      <MButton size="xs" variant="ghost" onClick={() => setEditing({ id: r.id, draft: { name: r.name, applyTo: r.applyTo, action: r.action, conditions: r.conditions, timeRange: r.timeRange, attributionWindow: r.attributionWindow, schedule: r.schedule, notify: r.notify } })}>
                        Edit
                      </MButton>
                      <MButton size="xs" variant="ghost" onClick={() => void run({ type: "meta.rule.delete", payload: { ruleId: r.id } }, { success: "Rule deleted" })}>
                        Delete
                      </MButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && <RuleDialog accountId={accountId} id={editing.id} initial={editing.draft} onClose={() => setEditing(null)} />}
      <MDialog open={!!hist} onClose={() => setHistoryFor(null)} title={`History: ${hist?.name ?? ""}`} width="max-w-2xl" footer={<MButton onClick={() => setHistoryFor(null)}>Close</MButton>}>
        {!hist?.history.length ? (
          <p className="py-6 text-center text-[13px] text-(--m-ink-3)">This rule hasn&apos;t run yet.</p>
        ) : (
          <ul className="divide-y divide-(--m-rule-2)">
            {[...hist.history].reverse().map((h, i) => (
              <li key={i} className="py-2.5 text-[13px]">
                <p className="font-semibold">{fmtDateTime(h.at)}</p>
                <p className="text-(--m-ink-2)">{h.matched.length} item{h.matched.length === 1 ? "" : "s"} matched the conditions</p>
                {h.actionsTaken.map((a, j) => (
                  <p key={j} className="text-[12px] text-(--m-ink-3)">
                    {nameOf(a.entityId)}: {a.result}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </MDialog>
    </div>
  );
}

function RuleDialog({ accountId, id, initial, onClose }: { accountId: string; id: string | null; initial: Draft; onClose: () => void }) {
  const state = useSimState();
  const run = useMetaRun();
  const [d, setD] = useState<Draft>(initial);
  const [error, setError] = useState<string | null>(null);
  const entities = useMemo(() => {
    if (!state) return [];
    const cs = campaignsOf(state, accountId).filter((c) => c.publishedAt);
    if (d.applyTo.level === "campaign") return cs.map((c) => ({ id: c.id, name: c.name }));
    const sets = cs.flatMap((c) => adSetsOf(state, c.id).filter((s) => s.publishedAt));
    if (d.applyTo.level === "adset") return sets.map((s) => ({ id: s.id, name: s.name }));
    return sets.flatMap((s) => adsOf(state, s.id).filter((a) => a.publishedAt).map((a) => ({ id: a.id, name: a.name })));
  }, [state, accountId, d.applyTo.level]);
  const action = d.action;
  const needsAmount = action.type.includes("BUDGET") || action.type.includes("BID");
  const setCond = (i: number, c: Partial<MetaRuleCondition>) => setD({ ...d, conditions: d.conditions.map((x, j) => (j === i ? { ...x, ...c } : x)) });
  const save = async () => {
    setError(null);
    const payload = { accountId, ...d, name: d.name.trim() || "Untitled rule" };
    const r = await run(id ? { type: "meta.rule.update", payload: { ruleId: id, ...payload } } : { type: "meta.rule.create", payload }, { quiet: true, success: id ? "Rule updated" : "Rule created" });
    if (r.ok) onClose();
    else setError(r.error?.message ?? "Couldn't save the rule.");
  };
  return (
    <MDialog
      open
      onClose={onClose}
      title={id ? "Edit rule" : "Create rule"}
      width="max-w-2xl"
      footer={
        <>
          <MButton onClick={onClose}>Cancel</MButton>
          <MButton variant="primary" disabled={d.conditions.length === 0} onClick={() => void save()}>
            {id ? "Save" : "Create"}
          </MButton>
        </>
      }
    >
      <div className="space-y-4">
        {error && <MBanner tone="error">{error}</MBanner>}
        <MField label="Rule name">
          <MTextInput value={d.name} debounceMs={0} placeholder="Example: Turn off ad sets with no results" onCommit={(name) => setD({ ...d, name })} />
        </MField>
        <MField label="Apply rule to">
          <div className="space-y-2">
            <MSelect value={`${d.applyTo.mode}:${d.applyTo.level}`} onChange={(e) => { const [mode, level] = e.target.value.split(":") as ["all_active" | "selected", MetaLevel]; setD({ ...d, applyTo: { mode, level, entityIds: [] } }); }} options={(["campaign", "adset", "ad"] as MetaLevel[]).flatMap((l) => [{ value: `all_active:${l}`, label: LEVEL_LABEL[l] }, { value: `selected:${l}`, label: `Selected ${l === "adset" ? "ad sets" : `${l}s`}` }])} />
            {d.applyTo.mode === "selected" && (
              <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-(--m-rule) p-2">
                {entities.length === 0 && <p className="text-[12px] text-(--m-ink-3)">No published items at this level yet.</p>}
                {entities.map((e) => (
                  <MCheckbox key={e.id} checked={d.applyTo.entityIds.includes(e.id)} onChange={(v) => setD({ ...d, applyTo: { ...d.applyTo, entityIds: v ? [...d.applyTo.entityIds, e.id] : d.applyTo.entityIds.filter((x) => x !== e.id) } })} label={e.name} />
                ))}
              </div>
            )}
          </div>
        </MField>
        <MField label="Action">
          <div className="space-y-2">
            <MSelect value={action.type} onChange={(e) => { const t = e.target.value as MetaRuleAction; const amt = t.includes("BUDGET") || t.includes("BID"); setD({ ...d, action: { ...action, type: t, amount: amt ? action.amount ?? 20 : null, unit: amt ? action.unit ?? "PERCENT" : null, frequencyHours: amt ? action.frequencyHours ?? RULE_LIMITS.minBudgetChangeFrequencyHours : null } }); }} options={RULE_ACTIONS.filter((a) => d.applyTo.level === "ad" ? !a.id.includes("BUDGET") && !a.id.includes("BID") : true).map((a) => ({ value: a.id, label: a.label }))} />
            {needsAmount && (
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex gap-2">
                  <MNumberInput value={action.amount} min={0} onCommit={(v) => setD({ ...d, action: { ...action, amount: v } })} />
                  <MSelect className="w-28" value={action.unit ?? "PERCENT"} onChange={(e) => setD({ ...d, action: { ...action, unit: e.target.value as "PERCENT" | "AMOUNT" } })} options={[{ value: "PERCENT", label: "%" }, { value: "AMOUNT", label: "$" }]} />
                </div>
                <MField label={action.type.startsWith("INCREASE") ? "Maximum budget cap" : "Minimum budget floor"} optional>
                  <MNumberInput value={action.type.startsWith("INCREASE") ? action.maxBudget : action.minBudget} prefix="$" min={0} onCommit={(v) => setD({ ...d, action: { ...action, ...(action.type.startsWith("INCREASE") ? { maxBudget: v } : { minBudget: v }) } })} />
                </MField>
                <MField label="Action frequency" hint="How often this action can happen to the same item.">
                  <MSelect value={String(action.frequencyHours ?? 12)} onChange={(e) => setD({ ...d, action: { ...action, frequencyHours: Number(e.target.value) } })} options={[12, 24, 48, 72, 168].map((h) => ({ value: String(h), label: h >= 24 ? `Once every ${h / 24} day${h === 24 ? "" : "s"}` : `Once every ${h} hours` }))} />
                </MField>
              </div>
            )}
          </div>
        </MField>
        <MField label="Conditions" hint="ALL of the following match.">
          <div className="space-y-2">
            {d.conditions.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <MSelect className="w-52" value={c.metric} onChange={(e) => setCond(i, { metric: e.target.value as MetaRuleMetric })} options={RULE_METRICS.map((m) => ({ value: m, label: METRIC_LABEL[m] }))} />
                <MSelect className="w-40" value={c.operator} onChange={(e) => setCond(i, { operator: e.target.value as MetaRuleCondition["operator"], value2: e.target.value.includes("RANGE") ? c.value2 ?? c.value * 2 : null })} options={RULE_OPERATORS.map((o) => ({ value: o, label: OP_LABEL[o] ?? o }))} />
                <MNumberInput className="w-28" value={c.value} prefix={MONEY_METRICS.has(c.metric) ? "$" : undefined} onCommit={(v) => setCond(i, { value: v ?? 0 })} />
                {c.operator.includes("RANGE") && <MNumberInput className="w-28" value={c.value2} prefix={MONEY_METRICS.has(c.metric) ? "$" : undefined} onCommit={(v) => setCond(i, { value2: v })} />}
                <button type="button" aria-label="Remove condition" onClick={() => setD({ ...d, conditions: d.conditions.filter((_, j) => j !== i) })} className="text-(--m-ink-3) hover:text-(--m-red)">
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
            <MButton size="sm" variant="link" icon={<Plus className="size-4" />} onClick={() => setD({ ...d, conditions: [...d.conditions, { metric: "cost_per_result", operator: "GREATER_THAN", value: 20, value2: null }] })}>
              Add condition
            </MButton>
          </div>
        </MField>
        <div className="grid gap-3 sm:grid-cols-2">
          <MField label="Time range" hint="The days of data the conditions use.">
            <MSelect value={d.timeRange} onChange={(e) => setD({ ...d, timeRange: e.target.value as Draft["timeRange"] })} options={RULE_TIME_RANGES.map((t) => ({ value: t, label: RANGE_LABEL[t] ?? t }))} />
          </MField>
          <MField label="Attribution window">
            <MSelect value={d.attributionWindow} onChange={(e) => setD({ ...d, attributionWindow: e.target.value as Draft["attributionWindow"] })} options={[{ value: "7d_click_1d_view", label: "7-day click or 1-day view" }, { value: "7d_click", label: "7-day click" }, { value: "1d_click", label: "1-day click" }]} />
          </MField>
        </div>
        <MField label="Schedule">
          <div className="space-y-2">
            {RULE_SCHEDULES.map((s) => (
              <MRadio key={s.id} name="sched" checked={d.schedule.type === s.id} onChange={() => setD({ ...d, schedule: { type: s.id, custom: s.id === "CUSTOM" ? d.schedule.custom.length ? d.schedule.custom : [{ days: [1, 2, 3, 4, 5], startMinute: 9 * 60, endMinute: 10 * 60 }] : [] } })} label={s.label} description={s.description} />
            ))}
            {d.schedule.type === "CUSTOM" && (
              <div className="flex flex-wrap items-center gap-2 pl-6 text-[13px]">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, i) => {
                  const on = d.schedule.custom[0]?.days.includes(i);
                  return (
                    <button key={day} type="button" onClick={() => { const c = d.schedule.custom[0] ?? { days: [], startMinute: 540, endMinute: 600 }; setD({ ...d, schedule: { type: "CUSTOM", custom: [{ ...c, days: on ? c.days.filter((x) => x !== i) : [...c.days, i].sort() }] } }); }} className={`rounded-full border px-2.5 py-0.5 text-[12px] ${on ? "border-(--m-blue) bg-(--m-blue-soft) text-(--m-sel-ink)" : "border-(--m-rule) text-(--m-ink-3)"}`}>
                      {day}
                    </button>
                  );
                })}
                <span>at</span>
                <MSelect className="w-28" value={String((d.schedule.custom[0]?.startMinute ?? 540) / 60)} onChange={(e) => { const c = d.schedule.custom[0] ?? { days: [1], startMinute: 540, endMinute: 600 }; const h = Number(e.target.value); setD({ ...d, schedule: { type: "CUSTOM", custom: [{ ...c, startMinute: h * 60, endMinute: (h + 1) * 60 }] } }); }} options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "AM" : "PM"}` }))} />
              </div>
            )}
          </div>
        </MField>
        <MField label="Notification">
          <MCheckbox checked={d.notify.onAction} onChange={(v) => setD({ ...d, notify: { ...d.notify, onAction: v } })} label="On Facebook (Ads Manager notifications)" description="Get a notification when the rule takes action or its conditions are met." />
        </MField>
        <MBadge tone="yellow">Rules change your ads directly. They aren&apos;t saved as drafts.</MBadge>
      </div>
    </MDialog>
  );
}
