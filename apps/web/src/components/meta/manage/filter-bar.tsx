"use client";
// "Search and filter" bar above the table: name/ID search, filter chips (Delivery, Objective,
// Had delivery, Include deleted/archived) and saved quick filters like Ads Manager's
// "Active ads" / "Had delivery". OWNER: meta ui-manage.
// Source (verified 2026-11): "Filter campaigns, ad sets and ads in Ads Manager"
// https://www.facebook.com/business/help/1405453576418385

import { useState } from "react";
import { Filter, Search, X } from "lucide-react";
import { metaSpec } from "@/lib/meta/manage/engine";
import { cn } from "@/components/ui/cn";
import { MButton, MCheckbox, MMenu, MMenuLabel, MMenuSep } from "./ui";

export interface TableFilters {
  search: string;
  delivery: string[];
  objectives: string[];
  hadDelivery: boolean;
  includeDeleted: boolean;
  includeArchived: boolean;
}

export const EMPTY_FILTERS: TableFilters = { search: "", delivery: [], objectives: [], hadDelivery: false, includeDeleted: false, includeArchived: true };

/** Delivery filter groups as the Ads Manager filter offers them. */
export const DELIVERY_FILTERS: { id: string; label: string; statuses: string[] }[] = [
  { id: "active", label: "Active", statuses: ["active"] },
  { id: "learning", label: "Learning", statuses: ["learning"] },
  { id: "learning_limited", label: "Learning limited", statuses: ["learning_limited"] },
  { id: "off", label: "Off", statuses: ["off", "campaign_off", "ad_set_off", "ads_off"] },
  { id: "in_review", label: "In review", statuses: ["in_review", "processing"] },
  { id: "rejected", label: "Rejected", statuses: ["rejected"] },
  { id: "with_issues", label: "With issues / Error", statuses: ["with_issues", "error"] },
  { id: "not_delivering", label: "Not delivering", statuses: ["not_delivering", "no_ads"] },
  { id: "scheduled", label: "Scheduled", statuses: ["scheduled"] },
  { id: "completed", label: "Completed", statuses: ["completed", "recently_completed"] },
  { id: "draft", label: "Draft", statuses: ["draft"] },
  { id: "archived", label: "Archived", statuses: ["archived"] },
  { id: "deleted", label: "Deleted", statuses: ["deleted"] },
];

export function filterCount(f: TableFilters): number {
  return f.delivery.length + f.objectives.length + (f.hadDelivery ? 1 : 0) + (f.includeDeleted ? 1 : 0);
}

