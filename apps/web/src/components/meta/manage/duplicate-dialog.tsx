"use client";
// "Duplicate" dialog: where the copies go (original/existing parent), number of copies (1-50),
// status of the copies, and whether to copy children. Copies are saved as drafts and named
// "<name> - Copy". OWNER: meta ui-manage.
// Source (verified 2026-11): "Duplicate campaigns, ad sets and ads in Ads Manager"
// https://www.facebook.com/business/help/1427458044152620

import { useMemo, useState } from "react";
import { useSimState } from "@/lib/sim/provider";
import { metaSpec } from "@/lib/meta/manage/engine";
import { MButton, MCheckbox, MDialog } from "./ui";
import { useMetaCommand } from "./use-meta-command";
import type { EditLevel } from "./edit-drawer";

const NOUN: Record<EditLevel, string> = { campaign: "campaign", adset: "ad set", ad: "ad" };

export function DuplicateDialog({
  accountId,
  level,
  ids,
  onClose,
  onDone,
}: {
  accountId: string;
  level: EditLevel;
  ids: string[];
  onClose: () => void;
  onDone: (newIds: string[]) => void;
}) {
  const state = useSimState();
  const run = useMetaCommand();
  const [copies, setCopies] = useState(1);
  const [status, setStatus] = useState<"PAUSED" | "INHERITED">("PAUSED");
  const [children, setChildren] = useState(true);
  const first = state ? (level === "adset" ? state.meta.adSets[ids[0]!] : level === "ad" ? state.meta.ads[ids[0]!] : null) : null;
  const [target, setTarget] = useState<string>(level === "adset" ? ((first as { campaignId?: string } | null)?.campaignId ?? "") : level === "ad" ? ((first as { adSetId?: string } | null)?.adSetId ?? "") : "");
  const [busy, setBusy] = useState(false);

  const parents = useMemo(() => {
    if (!state) return [];
    if (level === "adset") return Object.values(state.meta.campaigns).filter((c) => c.accountId === accountId && c.status !== "DELETED" && c.status !== "ARCHIVED").map((c) => ({ id: c.id, name: c.name }));
    if (level === "ad") return Object.values(state.meta.adSets).filter((s) => s.accountId === accountId && s.status !== "DELETED" && s.status !== "ARCHIVED").map((s) => ({ id: s.id, name: s.name }));
    return [];
  }, [state, level, accountId]);

  const go = async () => {
    setBusy(true);
    const all: string[] = [];
    for (const id of ids) {
      const payload: Record<string, unknown> = { level, id, copies, includeChildren: children, statusOption: status };
      if (level === "adset" && target) payload.targetCampaignId = target;
      if (level === "ad" && target) payload.targetAdSetId = target;
      const res = await run<{ ids?: string[] }>({ type: "meta.entities.duplicate", payload }, { surface: "meta.duplicate.action" });
      if (!res.ok) {
        setBusy(false);
        return;
      }
      all.push(...(res.data?.ids ?? []));
    }
    setBusy(false);
    onDone(all);
  };

  const noun = NOUN[level];
  const plural = ids.length > 1 ? `${ids.length} ${noun}s` : `1 ${noun}`;
  return (
    <MDialog
      open
      onClose={onClose}
      title={`Duplicate ${noun}${ids.length > 1 ? "s" : ""}`}
      width={500}
      footer={
        <>
          <MButton onClick={onClose}>Cancel</MButton>
          <MButton variant="primary" disabled={busy || copies < 1 || copies > metaSpec.OBJECT_LIMITS.duplicateCopiesMax} onClick={() => void go()}>
            {busy ? "Duplicating..." : "Duplicate"}
          </MButton>
        </>
      }
    >
      <div className="space-y-4 text-[13px]">
        <p className="text-(--m-ink-2)">You&apos;re duplicating {plural}. Copies are saved as drafts so you can review them before publishing.</p>
        {level !== "campaign" && (
          <label className="block">
            <span className="mb-1 block font-semibold">{level === "adset" ? "Campaign" : "Ad set"}</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="m-focus h-8 w-full rounded-md border border-(--m-rule) bg-(--m-card) px-2">
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[12px] text-(--m-ink-3)">Choose an existing {level === "adset" ? "campaign" : "ad set"} for the copies. The original is selected by default.</span>
          </label>
        )}
        <label className="block">
          <span className="mb-1 block font-semibold">Number of copies</span>
          <input
            type="number"
            min={1}
            max={metaSpec.OBJECT_LIMITS.duplicateCopiesMax}
            value={copies}
            onChange={(e) => setCopies(Math.floor(Number(e.target.value) || 0))}
            className="m-focus h-8 w-24 rounded-md border border-(--m-rule) bg-(--m-card) px-2"
          />
          {(copies < 1 || copies > metaSpec.OBJECT_LIMITS.duplicateCopiesMax) && <span className="mt-1 block text-[12px] text-(--m-red)">Enter a number from 1 to {metaSpec.OBJECT_LIMITS.duplicateCopiesMax}.</span>}
        </label>
        <fieldset>
          <legend className="mb-1 font-semibold">Status of copies</legend>
          <label className="flex items-center gap-2 py-0.5">
            <input type="radio" name="dup-status" checked={status === "PAUSED"} onChange={() => setStatus("PAUSED")} className="accent-(--m-blue)" />
            Off
          </label>
          <label className="flex items-center gap-2 py-0.5">
            <input type="radio" name="dup-status" checked={status === "INHERITED"} onChange={() => setStatus("INHERITED")} className="accent-(--m-blue)" />
            Same as original
          </label>
        </fieldset>
        {level !== "ad" && (
          <label className="flex items-center gap-2">
            <MCheckbox checked={children} onChange={setChildren} label="Duplicate children" />
            Also duplicate the {level === "campaign" ? "ad sets and ads" : "ads"} inside
          </label>
        )}
        <p className="text-[12px] text-(--m-ink-3)">Duplicated ads go through ad review when published. Each copy starts its own learning phase.</p>
      </div>
    </MDialog>
  );
}
