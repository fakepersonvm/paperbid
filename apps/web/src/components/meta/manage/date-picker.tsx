"use client";
// Ads Manager date range picker: presets on the left, a two-month calendar, "Compare" with the
// previous period, Cancel / Update. Dates are in the ad account's time zone (the sim clock).
// OWNER: meta ui-manage.
// Source (verified 2026-11): "Compare date ranges in Ads Manager"
// https://www.facebook.com/business/help/1557566767876580

import { useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { addDays } from "@paperbid/engine";
import { cn } from "@/components/ui/cn";
import { metaSpec } from "@/lib/meta/manage/engine";
import { presetRange, previousPeriod, type DateRange } from "@/lib/meta/manage/insights";
import { fmtRangeLabel } from "@/lib/meta/manage/format";
import { MButton, MCheckbox, MMenu } from "./ui";
import { toZonedDate } from "@/lib/sim/display-zone.ts";

export interface DateSelection {
  preset: string; // DATE_PRESETS id or "custom"
  custom: DateRange | null;
  compare: boolean;
}

export function resolveSelection(sel: DateSelection, now: string, startedAt: string): { range: DateRange; prev: DateRange | null; label: string } {
  const range = sel.preset === "custom" && sel.custom ? sel.custom : presetRange(sel.preset, now, startedAt);
  const clamped = sel.preset === "maximum" ? { since: toZonedDate(startedAt) < range.since ? range.since : toZonedDate(startedAt), until: range.until } : range;
  const presetLabel = metaSpec.DATE_PRESETS.find((p) => p.id === sel.preset)?.label;
  return { range, prev: sel.compare ? previousPeriod(range) : null, label: presetLabel ? `${presetLabel}: ${fmtRangeLabel(clamped.since, clamped.until)}` : fmtRangeLabel(range.since, range.until) };
}

const WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function Month({ month, range, today, onPick }: { month: string; range: DateRange | null; today: string; onPick: (d: string) => void }) {
  const first = `${month}-01`;
  const startDow = new Date(`${first}T00:00:00Z`).getUTCDay();
  const days: (string | null)[] = Array.from({ length: startDow }, () => null);
  for (let d = first; d.slice(0, 7) === month; d = addDays(d, 1)) days.push(d);
  const title = new Date(`${first}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <div className="w-[224px]">
      <div className="mb-1 text-center text-[13px] font-semibold">{title}</div>
      <div className="grid grid-cols-7 text-center text-[11px] text-(--m-ink-3)">
        {WEEK.map((w) => (
          <span key={w} className="py-1">
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 text-center text-[12px]">
        {days.map((d, i) =>
          d ? (
            <button
              key={d}
              type="button"
              disabled={d > today}
              onClick={() => onPick(d)}
              className={cn(
                "m-focus h-7 rounded disabled:text-(--m-ink-3) disabled:opacity-40",
                range && d >= range.since && d <= range.until ? "bg-(--m-blue-soft) text-(--m-blue)" : "hover:bg-(--m-hover)",
                range && (d === range.since || d === range.until) && "bg-(--m-blue) font-semibold text-(--m-on-blue)",
                d === today && "underline",
              )}
            >
              {Number(d.slice(8))}
            </button>
          ) : (
            <span key={`b${i}`} />
          ),
        )}
      </div>
    </div>
  );
}

const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

export function DatePicker({ value, onChange, now, startedAt }: { value: DateSelection; onChange: (v: DateSelection) => void; now: string; startedAt: string }) {
  const { label, prev } = resolveSelection(value, now, startedAt);
  const today = toZonedDate(now);
  const [draft, setDraft] = useState<DateSelection>(value);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [month, setMonth] = useState(shiftMonth(today.slice(0, 7), -1));
  const draftRange = resolveSelection(draft, now, startedAt).range;
  return (
    <MMenu
      label="Date range"
      align="end"
      width={680}
      trigger={(p) => (
        <button
          type="button"
          aria-expanded={p["aria-expanded"]}
          aria-haspopup="menu"
          onClick={() => {
            setDraft(value);
            setAnchor(null);
            p.toggle();
          }}
          className="m-focus inline-flex h-8 max-w-full items-center gap-2 rounded-md border border-(--m-rule) bg-(--m-card) px-3 text-[13px] font-semibold hover:bg-(--m-hover)"
        >
          <CalendarDays className="size-4 shrink-0 text-(--m-ink-3)" aria-hidden="true" />
          <span className="truncate">{label}</span>
          {prev && <span className="hidden truncate font-normal text-(--m-ink-3) xl:inline">vs {fmtRangeLabel(prev.since, prev.until)}</span>}
          <ChevronDown className="size-4 shrink-0 text-(--m-ink-3)" aria-hidden="true" />
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col sm:flex-row">
          <div className="border-b border-(--m-rule-2) py-1 sm:w-48 sm:border-r sm:border-b-0">
            <div className="px-3 pt-1 pb-1 text-[11px] font-semibold text-(--m-ink-3) uppercase">Recently used</div>
            {metaSpec.DATE_PRESETS.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] hover:bg-(--m-hover)">
                <input type="radio" name="m-date-preset" checked={draft.preset === p.id} onChange={() => setDraft({ ...draft, preset: p.id })} className="accent-(--m-blue)" />
                {p.label}
              </label>
            ))}
            <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] hover:bg-(--m-hover)">
              <input type="radio" name="m-date-preset" checked={draft.preset === "custom"} onChange={() => setDraft({ ...draft, preset: "custom", custom: draftRange })} className="accent-(--m-blue)" />
              Custom
            </label>
          </div>
          <div className="flex-1 p-3">
            <div className="flex items-center justify-between">
              <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} className="m-focus rounded p-1 hover:bg-(--m-hover)">
                <ChevronLeft className="size-4" />
              </button>
              <button type="button" aria-label="Next month" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))} className="m-focus rounded p-1 hover:bg-(--m-hover) disabled:opacity-30">
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="flex flex-wrap justify-center gap-4">
              {[month, shiftMonth(month, 1)].map((m) => (
                <Month
                  key={m}
                  month={m}
                  today={today}
                  range={draftRange}
                  onPick={(d) => {
                    if (!anchor) {
                      setAnchor(d);
                      setDraft({ ...draft, preset: "custom", custom: { since: d, until: d } });
                    } else {
                      const [a, b] = anchor <= d ? [anchor, d] : [d, anchor];
                      setAnchor(null);
                      setDraft({ ...draft, preset: "custom", custom: { since: a, until: b } });
                    }
                  }}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-(--m-rule-2) pt-3 text-[13px]">
              <span className="font-semibold">{fmtRangeLabel(draftRange.since, draftRange.until)}</span>
              <label className="flex items-center gap-2">
                <MCheckbox checked={draft.compare} onChange={(v) => setDraft({ ...draft, compare: v })} label="Compare" />
                Compare
              </label>
              {draft.compare && (
                <span className="text-(--m-ink-3)">
                  Previous period: {(() => {
                    const p = previousPeriod(draftRange);
                    return fmtRangeLabel(p.since, p.until);
                  })()}
                </span>
              )}
            </div>
            <p className="mt-2 text-[11px] text-(--m-ink-3)">Dates are shown in the ad account&apos;s time zone. Today&apos;s results may be incomplete.</p>
            <div className="mt-3 flex justify-end gap-2">
              <MButton onClick={close}>Cancel</MButton>
              <MButton
                variant="primary"
                onClick={() => {
                  onChange(draft);
                  close();
                }}
              >
                Update
              </MButton>
            </div>
          </div>
        </div>
      )}
    </MMenu>
  );
}
