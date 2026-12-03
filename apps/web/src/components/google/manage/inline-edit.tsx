"use client";
// Inline edits in Google Ads tables: the status dot menu (Enabled / Paused / Removed), budget and bid popovers.
// They dispatch the google-commands team's commands (docs/platforms/google.md §3) and show Google-shaped errors.
// OWNER: google ui-manage.

import { useState, type ReactNode } from "react";
import { ChevronDown, Pencil } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Popover } from "@/components/ui/popover";
import { HangingSpinner } from "@/components/glitch";
import type { EntityStatus } from "@/components/google/shell/engine";
import { GButton, MoneyInput, StatusDot, gFocus } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { fmtMoney, parseMoney } from "./lib/format";

export type StatusEntity = "campaign" | "adGroup" | "ad" | "keyword" | "assetGroup" | "negativeKeyword";

const ENTITY_LABEL: Record<StatusEntity, string> = { campaign: "campaign", adGroup: "ad group", ad: "ad", keyword: "keyword", assetGroup: "asset group", negativeKeyword: "negative keyword" };

/** Command for a status change. Removal is a separate, irreversible command in Google Ads. */
export function statusCommand(entity: StatusEntity, ids: string[], status: EntityStatus) {
  const ns = entity === "negativeKeyword" ? "negativeKeyword" : entity;
  if (status === "REMOVED") return { type: `google.${ns}.remove`, payload: { ids } };
  return { type: `google.${ns}.setStatus`, payload: { ids, status } };
}

export function StatusMenu({ entity, id, status, disabled }: { entity: StatusEntity; id: string; status: EntityStatus; disabled?: boolean }) {
  const { run } = useGoogleCommand(`google.${entity}.action`);
  const [confirm, setConfirm] = useState(false);
  const tone = status === "ENABLED" ? "green" : status === "PAUSED" ? "grey" : "red";
  const set = (s: EntityStatus) =>
    void run(statusCommand(entity, [id], s), { success: s === "REMOVED" ? `Removed ${ENTITY_LABEL[entity]}` : s === "PAUSED" ? `Paused ${ENTITY_LABEL[entity]}` : `Enabled ${ENTITY_LABEL[entity]}` });
  if (status === "REMOVED" || disabled)
    return (
      <span className="inline-flex items-center" title={status === "REMOVED" ? "Removed" : undefined}>
        <StatusDot tone={status === "REMOVED" ? "red" : tone} hollow={status !== "ENABLED"} />
      </span>
    );
  return (
    <Popover
      label={`Status of ${ENTITY_LABEL[entity]}`}
      align="start"
      panelClassName="!w-48 !rounded-md !border-(--g-border) !bg-(--g-surface) !text-(--g-text) py-1"
      trigger={(p) => (
        <button type="button" {...p} aria-label={`Status: ${status === "ENABLED" ? "Enabled" : "Paused"}. Change status`} className={cn("inline-flex items-center gap-0.5 rounded p-0.5 hover:bg-(--g-hover)", gFocus)}>
          {status === "ENABLED" ? <StatusDot tone="green" /> : <PauseGlyph />}
          <ChevronDown className="size-3 text-(--g-text-3)" aria-hidden="true" />
        </button>
      )}
    >
      {(close) =>
        confirm ? (
          <div className="p-3 text-[13px]">
            <p>Remove this {ENTITY_LABEL[entity]}? You can&apos;t undo this.</p>
            <div className="mt-2 flex justify-end gap-1">
              <GButton size="sm" variant="text" onClick={() => setConfirm(false)}>
                Cancel
              </GButton>
              <GButton
                size="sm"
                variant="danger"
                onClick={() => {
                  setConfirm(false);
                  close();
                  set("REMOVED");
                }}
              >
                Remove
              </GButton>
            </div>
          </div>
        ) : (
          <div role="menu">
            {(
              [
                ["ENABLED", "Enabled", <StatusDot key="e" tone="green" />],
                ["PAUSED", "Paused", <PauseGlyph key="p" />],
                ["REMOVED", "Removed", <StatusDot key="r" tone="red" />],
              ] as Array<[EntityStatus, string, ReactNode]>
            ).map(([s, label, icon]) => (
              <button
                key={s}
                type="button"
                role="menuitemradio"
                aria-checked={status === s}
                onClick={() => {
                  if (s === status) return close();
                  if (s === "REMOVED") return setConfirm(true);
                  close();
                  set(s);
                }}
                className={cn("flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-(--g-hover)", status === s && "font-medium", gFocus)}
              >
                <span className="flex w-4 justify-center">{icon}</span>
                {label}
              </button>
            ))}
          </div>
        )
      }
    </Popover>
  );
}

