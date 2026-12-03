"use client";
// Accessible tabs (WAI-ARIA tabs pattern, arrow/Home/End keys).
//   <Tabs value={tab} onChange={setTab} items={[{id:"a",label:"A"}]} />  then render panel with <TabPanel id="a" value={tab}>

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";

export interface TabItem {
  id: string;
  label: ReactNode;
  disabled?: boolean;
  badge?: ReactNode;
}

export function Tabs({
  items,
  value,
  onChange,
  label,
  className,
  idPrefix,
}: {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** Accessible name of the tab list. */
  label?: string;
  className?: string;
  /** Share with <TabPanel idPrefix> to link tabs and panels. */
  idPrefix?: string;
}) {
  const auto = useId();
  const prefix = idPrefix ?? auto;
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = items.filter((i) => !i.disabled);
  const onKey = (e: KeyboardEvent) => {
    const cur = enabled.findIndex((i) => i.id === value);
    let next = -1;
    if (e.key === "ArrowRight") next = (cur + 1) % enabled.length;
    else if (e.key === "ArrowLeft") next = (cur - 1 + enabled.length) % enabled.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = enabled.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = enabled[next].id;
    onChange(id);
    refs.current[items.findIndex((i) => i.id === id)]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKey} className={cn("flex gap-1 overflow-x-auto border-b border-ps-rule", className)}>
      {items.map((t, i) => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${prefix}-tab-${t.id}`}
            aria-selected={selected}
            aria-controls={`${prefix}-panel-${t.id}`}
            tabIndex={selected ? 0 : -1}
            disabled={t.disabled}
            onClick={() => onChange(t.id)}
            className={cn(
              "ps-focus -mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors disabled:opacity-40",
              selected ? "border-ps-ink text-ps-ink" : "border-transparent text-ps-ink-3 hover:text-ps-ink",
            )}
          >
            {t.label}
            {t.badge}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ id, value, idPrefix, children, className }: { id: string; value: string; idPrefix: string; children: ReactNode; className?: string }) {
  if (id !== value) return null;
  return (
    <div role="tabpanel" id={`${idPrefix}-panel-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`} tabIndex={0} className={cn("focus:outline-none", className)}>
      {children}
    </div>
  );
}
