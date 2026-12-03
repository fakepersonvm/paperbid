"use client";
// Side-panel editing over the table (Ads Manager "Edit" opens a panel on the right; the table stays
// visible). Hosts ui-create's <MetaEditPanel layout="panel"/>. OWNER: meta ui-manage.

import { useEffect, type ComponentType } from "react";
import { Maximize2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { MetaEditPanel } from "@/components/meta/create/edit-panel";
import { metaHref } from "@/lib/meta/manage/account";

export type EditLevel = "campaign" | "adset" | "ad";
export interface EditSelection {
  level: EditLevel;
  ids: string[];
}

/** Props from the fixed contract (docs/platforms/meta.md 6.3), plus the legacy stub's {level, ids}
 * so the host works with either version of ui-create's file. */
interface HostPanelProps {
  accountId: string;
  selection: EditSelection;
  layout: "panel" | "fullscreen";
  mode: "create" | "edit";
  onSelectionChange?(s: EditSelection): void;
  onClose(): void;
  onPublished?(r: { published: { level: EditLevel; id: string }[] }): void;
  level: EditLevel;
  ids: string[];
}
const Panel = MetaEditPanel as unknown as ComponentType<HostPanelProps>;

const PARAM: Record<EditLevel, string> = { campaign: "selected_campaign_ids", adset: "selected_adset_ids", ad: "selected_ad_ids" };

export function EditDrawer({
  accountId,
  selection,
  mode = "edit",
  onChange,
  onClose,
}: {
  accountId: string;
  selection: EditSelection | null;
  mode?: "create" | "edit";
  onChange: (s: EditSelection) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    if (!selection) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [selection, onClose]);
  if (!selection) return null;
  return (
    <div className="fixed inset-0 z-[650] flex justify-end" role="presentation">
      <button type="button" aria-label="Close editing panel" onClick={onClose} className="absolute inset-0 cursor-default bg-black/20" />
      <aside role="dialog" aria-label="Edit" className="relative flex h-full w-[min(780px,100vw)] flex-col border-l border-(--m-rule) bg-(--m-card) shadow-(--m-shadow)">
        <div className="flex h-11 shrink-0 items-center justify-end gap-1 border-b border-(--m-rule) px-2">
          <span className="mr-auto pl-2 text-[12px] font-semibold text-(--m-ink-3)">
            Editing {selection.ids.length} {selection.level === "adset" ? "ad set" : selection.level}
            {selection.ids.length === 1 ? "" : "s"} · Edits are saved as drafts
          </span>
          <button
            type="button"
            aria-label="Open in full screen"
            title="Open in full screen"
            onClick={() => router.push(metaHref("/meta/adsmanager/manage/edit", accountId, { [PARAM[selection.level]]: selection.ids.join(",") }))}
            className="m-focus rounded p-1.5 text-(--m-ink-3) hover:bg-(--m-hover)"
          >
            <Maximize2 className="size-4" />
          </button>
          <button type="button" aria-label="Close" onClick={onClose} className="m-focus rounded p-1.5 text-(--m-ink-3) hover:bg-(--m-hover)">
            <X className="size-5" />
          </button>
        </div>
        <div className="m-scroll min-h-0 flex-1 overflow-y-auto">
          <Panel
            accountId={accountId}
            selection={selection}
            layout="panel"
            mode={mode}
            onSelectionChange={onChange}
            onClose={onClose}
            onPublished={() => onClose()}
            level={selection.level}
            ids={selection.ids}
          />
        </div>
      </aside>
    </div>
  );
}
