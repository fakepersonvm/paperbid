"use client";
// Bulk "Edit" menu shown in the blue selection bar (Enable / Pause / Remove, plus page-specific actions).
// OWNER: google ui-manage.

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import type { EntityStatus } from "@/components/google/shell/engine";
import { GButton, Menu, gFocus, type MenuItem } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { statusCommand, type StatusEntity } from "./inline-edit";

const LABEL: Record<StatusEntity, [string, string]> = {
  campaign: ["campaign", "campaigns"],
  adGroup: ["ad group", "ad groups"],
  ad: ["ad", "ads"],
  keyword: ["keyword", "keywords"],
  assetGroup: ["asset group", "asset groups"],
  negativeKeyword: ["negative keyword", "negative keywords"],
};

export function BulkEditMenu({ entity, ids, clear, extra = [], allowStatus = true }: { entity: StatusEntity; ids: string[]; clear: () => void; extra?: MenuItem[]; allowStatus?: boolean }) {
  const { run } = useGoogleCommand(`google.${entity}.action`);
  const [confirm, setConfirm] = useState(false);
  const noun = (n: number) => `${n} ${LABEL[entity][n === 1 ? 0 : 1]}`;
  const set = async (s: EntityStatus) => {
    const r = await run(statusCommand(entity, ids, s), { success: `${s === "ENABLED" ? "Enabled" : s === "PAUSED" ? "Paused" : "Removed"} ${noun(ids.length)}` });
    if (r?.every((x) => x.ok)) clear();
  };
  const items: Array<MenuItem | "divider"> = [];
  if (allowStatus && entity !== "negativeKeyword") items.push({ label: "Enable", onSelect: () => void set("ENABLED") }, { label: "Pause", onSelect: () => void set("PAUSED") });
  if (allowStatus) items.push({ label: "Remove", danger: true, onSelect: () => setConfirm(true) });
  if (extra.length) items.push("divider", ...extra);
  return (
    <>
      <Menu
        label="Edit"
        items={items}
        trigger={(p) => (
          <button type="button" {...p} className={cn("inline-flex h-8 items-center gap-1 rounded px-3 text-[13px] font-medium hover:bg-white/15", gFocus)}>
            Edit <ChevronDown className="size-4" aria-hidden="true" />
          </button>
        )}
      />
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Remove ${noun(ids.length)}?`}
        description="Removed items stop serving and can't be enabled again. Their data stays in your reports."
        footer={
          <>
            <GButton variant="text" onClick={() => setConfirm(false)}>
              Cancel
            </GButton>
            <GButton
              variant="danger"
              onClick={() => {
                setConfirm(false);
                void set("REMOVED");
              }}
            >
              Remove
            </GButton>
          </>
        }
      />
    </>
  );
}

export function BulkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("inline-flex h-8 items-center rounded px-3 text-[13px] font-medium hover:bg-white/15", gFocus)}>
      {children}
    </button>
  );
}
