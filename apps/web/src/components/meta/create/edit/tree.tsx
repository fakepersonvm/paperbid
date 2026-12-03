"use client";
// OWNER: meta ui-create. Left tree of the full-screen edit view (campaign > ad sets > ads) with
// delivery status dots, draft/error markers, quick create, duplicate and delete, like Ads Manager.

import { useMemo } from "react";
import { AlertCircle, Copy, FolderClosed, LayoutGrid, MoreHorizontal, Plus, RectangleHorizontal, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { useMetaRun } from "@/lib/meta/create/hooks";
import type { ValidationItem } from "@/lib/meta/create/validate";
import { adSetsOf, adsOf, computeDeliveryStatus, withDraft, type MetaLevel } from "@/lib/meta/create/engine";
import { useEditorStore } from "./store";
import { MMenu, MToggle, StatusDot } from "../ui/primitives";

export interface TreeNode {
  level: MetaLevel;
  id: string;
  name: string;
  depth: number;
  parentId: string | null;
}

export function useTreeNodes(campaignId: string | null): TreeNode[] {
  const state = useSimState();
  const { pending } = useEditorStore();
  return useMemo(() => {
    if (!state || !campaignId || !state.meta.campaigns[campaignId]) return [];
    const nameOf = (id: string, e: { name: string }) => (pending[id]?.changes.name as string | undefined) ?? e.name;
    const c = withDraft(state.meta.campaigns[campaignId]!);
    const out: TreeNode[] = [{ level: "campaign", id: c.id, name: nameOf(c.id, c), depth: 0, parentId: null }];
    for (const s of adSetsOf(state, campaignId).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
      const sd = withDraft(s);
      out.push({ level: "adset", id: s.id, name: nameOf(s.id, sd), depth: 1, parentId: c.id });
      for (const a of adsOf(state, s.id).sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id))) {
        const ad = withDraft(a);
        out.push({ level: "ad", id: a.id, name: nameOf(a.id, ad), depth: 2, parentId: s.id });
      }
    }
    return out;
  }, [state, campaignId, pending]);
}

const ICON = { campaign: FolderClosed, adset: LayoutGrid, ad: RectangleHorizontal } as const;

