"use client";
// Campaigns table (Campaigns > Campaigns). Status bubbles with "Limited by budget" etc., inline budget edits,
// optimization score, bid strategy status, bulk Enable/Pause/Remove/Change budgets, copy, edit panel.
// Default columns from spec DEFAULT_COLUMNS.campaigns. OWNER: google ui-manage.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { spec, model, type GoogleCampaign } from "@/components/google/shell/engine";
import { CoachTip, GButton, GLinkButton, GSelect, HoverCard, MoneyInput, StatusLabel, gFocus } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { ManageFrame, scopedCampaigns, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { ReportTable, type EditTarget } from "../report-table";
import { MoneyEditor, StatusMenu } from "../inline-edit";
import { BulkButton, BulkEditMenu } from "../bulk";
import type { ColumnDef, FilterField } from "../data-table";
import { bidStrategyCell, budgetCell, campaignStatusInfo } from "../lib/entities";
import { DASH, fmtMoney, parseMoney } from "../lib/format";

export const CAMPAIGN_METRICS = spec.COLUMNS.filter((c) => c.formula && c.group !== "Quality Score").map((c) => c.id);

export function CampaignsPage() {
  return <ManageFrame>{(s) => <CampaignsView s={s} />}</ManageFrame>;
}

function CampaignsView({ s }: { s: ReadyScope }) {
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [budgetDialog, setBudgetDialog] = useState<string[] | null>(null);
  const { run } = useGoogleCommand("google.campaign.action");
  const campaigns = useMemo(() => scopedCampaigns(s), [s]);
  const drafts = Object.values(s.state.google.campaigns).filter((c) => c.customerId === s.customerId && c.isDraft && c.status !== "REMOVED");

  const attributes: ColumnDef<GoogleCampaign>[] = [
    { id: "dot", header: "", width: "w-8", render: (c) => <StatusMenu entity="campaign" id={c.id} status={c.status} /> },
    {
      id: "name",
      header: "Campaign",
      width: "min-w-56",
      sortValue: (c) => c.name.toLowerCase(),
      csv: (c) => c.name,
      render: (c) => (
        <span className="group flex items-start gap-1">
          <Link href={s.href(c.type === "PERFORMANCE_MAX" ? "/google/aw/assetgroups" : c.type === "LOCAL_SERVICES" ? "/google/aw/leads" : "/google/aw/adgroups", { campaignId: c.id, adGroupId: null })} className={cn("font-medium text-(--g-primary) hover:underline", gFocus)}>
            {c.name}
          </Link>
          <button type="button" aria-label={`Edit ${c.name}`} onClick={() => setEdit({ entity: "campaign", id: c.id })} className={cn("rounded p-0.5 text-(--g-text-3) opacity-0 hover:bg-(--g-hover) group-hover:opacity-100 focus-visible:opacity-100", gFocus)}>
            <Pencil className="size-3.5" aria-hidden="true" />
          </button>
          {c.experiment?.role === "TRIAL" && <span className="rounded bg-(--g-surface-3) px-1 text-[11px] text-(--g-text-2)">Experiment</span>}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      description: "Whether your campaign can show ads, and what's limiting it",
      width: "min-w-44",
      sortValue: (c) => campaignStatusInfo(s.state, c).label,
      csv: (c) => campaignStatusInfo(s.state, c).label,
      render: (c) => {
        const st = campaignStatusInfo(s.state, c);
        const a = st.action;
        return (
          <StatusLabel
            tone={st.tone}
            label={st.label}
            details={st.details}
            footer={
              a?.kind === "RAISE_BUDGET" ? (
                <GButton size="sm" variant="primary" onClick={() => void run({ type: "google.budget.update", payload: { budgetId: a.budgetId, amount: a.recommendedAmount } }, { success: "Budget updated" })}>
                  Raise budget to {fmtMoney(a.recommendedAmount)}/day
                </GButton>
              ) : a?.kind === "EDIT_BID_STRATEGY" ? (
                <GButton size="sm" variant="outline" onClick={() => setEdit({ entity: "campaign", id: c.id })}>
                  Edit bid strategy
                </GButton>
              ) : a?.kind === "VERIFY_ADVERTISER" ? (
                <GLinkButton href={s.href("/google/aw/billing/verification")} variant="primary">
                  Complete verification
                </GLinkButton>
              ) : a?.kind === "FIX_BILLING" ? (
                <GLinkButton href={s.href("/google/aw/billing/summary")} variant="primary">
                  Fix billing
                </GLinkButton>
              ) : a?.kind === "VIEW_POLICY" ? (
                <GLinkButton href={s.href("/google/aw/ads", { campaignId: c.id })} variant="text">
                  View ads
                </GLinkButton>
              ) : null
            }
          />
        );
      },
    },
    {
      id: "budget",
      header: "Budget",
      description: "Average daily budget or campaign total budget",
      align: "right",
      sortValue: (c) => s.state.google.budgets[c.budgetId]?.amount ?? s.state.google.budgets[c.budgetId]?.totalAmount ?? null,
      csv: (c) => budgetCell(s.state.google.budgets[c.budgetId]).text,
      render: (c) => <BudgetCell s={s} c={c} />,
    },
    {
      id: "optimizationScore",
      header: "Optimization score",
      description: "Estimate of how well your campaign is set to perform",
      align: "right",
      sortValue: (c) => c.serving.optimizationScore,
      csv: (c) => (c.serving.optimizationScore == null ? DASH : `${(c.serving.optimizationScore * 100).toFixed(1)}%`),
      render: (c) => <OptScore s={s} c={c} />,
    },
    { id: "campaignType", header: "Campaign type", sortValue: (c) => spec.CAMPAIGN_TYPE_LABEL[c.type], csv: (c) => spec.CAMPAIGN_TYPE_LABEL[c.type], render: (c) => <CampaignTypeCell c={c} /> },
    {
      id: "bidStrategyType",
      header: "Bid strategy type",
      description: "Bid strategy and its status",
      width: "min-w-44",
      sortValue: (c) => bidStrategyCell(s.state, c).label,
      csv: (c) => bidStrategyCell(s.state, c).label,
      render: (c) => {
        const b = bidStrategyCell(s.state, c);
        return (
          <span className="block">
            {b.label}
            {b.target && <span className="block text-xs text-(--g-text-2)">{b.target}</span>}
            {b.status && (
              <HoverCard content={<span className="block text-(--g-text-2)">{b.detail}</span>}>
                <span tabIndex={0} className={cn("block text-xs underline decoration-dotted underline-offset-4", b.status === "Misconfigured" ? "text-(--g-red)" : "text-(--g-text-2)", gFocus)}>
                  {b.status}
                </span>
              </HoverCard>
            )}
          </span>
        );
      },
    },
  ];

  const filterFields: FilterField<GoogleCampaign>[] = [
    { id: "name", label: "Campaign name", kind: "text", get: (c) => c.name },
    { id: "type", label: "Campaign type", kind: "enum", options: (Object.keys(spec.CAMPAIGN_TYPE_LABEL) as Array<keyof typeof spec.CAMPAIGN_TYPE_LABEL>).map((t) => ({ id: t, label: spec.CAMPAIGN_TYPE_LABEL[t] })), get: (c) => c.type },
    {
      id: "primaryStatus",
      label: "Campaign status",
      kind: "enum",
      options: Object.entries(spec.CAMPAIGN_PRIMARY_STATUS).map(([id, d]) => ({ id, label: d.label })),
      get: (c) => model.campaignPrimaryStatus(s.state, c.id).status,
    },
    { id: "bid", label: "Bid strategy type", kind: "enum", options: Object.values(spec.BID_STRATEGIES).map((b) => ({ id: b.type, label: b.label })), get: (c) => c.bidding.type },
  ];

  const totalBudget = campaigns.filter((c) => c.status === "ENABLED").reduce((n, c) => n + (s.state.google.budgets[c.budgetId]?.period === "DAILY" ? (s.state.google.budgets[c.budgetId]?.amount ?? 0) : 0), 0);
  const limited = campaigns.filter((c) => c.status === "ENABLED" && c.serving.limitedByBudget).length;

  return (
    <>
      <PageHeader
        scope={s}
        title="Campaigns"
        actions={
          <GLinkButton href={s.href("/google/aw/campaigns/new")} variant="primary">
            <Plus className="size-4" aria-hidden="true" /> New campaign
          </GLinkButton>
        }
        subtitle={drafts.length ? <a href="#campaign-drafts" className="text-(--g-primary) hover:underline">{drafts.length} draft{drafts.length === 1 ? "" : "s"} in progress</a> : undefined}
      />
      <div className="space-y-2 px-4 pb-3 sm:px-6">
        {drafts.length > 0 && <DraftsCard s={s} drafts={drafts} run={run} />}
        {campaigns.length === 0 && (
          <CoachTip title="Start here">
            Every Google Ads account starts with a campaign. Pick an objective, choose a campaign type (Search is the easiest to learn), set a daily budget and publish. Delivery starts once your ads pass review, usually within a day.
          </CoachTip>
        )}
        {limited > 0 && (
          <CoachTip title="Limited by budget" learnMore="https://support.google.com/google-ads/answer/2375454">
            {limited} campaign{limited === 1 ? " is" : "s are"} limited by budget. Hover the Status to see Google&apos;s recommended budget. Your average daily budget can be spent up to 2x on busy days, but never more than 30.4x in a month.
          </CoachTip>
        )}
      </div>
      <ReportTable
        scope={s}
        tableId="campaigns"
        title="Campaigns"
        rows={campaigns}
        rowKey={(c) => c.id}
        statusOf={(c) => c.status}
        keyOf={(r) => r.campaignId}
        campaignIds={s.campaignId ? new Set([s.campaignId]) : null}
        attributes={attributes}
        fixed={["dot", "name"]}
        defaultColumns={spec.DEFAULT_COLUMNS.campaigns}
        available={["status", "budget", "optimizationScore", "campaignType", "bidStrategyType", ...CAMPAIGN_METRICS]}
        filterFields={filterFields}
        totalsLabel="Total: Campaigns"
        totalCells={{ budget: <span className="tabular-nums">{fmtMoney(totalBudget)}/day</span> }}
        empty={
          <span>
            You don&apos;t have any campaigns yet.{" "}
            <Link href={s.href("/google/aw/campaigns/new")} className="text-(--g-primary) hover:underline">
              Create a campaign
            </Link>
          </span>
        }
        bulkActions={(ids, clear) => (
          <>
            <BulkEditMenu entity="campaign" ids={ids} clear={clear} extra={[{ label: "Change budgets", onSelect: () => setBudgetDialog(ids) }]} />
            {ids.length === 1 && <BulkButton onClick={() => void run({ type: "google.campaign.copy", payload: { campaignId: ids[0], status: "PAUSED" } }, { success: "Campaign copied", successDescription: "The copy is paused. Review it before enabling." })}>Copy</BulkButton>}
          </>
        )}
        edit={edit}
        onCloseEdit={() => setEdit(null)}
      />
      {budgetDialog && <ChangeBudgetsDialog s={s} ids={budgetDialog} onClose={() => setBudgetDialog(null)} />}
    </>
  );
}

function CampaignTypeCell({ c }: { c: GoogleCampaign }) {
  const sub = c.subtype !== "STANDARD" ? spec.subtypeSpec(c.type, c.subtype)?.label : null;
  return (
    <span className="block">
      {spec.CAMPAIGN_TYPE_LABEL[c.type]}
      {sub && <span className="block text-xs text-(--g-text-2)">{sub}</span>}
      {c.type === "SEARCH" && c.search?.aiMax.enabled && <span className="block text-xs text-(--g-text-2)">AI Max</span>}
      {c.type === "LOCAL_SERVICES" && <span className="block text-xs text-(--g-text-2)">Pay per lead</span>}
    </span>
  );
}

function OptScore({ s, c }: { s: ReadyScope; c: GoogleCampaign }) {
  const v = c.serving.optimizationScore;
  if (v == null || !spec.OPTIMIZATION_SCORE.campaignTypes.includes(c.type) || c.status === "REMOVED") return <span className="text-(--g-text-3)">{DASH}</span>;
  return (
    <Link href={s.href("/google/aw/recommendations", { campaignId: c.id })} className={cn("inline-flex items-center justify-end gap-2 rounded tabular-nums text-(--g-primary) hover:underline", gFocus)}>
      {(v * 100).toFixed(1)}%
      <span aria-hidden="true" className="h-1 w-10 overflow-hidden rounded-full bg-(--g-surface-3)">
        <span className="block h-full bg-(--g-primary)" style={{ width: `${Math.round(v * 100)}%` }} />
      </span>
    </Link>
  );
}

function BudgetCell({ s, c }: { s: ReadyScope; c: GoogleCampaign }) {
  const b = s.state.google.budgets[c.budgetId];
  const cell = budgetCell(b);
  if (!b || c.status === "REMOVED") return <span className="tabular-nums">{cell.text}</span>;
  const isTotal = b.period === "CUSTOM_PERIOD";
  const spent = isTotal ? b.serving.spentTotal : b.serving.spentThisMonth;
  return (
    <span className="block">
      <MoneyEditor
        label={isTotal ? "Campaign total budget" : "Average daily budget"}
        surface="google.campaign.save"
        display={cell.text}
        value={cell.amount}
        suffix={isTotal ? "total" : "/day"}
        help={
          <>
            {isTotal ? (
              <>Spent so far: {fmtMoney(spent)}. The total can&apos;t be lower than what&apos;s already spent.</>
            ) : (
              <>
                On some days you might spend up to {spec.DAILY_BUDGET.maxDailyOverdeliveryMultiplier}x your average daily budget ({fmtMoney(model.maxDailyCharge(b.amount ?? 0))}), but you won&apos;t pay more than {spec.DAILY_BUDGET.monthlyChargeLimitMultiplier}x (
                {fmtMoney(model.monthlyChargeLimit(b.amount ?? 0))}) in a calendar month. Spent this month: {fmtMoney(spent)}.
              </>
            )}
            {b.explicitlyShared && <span className="mt-1 block font-medium">This is a shared budget. Changes apply to every campaign that uses it.</span>}
            {b.serving.recommendedAmount != null && b.serving.limited && <span className="mt-1 block">Recommended budget: {fmtMoney(b.serving.recommendedAmount)}/day</span>}
          </>
        }
        onSave={(v, run) => run({ type: "google.budget.update", payload: isTotal ? { budgetId: b.id, totalAmount: v } : { budgetId: b.id, amount: v } }, { success: "Budget updated" })}
      />
      {b.explicitlyShared && <span className="block text-xs text-(--g-text-2)">{b.name} (Shared)</span>}
      {c.serving.limitedByBudget && <span className="block text-xs text-(--g-yellow)">Limited</span>}
    </span>
  );
}

function ChangeBudgetsDialog({ s, ids, onClose }: { s: ReadyScope; ids: string[]; onClose: () => void }) {
  const [mode, setMode] = useState<"SET" | "INCREASE_PCT" | "DECREASE_PCT">("SET");
  const [value, setValue] = useState("");
  const { run, hang } = useGoogleCommand("google.campaign.save");
  const budgets = [...new Set(ids.map((id) => s.state.google.campaigns[id]?.budgetId).filter((x): x is string => !!x))].map((id) => s.state.google.budgets[id]).filter((b) => !!b && b.period === "DAILY");
  const n = parseMoney(value);
  const next = (amt: number) => Math.max(0.01, Math.round((mode === "SET" ? n : mode === "INCREASE_PCT" ? amt * (1 + n / 100) : amt * (1 - n / 100)) * 100) / 100);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Change budgets"
      description={`${budgets.length} daily budget${budgets.length === 1 ? "" : "s"} will change. Campaign total budgets aren't affected.`}
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton
            variant="primary"
            disabled={!Number.isFinite(n) || n <= 0 || hang.pending}
            onClick={async () => {
              const r = await run(
                budgets.map((b) => ({ type: "google.budget.update", payload: { budgetId: b.id, amount: next(b.amount ?? 0) } })),
                { success: `Updated ${budgets.length} budget${budgets.length === 1 ? "" : "s"}` },
              );
              if (r?.every((x) => x.ok)) onClose();
            }}
          >
            Apply
          </GButton>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <GSelect aria-label="Action" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="w-full">
          <option value="SET">Set new budgets</option>
          <option value="INCREASE_PCT">Increase budgets by percentage</option>
          <option value="DECREASE_PCT">Decrease budgets by percentage</option>
        </GSelect>
        {mode === "SET" ? <MoneyInput label="New budget" value={value} onChange={setValue} /> : <input aria-label="Percentage" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="h-9 w-full rounded border border-(--g-border-strong) bg-(--g-surface) px-3" placeholder="%" />}
        {Number.isFinite(n) && n > 0 && (
          <ul className="max-h-40 space-y-1 overflow-y-auto text-[13px] text-(--g-text-2)">
            {budgets.map((b) => (
              <li key={b.id}>
                {b.name}: {fmtMoney(b.amount)} → <span className="font-medium text-(--g-text)">{fmtMoney(next(b.amount ?? 0))}</span>/day
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** Saved campaign drafts (google.campaign.create draft:true): publish (google.campaign.publishDraft) or remove. */
function DraftsCard({ s, drafts, run }: { s: ReadyScope; drafts: GoogleCampaign[]; run: ReturnType<typeof useGoogleCommand>["run"] }) {
  const [budgets, setBudgets] = useState<Record<string, string>>({});
  return (
    <section id="campaign-drafts" aria-label="Campaign drafts" className="rounded-lg border border-(--g-border) bg-(--g-surface)">
      <h2 className="border-b border-(--g-border) px-4 py-2 text-sm font-medium">Drafts ({drafts.length})</h2>
      <ul className="divide-y divide-(--g-border)">
        {drafts.map((c) => {
          const b = s.state.google.budgets[c.budgetId];
          const needsBudget = b?.period === "DAILY" && b.amount == null;
          const amount = parseMoney(budgets[c.id] ?? "");
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{c.name}</span>
                <span className="ml-2 text-xs text-(--g-text-2)">{spec.CAMPAIGN_TYPE_LABEL[c.type]} · saved {c.updatedAt.slice(0, 10)}</span>
              </span>
              {needsBudget && <MoneyInput label={`Average daily budget for ${c.name}`} className="w-28" value={budgets[c.id] ?? ""} onChange={(v) => setBudgets({ ...budgets, [c.id]: v })} />}
              <GLinkButton href={s.href("/google/aw/settings", { campaignId: c.id })} variant="text">
                Edit
              </GLinkButton>
              <GButton
                size="sm"
                variant="primary"
                disabled={needsBudget && (amount === null || !Number.isFinite(amount) || amount <= 0)}
                onClick={() => void run({ type: "google.campaign.publishDraft", payload: { campaignId: c.id, status: "ENABLED", ...(needsBudget && amount ? { budgetAmount: amount } : {}) } }, { success: "Campaign published", successDescription: "Your ads are now under review." })}
              >
                Publish
              </GButton>
              <GButton size="sm" variant="text" onClick={() => void run({ type: "google.campaign.remove", payload: { ids: [c.id] } }, { success: "Draft removed" })}>
                Remove
              </GButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
