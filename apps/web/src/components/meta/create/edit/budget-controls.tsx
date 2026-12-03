"use client";
// OWNER: meta ui-create. Budget & schedule controls shared by the campaign (Advantage+ campaign budget)
// and ad set editors. Copy and rules from spec/bidding.ts (verified 2026-11):
//  - daily budgets may spend up to 75% more on a day, never more than 7x daily in a calendar week
//  - lifetime budgets need an end date; ad scheduling (dayparting) is lifetime-only
//  - budget type can't change after publish; budget scheduling ("Schedule budget increases") is daily-only
//  - bid strategies: Highest volume/value, Cost per result goal, ROAS goal (value goals only), Bid cap

import { useState } from "react";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { fromLocalInput, money, toLocalInput } from "@/lib/meta/create/format";
import { errorFor, type FieldErrorMap } from "@/lib/meta/create/errors";
import {
  BID_STRATEGIES,
  BUDGET_SCHEDULING,
  DAILY_BUDGET_OVERDELIVERY,
  ROAS_GOAL_LIMITS,
  bidStrategyLabel,
  type MetaBidStrategy,
  type MetaBudget,
  type MetaBudgetSchedule,
  type MetaDaypart,
  type MetaPerformanceGoal,
  type MetaSchedule,
} from "@/lib/meta/create/engine";
import { MButton, MCheckbox, MField, MInput, MNumberInput, MSelect, MBanner } from "../ui/primitives";

export function BudgetControls({ budget, onChange, errors, published, minDaily, level, spent }: { budget: MetaBudget | null; onChange: (b: MetaBudget) => void; errors: FieldErrorMap; published: boolean; minDaily: number; level: "campaign" | "ad set"; spent?: number }) {
  const b = budget ?? { type: "DAILY" as const, amount: 0 };
  const amountErr = errorFor(errors, "budget.amount") ?? errorFor(errors, "budget");
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
        <MField label="Budget" info={`Daily budget is the average you'll spend every day. Lifetime budget is the most you'll spend over the life of your ${level}.`}>
          <MSelect
            aria-label="Budget type"
            value={b.type}
            disabled={published}
            onChange={(e) => onChange({ type: e.target.value as MetaBudget["type"], amount: b.amount })}
            options={[
              { value: "DAILY", label: "Daily budget" },
              { value: "LIFETIME", label: "Lifetime budget" },
            ]}
          />
        </MField>
        <MField label={"\u00a0"} error={amountErr}>
          <MNumberInput ariaLabel="Budget amount" value={b.amount || null} prefix="$" suffix="USD" min={0} error={!!amountErr} onCommit={(v) => onChange({ type: b.type, amount: v ?? 0 })} />
        </MField>
      </div>
      {published && <p className="text-[12px] text-(--m-ink-3)">You can&apos;t switch between a daily and lifetime budget after the {level} is published.</p>}
      {b.amount > 0 && b.type === "DAILY" && (
        <p className="text-[12px] leading-4 text-(--m-ink-2)">
          You&apos;ll spend an average of {money(b.amount)} per day. Your maximum daily spend is <span className="font-semibold">{money(b.amount * DAILY_BUDGET_OVERDELIVERY.maxDailyMultiplier)}</span> and your maximum weekly spend is <span className="font-semibold">{money(b.amount * DAILY_BUDGET_OVERDELIVERY.maxWeeklyMultipleOfDaily)}</span>.
        </p>
      )}
      {b.amount > 0 && b.type === "LIFETIME" && <p className="text-[12px] leading-4 text-(--m-ink-2)">You&apos;ll spend up to {money(b.amount)} over the life of your {level}.</p>}
      {spent !== undefined && spent > 0 && <p className="text-[12px] text-(--m-ink-3)">{money(spent)} spent so far.</p>}
      <p className="text-[12px] text-(--m-ink-3)">Minimum daily budget for how this ad set is charged: {money(minDaily)}. This is a simulator value: Meta sets minimums per ad account, currency and objective.</p>
    </div>
  );
}