export function PauseGlyph() {
  return (
    <span aria-hidden="true" className="inline-flex size-2.5 items-center justify-center gap-[2px]">
      <span className="h-2.5 w-[3px] rounded-sm bg-(--g-grey)" />
      <span className="h-2.5 w-[3px] rounded-sm bg-(--g-grey)" />
    </span>
  );
}

/** Pencil-on-hover money editor used for budgets and bids. */
export function MoneyEditor({
  label,
  display,
  value,
  onSave,
  help,
  surface,
  min = 0.01,
  allowEmpty,
  emptyLabel,
  suffix,
}: {
  label: string;
  display: ReactNode;
  value: number | null;
  onSave: (v: number | null, run: ReturnType<typeof useGoogleCommand>["run"]) => Promise<unknown>;
  help?: ReactNode;
  surface: string;
  min?: number;
  allowEmpty?: boolean;
  emptyLabel?: string;
  suffix?: string;
}) {
  const cmd = useGoogleCommand(surface);
  return (
    <Popover
      label={label}
      align="start"
      panelClassName="!w-80 !rounded-lg !border-(--g-border) !bg-(--g-surface) !text-(--g-text)"
      trigger={(p) => (
        <button type="button" {...p} className={cn("group inline-flex items-center gap-1 rounded text-left tabular-nums hover:bg-(--g-hover)", gFocus)}>
          <span>{display}</span>
          <Pencil className="size-3 text-(--g-text-3) opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
        </button>
      )}
    >
      {(close) => <MoneyForm label={label} value={value} help={help} min={min} allowEmpty={allowEmpty} emptyLabel={emptyLabel} suffix={suffix} cmd={cmd} close={close} onSave={onSave} />}
    </Popover>
  );
}

function MoneyForm({
  label,
  value,
  help,
  min,
  allowEmpty,
  emptyLabel,
  suffix,
  cmd,
  close,
  onSave,
}: {
  label: string;
  value: number | null;
  help?: ReactNode;
  min: number;
  allowEmpty?: boolean;
  emptyLabel?: string;
  suffix?: string;
  cmd: ReturnType<typeof useGoogleCommand>;
  close: () => void;
  onSave: (v: number | null, run: ReturnType<typeof useGoogleCommand>["run"]) => Promise<unknown>;
}) {
  const [text, setText] = useState(value != null ? value.toFixed(2) : "");
  const [err, setErr] = useState<string | null>(null);
  const n = parseMoney(text);
  return (
    <form
      className="p-4 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (text.trim() === "" && allowEmpty) {
          const r = (await onSave(null, cmd.run)) as Array<{ ok: boolean; error?: { message: string } }> | undefined;
          if (r?.every((x) => x.ok)) close();
          return;
        }
        if (!Number.isFinite(n)) return setErr("Enter a valid amount");
        if (n < min) return setErr(`Enter an amount of at least ${fmtMoney(min)}`);
        if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return setErr("Amount must be a multiple of the minimum currency unit ($0.01)");
        setErr(null);
        const r = (await onSave(Math.round(n * 100) / 100, cmd.run)) as Array<{ ok: boolean; error?: { message: string } }> | undefined;
        const failed = r?.find((x) => !x.ok);
        if (failed) setErr(failed.error?.message ?? "Your change wasn't saved");
        else if (r) close();
      }}
    >
      <label className="block text-xs font-medium text-(--g-text-2)">{label}</label>
      <div className="mt-1 flex items-center gap-2">
        <MoneyInput label={label} value={text} onChange={(v) => setText(v)} invalid={!!err} autoFocus className="flex-1" />
        {suffix && <span className="text-(--g-text-2)">{suffix}</span>}
      </div>
      {err && (
        <p role="alert" className="mt-1 text-xs text-(--g-red)">
          {err}
        </p>
      )}
      {allowEmpty && <p className="mt-1 text-xs text-(--g-text-2)">{emptyLabel ?? "Leave empty to remove"}</p>}
      {help && <div className="mt-2 text-xs leading-5 text-(--g-text-2)">{help}</div>}
      <HangingSpinner state={cmd.hang} label="Saving" className="mt-2 text-(--g-text-2)" />
      <div className="mt-3 flex justify-end gap-2">
        <GButton variant="text" onClick={close}>
          Cancel
        </GButton>
        <GButton type="submit" variant="primary" disabled={cmd.hang.pending}>
          Save
        </GButton>
      </div>
    </form>
  );
}
