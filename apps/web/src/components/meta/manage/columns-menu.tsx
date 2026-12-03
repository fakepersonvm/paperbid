"use client";
// "Columns: Performance" menu (built-in presets + saved presets + Customize columns...) and the
// Customize columns dialog (search, groups, checkboxes, reorder, "Save as column preset").
// OWNER: meta ui-manage.
// Source (verified 2026-11): "Customize columns in Ads Manager"
// https://www.facebook.com/business/help/1007659352695962

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Columns3, ChevronDown, Trash2, X } from "lucide-react";
import { metaSpec } from "@/lib/meta/manage/engine";
import { MButton, MCheckbox, MDialog, MMenu, MMenuItem, MMenuLabel, MMenuSep } from "./ui";

export interface ColumnSet {
  id: string; // built-in key, saved preset id, or "custom"
  label: string;
  columns: string[];
  saved?: boolean;
}

export const BUILTIN_SETS: ColumnSet[] = Object.entries(metaSpec.COLUMN_PRESETS).map(([id, p]) => ({ id, label: p.label, columns: p.columns }));

const GROUP_LABEL: Record<string, string> = {
  setup: "Setup",
  delivery: "Delivery",
  performance: "Performance",
  engagement: "Engagement",
  video: "Video",
  conversions: "Conversions",
  app: "App",
  messaging: "Messaging",
  rankings: "Ad relevance diagnostics",
  settings: "Settings",
};