export function ScheduleControls({ schedule, onChange, errors, lifetime, now, prefix = "schedule" }: { schedule: MetaSchedule; onChange: (s: MetaSchedule) => void; errors: FieldErrorMap; lifetime: boolean; now: string; prefix?: string }) {
  const startErr = errorFor(errors, `${prefix}.startTime`);
  const endErr = errorFor(errors, `${prefix}.endTime`);
  const hasEnd = schedule.endTime !== null;
  return (
    <div className="space-y-3">
      <MField label="Start date" error={startErr}>
        <MInput type="datetime-local" step={3600} error={!!startErr} value={toLocalInput(schedule.startTime)} onChange={(e) => onChange({ ...schedule, startTime: fromLocalInput(e.target.value) ?? schedule.startTime })} />
      </MField>
      <MCheckbox
        checked={hasEnd || lifetime}
        disabled={lifetime}
        label="Set an end date"
        description={lifetime ? "An end date is required with a lifetime budget." : undefined}
        onChange={(v) => onChange({ ...schedule, endTime: v ? new Date(new Date(Math.max(new Date(schedule.startTime).getTime(), new Date(now).getTime())).getTime() + 7 * 86_400_000).toISOString() : null })}
      />
      {(hasEnd || lifetime) && (
        <MField label="End date" error={endErr}>
          <MInput type="datetime-local" step={3600} error={!!endErr} value={toLocalInput(schedule.endTime)} onChange={(e) => onChange({ ...schedule, endTime: fromLocalInput(e.target.value) })} />
        </MField>
      )}
      <p className="text-[12px] text-(--m-ink-3)">Times are in the ad account&apos;s time zone.</p>
    </div>
  );
}

export function BidStrategyControls({ goal, strategy, bidAmount, roasGoal, allowed, onChange, errors, billingLabel }: { goal: MetaPerformanceGoal; strategy: MetaBidStrategy | null; bidAmount: number | null; roasGoal: number | null; allowed: MetaBidStrategy[]; onChange: (c: { bidStrategy?: MetaBidStrategy; bidAmount?: number | null; roasGoal?: number | null }) => void; errors: FieldErrorMap; billingLabel?: string }) {
  const s = strategy ?? "LOWEST_COST_WITHOUT_CAP";
  const info = BID_STRATEGIES[s];
  const bidErr = errorFor(errors, "bidAmount");
  const roasErr = errorFor(errors, "roasGoal");
  const stratErr = errorFor(errors, "bidStrategy");
  return (
    <div className="space-y-3">
      <MField label="Bid strategy" info="Your bid strategy tells the delivery system how to bid for you in the ad auction." error={stratErr}>
        <MSelect
          aria-label="Bid strategy"
          value={s}
          error={!!stratErr}
          onChange={(e) => {
            const next = e.target.value as MetaBidStrategy;
            onChange({ bidStrategy: next, bidAmount: BID_STRATEGIES[next].amountField === "bidAmount" ? bidAmount : null, roasGoal: BID_STRATEGIES[next].amountField === "roasGoal" ? roasGoal : null });
          }}
          options={allowed.map((id) => ({ value: id, label: bidStrategyLabel(id, goal) }))}
        />
      </MField>
      <p className="-mt-1 text-[12px] leading-4 text-(--m-ink-3)">{info.description}</p>
      {info.amountField === "bidAmount" && (
        <MField label={info.amountLabel} error={bidErr} hint={s === "COST_CAP" ? "We'll aim to keep your average cost per result around this amount. Results may cost more or less." : "Set the maximum you're willing to bid in each auction. Bids that are too low can limit delivery."}>
          <MNumberInput ariaLabel={info.amountLabel} value={bidAmount} prefix="$" suffix="USD" min={0} error={!!bidErr} onCommit={(v) => onChange({ bidAmount: v })} />
        </MField>
      )}
      {info.amountField === "roasGoal" && (
        <MField label="ROAS goal" error={roasErr} hint={`Enter a value between ${ROAS_GOAL_LIMITS.min} and ${ROAS_GOAL_LIMITS.max.toLocaleString()}. 1.00 means you aim to get back $1 in purchase value for every $1 spent.`}>
          <MNumberInput ariaLabel="ROAS goal" value={roasGoal} suffix="ROAS" min={0} error={!!roasErr} onCommit={(v) => onChange({ roasGoal: v })} />
        </MField>
      )}
      {billingLabel && <p className="text-[12px] text-(--m-ink-3)">When you are charged: {billingLabel}</p>}
    </div>
  );
}