function Chip({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return (
    <span className="inline-flex h-7 items-center gap-1 rounded-full bg-(--m-blue-soft) pr-1 pl-2.5 text-[12px] font-semibold text-(--m-sel-ink)">
      {children}
      <button type="button" aria-label="Remove filter" onClick={onRemove} className="m-focus rounded-full p-0.5 hover:bg-black/10">
        <X className="size-3.5" />
      </button>
    </span>
  );
}

export function FilterBar({ value, onChange, placeholder }: { value: TableFilters; onChange: (f: TableFilters) => void; placeholder: string }) {
  const [text, setText] = useState(value.search);
  const toggleIn = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-(--m-rule) bg-(--m-card) px-2 py-1.5">
      <Search className="size-4 shrink-0 text-(--m-ink-3)" aria-hidden="true" />
      {value.delivery.map((d) => (
        <Chip key={d} onRemove={() => onChange({ ...value, delivery: value.delivery.filter((x) => x !== d) })}>
          Delivery: {DELIVERY_FILTERS.find((x) => x.id === d)?.label ?? d}
        </Chip>
      ))}
      {value.objectives.map((o) => (
        <Chip key={o} onRemove={() => onChange({ ...value, objectives: value.objectives.filter((x) => x !== o) })}>
          Objective: {metaSpec.OBJECTIVES[o as keyof typeof metaSpec.OBJECTIVES]?.label ?? o}
        </Chip>
      ))}
      {value.hadDelivery && <Chip onRemove={() => onChange({ ...value, hadDelivery: false })}>Had delivery</Chip>}
      {value.includeDeleted && <Chip onRemove={() => onChange({ ...value, includeDeleted: false })}>Include deleted</Chip>}
      {value.search && (
        <Chip
          onRemove={() => {
            setText("");
            onChange({ ...value, search: "" });
          }}
        >
          Name or ID contains: {value.search}
        </Chip>
      )}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onChange({ ...value, search: text.trim() });
          if (e.key === "Escape") setText("");
        }}
        onBlur={() => text.trim() !== value.search && onChange({ ...value, search: text.trim() })}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-7 min-w-40 flex-1 bg-transparent text-[13px] outline-none placeholder:text-(--m-ink-3)"
      />
      <MMenu
        label="Filters"
        align="end"
        width={300}
        trigger={(p) => (
          <button
            type="button"
            aria-expanded={p["aria-expanded"]}
            aria-haspopup="menu"
            onClick={p.toggle}
            className={cn("m-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13px] font-semibold hover:bg-(--m-hover)", filterCount(value) > 0 && "text-(--m-blue)")}
          >
            <Filter className="size-4" aria-hidden="true" /> Filters{filterCount(value) ? ` (${filterCount(value)})` : ""}
          </button>
        )}
      >
        {() => (
          <div className="pb-1">
            <MMenuLabel>Quick filters</MMenuLabel>
            <div className="flex flex-wrap gap-1.5 px-3 pb-2">
              <MButton size="sm" onClick={() => onChange({ ...value, delivery: ["active", "learning", "learning_limited"] })}>
                Active
              </MButton>
              <MButton size="sm" onClick={() => onChange({ ...value, hadDelivery: true })}>
                Had delivery
              </MButton>
              <MButton size="sm" onClick={() => onChange({ ...value, delivery: ["rejected", "with_issues"] })}>
                Needs attention
              </MButton>
            </div>
            <MMenuSep />
            <MMenuLabel>Delivery</MMenuLabel>
            {DELIVERY_FILTERS.map((d) => (
              <label key={d.id} className="flex cursor-pointer items-center gap-2 px-3 py-1 text-[13px] hover:bg-(--m-hover)">
                <MCheckbox checked={value.delivery.includes(d.id)} onChange={() => onChange({ ...value, delivery: toggleIn(value.delivery, d.id), includeDeleted: d.id === "deleted" ? true : value.includeDeleted })} label={d.label} />
                {d.label}
              </label>
            ))}
            <MMenuSep />
            <MMenuLabel>Objective</MMenuLabel>
            {Object.values(metaSpec.OBJECTIVES).map((o) => (
              <label key={o.id} className="flex cursor-pointer items-center gap-2 px-3 py-1 text-[13px] hover:bg-(--m-hover)">
                <MCheckbox checked={value.objectives.includes(o.id)} onChange={() => onChange({ ...value, objectives: toggleIn(value.objectives, o.id) })} label={o.label} />
                {o.label}
              </label>
            ))}
            <MMenuSep />
            <label className="flex cursor-pointer items-center gap-2 px-3 py-1 text-[13px] hover:bg-(--m-hover)">
              <MCheckbox checked={value.hadDelivery} onChange={(v) => onChange({ ...value, hadDelivery: v })} label="Had delivery" />
              Had delivery (spent in date range)
            </label>
            <label className="flex cursor-pointer items-center gap-2 px-3 py-1 text-[13px] hover:bg-(--m-hover)">
              <MCheckbox checked={value.includeDeleted} onChange={(v) => onChange({ ...value, includeDeleted: v })} label="Include deleted" />
              Include deleted
            </label>
            {filterCount(value) > 0 && (
              <div className="px-3 pt-2">
                <MButton size="sm" variant="link" onClick={() => onChange({ ...EMPTY_FILTERS })}>
                  Clear all filters
                </MButton>
              </div>
            )}
          </div>
        )}
      </MMenu>
    </div>
  );
}