export function ColumnsMenu({
  current,
  saved,
  onSelect,
  onSavePreset,
  onDeletePreset,
}: {
  current: ColumnSet;
  saved: ColumnSet[];
  onSelect: (s: ColumnSet) => void;
  onSavePreset: (name: string, columns: string[]) => void;
  onDeletePreset: (id: string) => void;
}) {
  const [customizing, setCustomizing] = useState(false);
  return (
    <>
      <MMenu
        label="Columns"
        align="end"
        width={280}
        trigger={(p) => (
          <button
            type="button"
            aria-expanded={p["aria-expanded"]}
            aria-haspopup="menu"
            onClick={p.toggle}
            className="m-focus inline-flex h-8 items-center gap-1.5 rounded-md border border-(--m-rule) bg-(--m-card) px-2.5 text-[13px] font-semibold hover:bg-(--m-hover)"
          >
            <Columns3 className="size-4 text-(--m-ink-3)" aria-hidden="true" />
            <span className="hidden sm:inline">Columns:</span> {current.label}
            <ChevronDown className="size-4 text-(--m-ink-3)" aria-hidden="true" />
          </button>
        )}
      >
        {(close) => (
          <div>
            {saved.length > 0 && (
              <>
                <MMenuLabel>Your saved column presets</MMenuLabel>
                {saved.map((s) => (
                  <div key={s.id} className="group flex items-center">
                    <div className="flex-1">
                      <MMenuItem
                        selected={current.id === s.id}
                        onSelect={() => {
                          onSelect(s);
                          close();
                        }}
                      >
                        {s.label}
                      </MMenuItem>
                    </div>
                    <button type="button" aria-label={`Delete preset ${s.label}`} onClick={() => onDeletePreset(s.id)} className="m-focus mr-2 rounded p-1 text-(--m-ink-3) opacity-0 group-hover:opacity-100 hover:bg-(--m-hover) focus:opacity-100">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
                <MMenuSep />
              </>
            )}
            <MMenuLabel>Column presets</MMenuLabel>
            {BUILTIN_SETS.map((s) => (
              <MMenuItem
                key={s.id}
                selected={current.id === s.id}
                onSelect={() => {
                  onSelect(s);
                  close();
                }}
              >
                {s.label}
              </MMenuItem>
            ))}
            <MMenuSep />
            <MMenuItem
              onSelect={() => {
                close();
                setCustomizing(true);
              }}
            >
              Customize columns...
            </MMenuItem>
          </div>
        )}
      </MMenu>
      {customizing && (
        <CustomizeColumnsDialog
          initial={current.columns}
          onClose={() => setCustomizing(false)}
          onApply={(cols, saveName) => {
            setCustomizing(false);
            if (saveName) onSavePreset(saveName, cols);
            else onSelect({ id: "custom", label: "Custom", columns: cols });
          }}
        />
      )}
    </>
  );
}

function CustomizeColumnsDialog({ initial, onClose, onApply }: { initial: string[]; onClose: () => void; onApply: (cols: string[], saveName: string | null) => void }) {
  const [cols, setCols] = useState<string[]>(initial.includes("name") ? initial : ["name", ...initial]);
  const [q, setQ] = useState("");
  const [save, setSave] = useState(false);
  const [name, setName] = useState("");
  const byId = useMemo(() => new Map(metaSpec.COLUMNS.map((c) => [c.id, c])), []);
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = new Map<string, typeof metaSpec.COLUMNS>();
    for (const c of metaSpec.COLUMNS) {
      if (c.id === "name") continue;
      if (s && !c.label.toLowerCase().includes(s) && !c.description.toLowerCase().includes(s)) continue;
      const list = out.get(c.group) ?? [];
      list.push(c);
      out.set(c.group, list);
    }
    return [...out.entries()];
  }, [q]);
  const toggle = (id: string, on: boolean) => setCols((c) => (on ? [...c, id] : c.filter((x) => x !== id)));
  const move = (i: number, d: -1 | 1) =>
    setCols((c) => {
      const j = i + d;
      if (j < 1 || j >= c.length) return c;
      const n = [...c];
      [n[i], n[j]] = [n[j]!, n[i]!];
      return n;
    });
  return (
    <MDialog
      open
      onClose={onClose}
      title="Customize columns"
      width={860}
      footer={
        <>
          <label className="mr-auto flex items-center gap-2 text-[13px]">
            <MCheckbox checked={save} onChange={setSave} label="Save as column preset" />
            Save as column preset
            {save && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name your preset" aria-label="Preset name" maxLength={100} className="m-focus h-8 rounded-md border border-(--m-rule) bg-(--m-card) px-2" />}
          </label>
          <MButton onClick={onClose}>Cancel</MButton>
          <MButton variant="primary" disabled={save && !name.trim()} onClick={() => onApply(cols, save ? name.trim() : null)}>
            Apply
          </MButton>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-[1fr_260px]">
        <div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search columns" aria-label="Search columns" className="m-focus mb-3 h-8 w-full rounded-md border border-(--m-rule) bg-(--m-card) px-2 text-[13px]" />
          <div className="m-scroll max-h-[50vh] overflow-y-auto pr-2">
            {groups.map(([g, list]) => (
              <fieldset key={g} className="mb-3">
                <legend className="mb-1 text-[12px] font-bold text-(--m-ink-2)">{GROUP_LABEL[g] ?? g}</legend>
                <div className="grid gap-x-4 sm:grid-cols-2">
                  {list.map((c) => (
                    <label key={c.id} title={c.description} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-[13px] hover:bg-(--m-hover)">
                      <MCheckbox checked={cols.includes(c.id)} onChange={(v) => toggle(c.id, v)} label={c.label} className="mt-0.5" />
                      <span>
                        {c.label}
                        <span className="block text-[11px] text-(--m-ink-3)">{c.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </div>
        <div className="rounded-lg border border-(--m-rule) p-2">
          <p className="px-1 pb-2 text-[12px] font-bold text-(--m-ink-2)">{cols.length} columns selected</p>
          <ol className="m-scroll max-h-[50vh] overflow-y-auto">
            {cols.map((id, i) => (
              <li key={id} className="flex items-center gap-1 rounded px-1 py-1 text-[13px] hover:bg-(--m-hover)">
                <span className="min-w-0 flex-1 truncate">{byId.get(id)?.label ?? id}</span>
                {id !== "name" && (
                  <>
                    <button type="button" aria-label="Move up" disabled={i <= 1} onClick={() => move(i, -1)} className="m-focus rounded p-0.5 disabled:opacity-30">
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button type="button" aria-label="Move down" disabled={i === cols.length - 1} onClick={() => move(i, 1)} className="m-focus rounded p-0.5 disabled:opacity-30">
                      <ArrowDown className="size-3.5" />
                    </button>
                    <button type="button" aria-label={`Remove ${byId.get(id)?.label ?? id}`} onClick={() => toggle(id, false)} className="m-focus rounded p-0.5">
                      <X className="size-3.5" />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </MDialog>
  );
}
