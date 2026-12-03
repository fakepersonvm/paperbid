"use client";
// Budget column with inline editing (click the amount, type, Save). Like Ads Manager, an inline
// edit is saved as a draft on published items ("In draft"; publish from the bar). Shows the
// minimum budget and learning-phase warnings before saving. OWNER: meta ui-manage.
// Sources (verified 2026-11): budgets https://www.facebook.com/business/help/190490051321426 ;
// significant edits https://www.facebook.com/business/help/1667115376933604

import { useState } from "react";
import { Pencil } from "lucide-react";
import type { MetaAdSet, MetaCampaign } from "@/lib/meta/manage/engine";
import { formatMoney, metaSpec, minDailyBudget, significantEdits } from "@/lib/meta/manage/engine";
import type { TableRow } from "@/lib/meta/manage/rows";
import { MButton, MHoverCard } from "./ui";
import { useMetaCommand } from "./use-meta-command";

export function BudgetCell({ row }: { row: TableRow }) {
  const b = row.budget;
  const run = useMetaCommand();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (b.kind === "using_campaign") return <span className="text-[12px] text-(--m-ink-3)">Using campaign budget</span>;
  if (b.kind === "using_adset") return row.level === "campaign" ? <span className="text-[12px] text-(--m-ink-3)">Using ad set budget</span> : <span className="text-(--m-ink-3)">—</span>;
  if (b.kind === "none") return <span className="text-(--m-ink-3)">—</span>;
  const archived = row.configuredStatus === "ARCHIVED" || row.configuredStatus === "DELETED";

  const target = row.level === "campaign" ? (row.published as MetaCampaign) : (row.published as MetaAdSet);
  const goal = row.level === "adset" ? (row.entity as MetaAdSet).performanceGoal : null;
  const billing = row.level === "adset" ? (row.entity as MetaAdSet).billingEvent : "IMPRESSIONS";
  const min = b.type === "DAILY" ? minDailyBudget(goal ?? "LINK_CLICKS", billing) : null;
  const amount = Number(text.replace(/[$,\s]/g, ""));
  const warnLearning =
    !row.isNew && Number.isFinite(amount) && amount > 0 && target.budget
      ? significantEdits(row.level, target, { budget: { type: target.budget.type, amount } }).length > 0
      : false;

  const save = async () => {
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter a valid budget amount.");
      return;
    }
    setSaving(true);
    const payload =
      row.level === "campaign"
        ? { type: "meta.campaign.update", payload: { campaignId: row.id, changes: { budget: { type: b.type, amount } }, asDraft: true } }
        : { type: "meta.adset.update", payload: { adSetId: row.id, changes: { budget: { type: b.type, amount } }, asDraft: true } };
    const res = await run(payload, { silentError: true, surface: "meta.budget.save" });
    setSaving(false);
    if (!res.ok) {
      setError(res.error?.message ?? "Something went wrong");
      return;
    }
    setEditing(false);
    setError(null);
  };

  if (editing)
    return (
      <div className="flex w-56 flex-col gap-1.5 rounded-md border border-(--m-blue) bg-(--m-card) p-2 shadow-(--m-shadow)" onClick={(e) => e.stopPropagation()}>
        <label className="text-[11px] font-semibold text-(--m-ink-2)">{b.type === "DAILY" ? "Daily budget" : "Lifetime budget"}</label>
        <div className="flex items-center gap-1 rounded border border-(--m-rule) px-2">
          <span className="text-(--m-ink-3)">$</span>
          <input
            autoFocus
            inputMode="decimal"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
              if (e.key === "Escape") setEditing(false);
            }}
            aria-label={b.type === "DAILY" ? "Daily budget" : "Lifetime budget"}
            aria-invalid={!!error}
            className="h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          />
          <span className="text-[11px] text-(--m-ink-3)">USD</span>
        </div>
        {error && <p className="text-[11px] text-(--m-red)">{error}</p>}
        {!error && min !== null && Number.isFinite(amount) && amount > 0 && amount < min && <p className="text-[11px] text-(--m-red)">Your daily budget must be at least {formatMoney(min)}.</p>}
        {!error && warnLearning && <p className="text-[11px] text-(--m-yellow)">{metaSpec.LEARNING_MESSAGES.willReenter}</p>}
        <div className="flex justify-end gap-1.5">
          <MButton size="sm" onClick={() => setEditing(false)}>
            Cancel
          </MButton>
          <MButton size="sm" variant="primary" disabled={saving} onClick={() => void save()}>
            {saving ? "Saving..." : "Save"}
          </MButton>
        </div>
      </div>
    );

  const spentPct = b.amount ? Math.min(100, (b.spent / b.amount) * 100) : 0;
  return (
    <MHoverCard
      width={240}
      content={
        <div className="space-y-1 text-[12px]">
          <p className="font-semibold">{b.type === "DAILY" ? "Daily budget" : "Lifetime budget"}: {formatMoney(b.amount ?? 0)}</p>
          <p className="text-(--m-ink-2)">
            {b.type === "DAILY" ? "Spent today" : "Spent so far"}: {formatMoney(b.spent)}
          </p>
          {b.type === "DAILY" && <p className="text-(--m-ink-3)">On some days you may spend up to 75% more than your daily budget, but never more than 7 times your daily budget in a calendar week.</p>}
        </div>
      }
    >
      <button
        type="button"
        disabled={archived}
        onClick={(e) => {
          e.stopPropagation();
          setText(String(b.amount ?? ""));
          setEditing(true);
        }}
        className="m-focus group flex flex-col items-start rounded px-1 py-0.5 text-left hover:bg-(--m-hover) disabled:pointer-events-none"
      >
        <span className="flex items-center gap-1 whitespace-nowrap">
          {formatMoney(b.amount ?? 0)}
          <Pencil className="size-3 text-(--m-ink-3) opacity-0 group-hover:opacity-100" aria-hidden="true" />
        </span>
        <span className="text-[11px] text-(--m-ink-3)">{b.type === "DAILY" ? "Daily" : "Lifetime"}</span>
        {b.spent > 0 && (
          <span className="mt-0.5 block h-1 w-16 overflow-hidden rounded-full bg-(--m-rule-2)">
            <span className="block h-full bg-(--m-blue)" style={{ width: `${spentPct}%` }} />
          </span>
        )}
      </button>
    </MHoverCard>
  );
}
