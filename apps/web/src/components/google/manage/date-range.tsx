"use client";
// Date range picker with presets and "Compare" (Previous period / Same period last year / Custom), top-right of every
// table page like Google Ads. Presets from spec/reporting.ts DATE_RANGE_PRESETS (verified 2026-11).
// OWNER: google ui-manage.

import { accountZoneLabel } from "@/lib/sim/display-zone.ts";
import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/components/ui/cn";
import { spec } from "@/components/google/shell/engine";
import type { GoogleScope } from "@/components/google/shell/scope";
import { GButton, GInput, gFocus } from "@/components/google/shell/ui";
import { formatRange } from "./lib/report";

export function DateRangePicker({ scope }: { scope: GoogleScope }) {
  const presetLabel = spec.DATE_RANGE_PRESETS.find((p) => p.id === scope.preset)?.label ?? "Custom";
  return (
    <Popover
      label="Date range"
      align="end"
      panelClassName="!w-[22rem] !rounded-lg !border-(--g-border) !bg-(--g-surface) !text-(--g-text)"
      trigger={(p) => (
        <button type="button" {...p} className={cn("flex h-10 items-center gap-2 rounded-md border border-(--g-border) bg-(--g-surface) px-3 text-left hover:bg-(--g-hover)", gFocus)}>
          <span className="min-w-0">
            <span className="block text-[11px] leading-tight text-(--g-text-2)">{presetLabel}</span>
            <span className="block whitespace-nowrap text-[13px] font-medium leading-tight tabular-nums">
              {formatRange(scope.range)}
              {scope.compareRange && <span className="font-normal text-(--g-text-2)"> vs {formatRange(scope.compareRange)}</span>}
            </span>
          </span>
          <CalendarDays className="size-4 shrink-0 text-(--g-text-2)" aria-hidden="true" />
          <ChevronDown className="size-4 shrink-0 text-(--g-text-2)" aria-hidden="true" />
        </button>
      )}
    >
      {(close) => <PickerBody scope={scope} close={close} />}
    </Popover>
  );
}

function PickerBody({ scope, close }: { scope: GoogleScope; close: () => void }) {
  const [preset, setPreset] = useState<string>(scope.preset);
  const [from, setFrom] = useState(scope.range.from);
  const [to, setTo] = useState(scope.range.to);
  const [compare, setCompare] = useState<string | null>(scope.compareMode);
  const [cfrom, setCfrom] = useState(scope.compareRange?.from ?? "");
  const [cto, setCto] = useState(scope.compareRange?.to ?? "");
  const apply = () => {
    scope.setParams({
      range: preset,
      from: preset === "CUSTOM" ? from : null,
      to: preset === "CUSTOM" ? to : null,
      compare,
      cfrom: compare === "CUSTOM" ? cfrom : null,
      cto: compare === "CUSTOM" ? cto : null,
    });
    close();
  };
  return (
    <div className="p-3 text-sm">
      <div className="grid grid-cols-2 gap-x-2">
        {spec.DATE_RANGE_PRESETS.map((p) => (
          <label key={p.id} className={cn("flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-(--g-hover)", preset === p.id && "text-(--g-primary)")}>
            <input type="radio" name="g-range" checked={preset === p.id} onChange={() => setPreset(p.id)} className="accent-(--g-primary)" />
            {p.label}
          </label>
        ))}
      </div>
      {preset === "CUSTOM" && (
        <div className="mt-2 flex items-center gap-2">
          <GInput type="date" aria-label="Start date" value={from} max={scope.today} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-(--g-text-2)">–</span>
          <GInput type="date" aria-label="End date" value={to} max={scope.today} onChange={(e) => setTo(e.target.value)} />
        </div>
      )}
      <div className="mt-3 border-t border-(--g-border) pt-3">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={compare !== null} onChange={(e) => setCompare(e.target.checked ? "PREVIOUS_PERIOD" : null)} className="size-4 accent-(--g-primary)" />
          <span className="font-medium">Compare</span>
        </label>
        {compare !== null && (
          <div className="mt-2 space-y-1 pl-6">
            {spec.COMPARE_OPTIONS.map((c) => (
              <label key={c.id} className="flex items-center gap-2">
                <input type="radio" name="g-compare" checked={compare === c.id} onChange={() => setCompare(c.id)} className="accent-(--g-primary)" />
                {c.label}
              </label>
            ))}
            {compare === "CUSTOM" && (
              <div className="flex items-center gap-2 pt-1">
                <GInput type="date" aria-label="Comparison start date" value={cfrom} onChange={(e) => setCfrom(e.target.value)} />
                <span className="text-(--g-text-2)">–</span>
                <GInput type="date" aria-label="Comparison end date" value={cto} onChange={(e) => setCto(e.target.value)} />
              </div>
            )}
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-(--g-text-2)">Time zone: account time ({accountZoneLabel(scope.account?.timezone, scope.state?.now)})</p>
      <div className="mt-3 flex justify-end gap-2">
        <GButton variant="text" onClick={close}>
          Cancel
        </GButton>
        <GButton variant="primary" onClick={apply}>
          Apply
        </GButton>
      </div>
    </div>
  );
}