export function EditTree({ campaignId, selectedId, onSelect, validation, compact }: { campaignId: string; selectedId: string; onSelect: (level: MetaLevel, id: string) => void; validation: ValidationItem[]; compact?: boolean }) {
  const state = useSimState();
  const run = useMetaRun();
  const store = useEditorStore();
  const nodes = useTreeNodes(campaignId);
  const errCount = (id: string) => validation.find((v) => v.id === id)?.errors.length ?? 0;

  const createAdSet = async () => {
    await store.flush();
    const r = await run<{ id: string }>({ type: "meta.adset.create", payload: { campaignId, asDraft: true } });
    if (r.ok && r.data?.id) onSelect("adset", r.data.id);
  };
  const createAd = async (adSetId: string) => {
    await store.flush();
    const r = await run<{ id: string }>({ type: "meta.ad.create", payload: { adSetId, asDraft: true } });
    if (r.ok && r.data?.id) onSelect("ad", r.data.id);
  };
  const duplicate = async (n: TreeNode) => {
    await store.flush();
    const r = await run<{ ids: string[] }>({ type: "meta.entities.duplicate", payload: { level: n.level, id: n.id, asDraft: true } }, { success: `${n.level === "adset" ? "Ad set" : n.level === "ad" ? "Ad" : "Campaign"} duplicated` });
    const id = r.data?.ids?.[0];
    if (r.ok && id && n.level !== "campaign") onSelect(n.level, id);
  };
  const remove = async (n: TreeNode) => {
    const r = await run({ type: "meta.entities.delete", payload: { level: n.level, ids: [n.id] } }, { success: "Deleted" });
    if (r.ok) {
      const parent = nodes.find((x) => x.id === n.parentId);
      if (parent) onSelect(parent.level, parent.id);
    }
  };
  const setStatus = (n: TreeNode, on: boolean) => {
    const raw = n.level === "campaign" ? state?.meta.campaigns[n.id] : n.level === "adset" ? state?.meta.adSets[n.id] : state?.meta.ads[n.id];
    if (!raw) return;
    if (raw.publishedAt) void run({ type: "meta.entities.setStatus", payload: { level: n.level, ids: [n.id], status: on ? "ACTIVE" : "PAUSED" } }, { success: on ? "Turned on" : "Turned off", surface: "meta.status.save" });
    else store.update(n.level, n.id, { status: on ? "ACTIVE" : "PAUSED" });
  };

  return (
    <nav aria-label="Campaign structure" className="space-y-0.5">
      {nodes.map((n) => {
        const Icon = ICON[n.level];
        const st = state ? computeDeliveryStatus(state, n.level, n.id) : null;
        const raw = n.level === "campaign" ? state?.meta.campaigns[n.id] : n.level === "adset" ? state?.meta.adSets[n.id] : state?.meta.ads[n.id];
        const status = (store.pending[n.id]?.changes.status as string | undefined) ?? (raw ? withDraft(raw as { draft: { changes: object } | null; status: string }).status : "ACTIVE");
        const errs = errCount(n.id);
        const sel = n.id === selectedId;
        const hasDraft = raw ? raw.publishedAt === null || raw.draft !== null || !!store.pending[n.id] : false;
        return (
          <div key={n.id}>
            <div className={cn("group flex items-center gap-1.5 rounded-md pr-1 transition-colors", sel ? "bg-(--m-sel)" : "hover:bg-(--m-hover)")} style={{ paddingLeft: 6 + n.depth * (compact ? 10 : 16) }}>
              <button type="button" onClick={() => onSelect(n.level, n.id)} aria-current={sel ? "true" : undefined} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left">
                <Icon className={cn("size-4 shrink-0", sel ? "text-(--m-blue)" : "text-(--m-ink-3)")} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[13px]", sel ? "font-semibold text-(--m-sel-ink)" : "text-(--m-ink)")}>{n.name || "Untitled"}</span>
                  {!compact && st && (
                    <span className="block">
                      <StatusDot tone={st.tone} label={raw?.publishedAt ? st.label : "Draft"} detail={raw?.publishedAt && hasDraft ? "In draft" : null} />
                    </span>
                  )}
                </span>
                {errs > 0 && (
                  <span className="flex items-center gap-0.5 text-[11px] font-semibold text-(--m-red)" title={`${errs} error${errs === 1 ? "" : "s"}`}>
                    <AlertCircle className="size-3.5" />
                    {errs}
                  </span>
                )}
              </button>
              <MToggle size="sm" checked={status === "ACTIVE"} label={`Turn ${n.name} ${status === "ACTIVE" ? "off" : "on"}`} onChange={(v) => setStatus(n, v)} />
              <MMenu
                align="right"
                trigger={({ toggle }) => (
                  <button type="button" onClick={toggle} aria-label={`More actions for ${n.name}`} className="rounded p-1 text-(--m-ink-3) opacity-60 group-hover:opacity-100 hover:bg-(--m-card)">
                    <MoreHorizontal className="size-4" />
                  </button>
                )}
                items={[
                  ...(n.level === "campaign" ? [{ label: <span className="flex items-center gap-2"><Plus className="size-4" /> Create ad set</span>, onClick: () => void createAdSet() }] : []),
                  ...(n.level === "adset" ? [{ label: <span className="flex items-center gap-2"><Plus className="size-4" /> Create ad</span>, onClick: () => void createAd(n.id) }] : []),
                  { label: <span className="flex items-center gap-2"><Copy className="size-4" /> Duplicate</span>, onClick: () => void duplicate(n) },
                  "divider" as const,
                  { label: <span className="flex items-center gap-2"><Trash2 className="size-4" /> Delete</span>, onClick: () => void remove(n), danger: true },
                ]}
              />
            </div>
          </div>
        );
      })}
      {nodes.length > 0 && (
        <div className="space-y-0.5 pt-2">
          <button type="button" onClick={() => void createAdSet()} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] font-semibold text-(--m-blue) hover:bg-(--m-hover)">
            <Plus className="size-4" /> Create ad set
          </button>
          {(() => {
            const sel = nodes.find((n) => n.id === selectedId);
            const adSetId = sel?.level === "adset" ? sel.id : sel?.level === "ad" ? sel.parentId : nodes.find((n) => n.level === "adset")?.id;
            return adSetId ? (
              <button type="button" onClick={() => void createAd(adSetId)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] font-semibold text-(--m-blue) hover:bg-(--m-hover)">
                <Plus className="size-4" /> Create ad
              </button>
            ) : null;
          })()}
        </div>
      )}
    </nav>
  );
}
