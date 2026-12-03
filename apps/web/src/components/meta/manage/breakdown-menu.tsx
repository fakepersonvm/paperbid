"use client";
// "Breakdown" menu: By delivery / By action / By time / By dynamic creative asset.
// OWNER: meta ui-manage. Options the sim can't compute are shown disabled with a reason, the way
// Ads Manager greys out unavailable combinations.
// Source (verified 2026-11): "About breakdowns in Meta Ads Manager"
// https://www.facebook.com/business/help/1012583195515279

import { ChevronDown, SplitSquareVertical } from "lucide-react";
import { metaSpec } from "@/lib/meta/manage/engine";
import { breakdownSupported } from "@/lib/meta/manage/insights";
import { MMenu, MMenuItem, MMenuLabel, MMenuSep } from "./ui";

const SECTIONS: { key: keyof typeof metaSpec.BREAKDOWNS; label: string }[] = [
  { key: "delivery", label: "By delivery" },
  { key: "action", label: "By action" },
  { key: "time", label: "By time" },
  { key: "dynamicCreative", label: "By dynamic creative asset" },
];

export function breakdownLabel(id: string | null): string | null {
  if (!id) return null;
  for (const s of SECTIONS) for (const b of metaSpec.BREAKDOWNS[s.key]) if (b.id === id) return b.label;
  return id;
}

export function BreakdownMenu({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return (
    <MMenu
      label="Breakdown"
      align="end"
      width={300}
      trigger={(p) => (
        <button
          type="button"
          aria-expanded={p["aria-expanded"]}
          aria-haspopup="menu"
          onClick={p.toggle}
          className="m-focus inline-flex h-8 items-center gap-1.5 rounded-md border border-(--m-rule) bg-(--m-card) px-2.5 text-[13px] font-semibold hover:bg-(--m-hover)"
        >
          <SplitSquareVertical className="size-4 text-(--m-ink-3)" aria-hidden="true" />
          <span className="hidden sm:inline">Breakdown</span>
          {value && <span className="max-w-28 truncate font-normal text-(--m-blue)">: {breakdownLabel(value)}</span>}
          <ChevronDown className="size-4 text-(--m-ink-3)" aria-hidden="true" />
        </button>
      )}
    >
      {(close) => (
        <div>
          {SECTIONS.map((s, i) => (
            <div key={s.key}>
              {i > 0 && <MMenuSep />}
              <MMenuLabel>{s.label}</MMenuLabel>
              {metaSpec.BREAKDOWNS[s.key].map((b) => {
                const ok = breakdownSupported(b.id);
                return (
                  <MMenuItem
                    key={b.id}
                    selected={value === b.id}
                    disabled={!ok}
                    hint={!ok ? "Not available in the simulator for this view" : undefined}
                    onSelect={() => {
                      onChange(value === b.id ? null : b.id);
                      close();
                    }}
                  >
                    {b.label}
                  </MMenuItem>
                );
              })}
            </div>
          ))}
          {value && (
            <>
              <MMenuSep />
              <MMenuItem
                onSelect={() => {
                  onChange(null);
                  close();
                }}
              >
                Clear breakdown
              </MMenuItem>
            </>
          )}
        </div>
      )}
    </MMenu>
  );
}