let scheduleSeq = 0;
export function BudgetScheduling({ schedules, onChange, budget, now, errors }: { schedules: MetaBudgetSchedule[]; onChange: (s: MetaBudgetSchedule[]) => void; budget: MetaBudget | null; now: string; errors: FieldErrorMap }) {
  const [open, setOpen] = useState(schedules.length > 0);
  const err = errorFor(errors, "budgetSchedules");
  if (budget?.type !== "DAILY") return null;
  const overlaps = schedules.some((a, i) => schedules.some((b, j) => i !== j && a.startTime < b.endTime && b.startTime < a.endTime));
  const add = () => {
    const start = new Date(new Date(now).getTime() + 86_400_000);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 86_400_000);
    onChange([...schedules, { id: `bs_new_${Date.now().toString(36)}_${scheduleSeq++}`, startTime: start.toISOString(), endTime: end.toISOString(), increaseType: "PERCENT", value: 50 }]);
  };
  return (
    <div className="rounded-md border border-(--m-rule) p-3">
      <MCheckbox
        checked={open}
        onChange={(v) => {
          setOpen(v);
          if (!v) onChange([]);
          else if (schedules.length === 0) add();
        }}
        label={
          <span className="flex items-center gap-1.5 font-semibold">
            <CalendarClock className="size-4 text-(--m-ink-2)" /> Budget scheduling
          </span>
        }
        description="Increase your budget during specific time periods, like sales or holidays, when you expect higher sales opportunities."
      />
      {open && (
        <div className="mt-3 space-y-2">
          {schedules.map((s, i) => {
            const amount = budget ? (s.increaseType === "PERCENT" ? budget.amount * (1 + s.value / 100) : budget.amount + s.value) : 0;
            return (
              <div key={s.id} className="grid items-end gap-2 rounded-md bg-(--m-card-2) p-2.5 sm:grid-cols-[1fr_1fr_120px_110px_auto]">
                <MField label="Starts">
                  <MInput type="datetime-local" step={3600} value={toLocalInput(s.startTime)} onChange={(e) => onChange(schedules.map((x, j) => (j === i ? { ...x, startTime: fromLocalInput(e.target.value) ?? x.startTime } : x)))} />
                </MField>
                <MField label="Ends">
                  <MInput type="datetime-local" step={3600} value={toLocalInput(s.endTime)} onChange={(e) => onChange(schedules.map((x, j) => (j === i ? { ...x, endTime: fromLocalInput(e.target.value) ?? x.endTime } : x)))} />
                </MField>
                <MField label="Increase by">
                  <MSelect
                    value={s.increaseType}
                    onChange={(e) => onChange(schedules.map((x, j) => (j === i ? { ...x, increaseType: e.target.value as "PERCENT" | "AMOUNT" } : x)))}
                    options={[
                      { value: "PERCENT", label: "Percentage" },
                      { value: "AMOUNT", label: "Value ($)" },
                    ]}
                  />
                </MField>
                <MField label={"\u00a0"}>
                  <MNumberInput value={s.value} suffix={s.increaseType === "PERCENT" ? "%" : "USD"} min={0} onCommit={(v) => onChange(schedules.map((x, j) => (j === i ? { ...x, value: v ?? 0 } : x)))} />
                </MField>
                <button type="button" aria-label="Remove period" onClick={() => onChange(schedules.filter((_, j) => j !== i))} className="mb-1 rounded p-2 text-(--m-ink-3) hover:bg-(--m-card) hover:text-(--m-red)">
                  <Trash2 className="size-4" />
                </button>
                <p className="text-[12px] text-(--m-ink-2) sm:col-span-5">Daily budget during this period: {money(amount)}</p>
              </div>
            );
          })}
          {(overlaps || err) && <MBanner tone="error">{err ?? "Scheduled budget periods can't overlap."}</MBanner>}
          <MButton size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={add} disabled={schedules.length >= BUDGET_SCHEDULING.maxPeriods}>
            Add another time period
          </MButton>
        </div>
      )}
    </div>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function toGrid(parts: MetaDaypart[]): boolean[][] {
  const g = DAYS.map(() => Array<boolean>(24).fill(false));
  for (const p of parts) for (const d of p.days) for (let h = Math.floor(p.startMinute / 60); h < Math.ceil(p.endMinute / 60); h++) if (g[d] && h < 24) g[d]![h] = true;
  return g;
}
function fromGrid(g: boolean[][]): MetaDaypart[] {
  const out: MetaDaypart[] = [];
  g.forEach((row, d) => {
    let start = -1;
    for (let h = 0; h <= 24; h++) {
      const on = h < 24 && row[h];
      if (on && start < 0) start = h;
      if (!on && start >= 0) {
        out.push({ days: [d], startMinute: start * 60, endMinute: h * 60 });
        start = -1;
      }
    }
  });
  return out;
}

/** "Run ads on a schedule" (lifetime budgets only). */
export function Dayparting({ value, onChange, lifetime, error }: { value: MetaDaypart[]; onChange: (v: MetaDaypart[]) => void; lifetime: boolean; error?: string | null }) {
  const on = value.length > 0;
  const grid = toGrid(value);
  const [drag, setDrag] = useState<boolean | null>(null);
  const setCell = (d: number, h: number, v: boolean) => {
    const g = grid.map((r) => [...r]);
    g[d]![h] = v;
    onChange(fromGrid(g));
  };
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold text-(--m-ink)">Ad scheduling</p>
      <div className="space-y-1.5">
        <label className={cn("flex items-center gap-2 text-sm", !lifetime && "text-(--m-ink-3)")}>
          <input type="radio" className="accent-(--m-blue)" checked={!on} onChange={() => onChange([])} /> Run ads all the time
        </label>
        <label className={cn("flex items-center gap-2 text-sm", !lifetime && "cursor-not-allowed text-(--m-ink-3)")}>
          <input
            type="radio"
            className="accent-(--m-blue)"
            disabled={!lifetime}
            checked={on}
            onChange={() => onChange(fromGrid(DAYS.map((_, d) => Array.from({ length: 24 }, (_, h) => d >= 1 && d <= 5 && h >= 8 && h < 20))))}
          />{" "}
          Run ads on a schedule
        </label>
        {!lifetime && <p className="pl-6 text-[12px] text-(--m-ink-3)">You can only schedule ads to run at certain times of day when you use a lifetime budget.</p>}
      </div>
      {error && <MBanner tone="error">{error}</MBanner>}
      {on && (
        <div className="overflow-x-auto" onMouseLeave={() => setDrag(null)} onMouseUp={() => setDrag(null)}>
          <table className="border-separate border-spacing-0.5 text-[10px] text-(--m-ink-3) select-none">
            <thead>
              <tr>
                <th />
                {Array.from({ length: 24 }, (_, h) => (
                  <th key={h} className="w-4 font-normal">
                    {h % 3 === 0 ? (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`) : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day, d) => (
                <tr key={day}>
                  <th className="pr-1 text-right font-normal">{day}</th>
                  {grid[d]!.map((v, h) => (
                    <td key={h}>
                      <button
                        type="button"
                        aria-label={`${day} ${h}:00`}
                        aria-pressed={v}
                        onMouseDown={() => {
                          setDrag(!v);
                          setCell(d, h, !v);
                        }}
                        onMouseEnter={() => drag !== null && setCell(d, h, drag)}
                        className={cn("block size-4 rounded-sm", v ? "bg-(--m-blue)" : "bg-(--m-rule-2) hover:bg-(--m-rule)")}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[12px] text-(--m-ink-3)">Use the account&apos;s time zone. Click and drag to select hours.</p>
        </div>
      )}
    </div>
  );
}

export function SpendLimits({ value, onChange, budget, error }: { value: { min: number | null; max: number | null } | null; onChange: (v: { min: number | null; max: number | null } | null) => void; budget: MetaBudget | null; error?: string | null }) {
  const on = value !== null;
  return (
    <div className="space-y-2">
      <MCheckbox checked={on} onChange={(v) => onChange(v ? { min: null, max: null } : null)} label="Ad set spend limits" description={`Set a minimum or maximum amount to spend on this ad set (${budget?.type === "LIFETIME" ? "lifetime" : "daily"}). Advantage+ campaign budget distributes the rest.`} />
      {on && (
        <div className="grid gap-3 pl-6 sm:grid-cols-2">
          <MField label="Minimum" optional>
            <MNumberInput value={value.min} prefix="$" min={0} onCommit={(v) => onChange({ ...value, min: v })} />
          </MField>
          <MField label="Maximum" optional>
            <MNumberInput value={value.max} prefix="$" min={0} onCommit={(v) => onChange({ ...value, max: v })} />
          </MField>
          {error && <p className="text-[13px] text-(--m-red) sm:col-span-2">{error}</p>}
          <p className="text-[12px] text-(--m-ink-3) sm:col-span-2">Spend limits aren&apos;t guaranteed. Setting them can limit how well your campaign budget is optimized.</p>
        </div>
      )}
    </div>
  );
}
