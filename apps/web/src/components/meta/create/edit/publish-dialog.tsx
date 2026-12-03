"use client";
// OWNER: meta ui-create. "Review and publish" from inside the edit view: lists every unpublished item
// in the campaign tree with its changes, blocks on validation errors (click to jump to the field),
// shows warnings (learning-phase resets, text truncation, missing 9:16 media), then dispatches
// meta.drafts.publish for those ids. Honors chaos ui_spinner_hang (Publish spinner hangs) and
// ui_toast_error (generic error toast although the publish succeeded) via the shell's glitch kit.

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { HangingSpinner, glitchToast, useHangingAction } from "@/components/glitch";
import { useMetaRun } from "@/lib/meta/create/hooks";
import type { ValidationItem } from "@/lib/meta/create/validate";
import { LEVEL_LABEL, type MetaLevel } from "@/lib/meta/create/engine";
import { MBadge, MBanner, MButton, MDialog } from "../ui/primitives";

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  status: "Status",
  budget: "Budget",
  bidStrategy: "Bid strategy",
  bidAmount: "Bid amount",
  roasGoal: "ROAS goal",
  audience: "Audience",
  placements: "Placements",
  schedule: "Schedule",
  creative: "Ad creative",
  identity: "Identity",
  tracking: "Tracking",
  attribution: "Attribution setting",
  performanceGoal: "Performance goal",
  conversionLocation: "Conversion location",
  conversionEvent: "Conversion event",
  advantageCampaignBudget: "Advantage+ campaign budget",
  advantagePlusSetup: "Advantage+ campaign setup",
  specialAdCategories: "Special ad categories",
  spendCap: "Campaign spending limit",
  budgetSchedules: "Budget scheduling",
  dayparting: "Ad scheduling",
  spendLimits: "Ad set spend limits",
  frequencyCap: "Frequency cap",
  dsaBeneficiary: "Beneficiary",
  dsaPayor: "Payer",
};

export interface PublishTarget {
  level: MetaLevel;
  id: string;
}

export function PublishDialog({ open, onClose, accountId, targets, validation, onJump, onPublished }: { open: boolean; onClose: () => void; accountId: string; targets: PublishTarget[]; validation: ValidationItem[]; onJump: (level: MetaLevel, id: string, field?: string) => void; onPublished: (r: { published: { level: MetaLevel; id: string }[] }) => void }) {
  const state = useSimState();
  const run = useMetaRun();
  const pub = useHangingAction("meta.publish", accountId);
  const [error, setError] = useState<string | null>(null);
  const items = useMemo(
    () =>
      targets.map((t) => {
        const e = t.level === "campaign" ? state?.meta.campaigns[t.id] : t.level === "adset" ? state?.meta.adSets[t.id] : state?.meta.ads[t.id];
        const v = validation.find((x) => x.id === t.id);
        const changed = e?.draft ? Object.keys(e.draft.changes as object) : [];
        return { ...t, name: (e?.draft?.changes as { name?: string } | undefined)?.name ?? e?.name ?? t.id, isNew: e?.publishedAt === null, changed, errors: v?.errors ?? [], warnings: v?.warnings ?? [] };
      }),
    [targets, state, validation],
  );
  const errorCount = items.reduce((n, i) => n + i.errors.length, 0);

  const publish = () =>
    pub.run(async () => {
      setError(null);
      const r = await run<{ published: { level: MetaLevel; id: string }[]; reviewSubmitted?: string[] }>({ type: "meta.drafts.publish", payload: { accountId, ids: targets.map((t) => t.id) } }, { quiet: true });
      if (!r.ok) {
        setError(r.error?.message ?? "Something went wrong. Please try again.");
        return;
      }
      const reviewed = r.data?.reviewSubmitted?.length ?? 0;
      glitchToast(r.state, "meta.publish", { title: "Published", description: reviewed ? `${reviewed} ad${reviewed === 1 ? " is" : "s are"} in review. Most ads are reviewed within 24 hours.` : "Your changes are live.", variant: "success" }, accountId);
      onPublished({ published: r.data?.published ?? targets });
      onClose();
    });

  return (
    <MDialog
      open={open}
      onClose={onClose}
      title="Review and publish"
      subtitle={`${items.length} item${items.length === 1 ? "" : "s"} with unpublished edits`}
      width="max-w-2xl"
      dismissible={!pub.pending}
      footer={
        <>
          <HangingSpinner state={pub} label="Publishing" className="mr-auto" />
          <MButton onClick={onClose} disabled={pub.pending}>
            Close
          </MButton>
          <MButton variant="success" disabled={errorCount > 0 || items.length === 0} loading={pub.pending} onClick={() => void publish()}>
            Publish
          </MButton>
        </>
      }
    >
      <div className="space-y-3">
        {errorCount > 0 ? (
          <MBanner tone="error" title={`${errorCount} error${errorCount === 1 ? "" : "s"} need your attention before you can publish`}>
            Fix the items below. Click an error to go to the setting.
          </MBanner>
        ) : (
          <MBanner tone="success" title="Ready to publish">
            New ads and ads with creative, targeting or destination changes are reviewed before they run.
          </MBanner>
        )}
        {error && <MBanner tone="error" title="Couldn't publish">{error.split("\n").map((l, i) => <span key={i} className="block">{l}</span>)}</MBanner>}
        <ul className="divide-y divide-(--m-rule-2) rounded-md border border-(--m-rule)">
          {items.map((it) => (
            <li key={it.id} className="px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {it.errors.length ? <XCircle className="size-4 text-(--m-red)" /> : <CheckCircle2 className="size-4 text-(--m-green)" />}
                <button type="button" className="text-[13px] font-semibold hover:underline" onClick={() => onJump(it.level, it.id)}>
                  {it.name}
                </button>
                <span className="text-[12px] text-(--m-ink-3) capitalize">{LEVEL_LABEL[it.level]}</span>
                {it.isNew ? <MBadge tone="green">New</MBadge> : <MBadge>Edited</MBadge>}
              </div>
              {!it.isNew && it.changed.length > 0 && <p className="mt-1 pl-6 text-[12px] text-(--m-ink-2)">Changed: {it.changed.map((k) => FIELD_LABELS[k] ?? k).join(", ")}</p>}
              {it.errors.map((e, i) => (
                <button key={`e${i}`} type="button" onClick={() => onJump(it.level, it.id, e.field)} className="mt-1 flex w-full items-start gap-1.5 pl-6 text-left text-[12px] text-(--m-red) hover:underline">
                  <ArrowRight className="mt-0.5 size-3 shrink-0" /> {e.message}
                </button>
              ))}
              {it.warnings.map((w, i) => (
                <p key={`w${i}`} className="mt-1 flex items-start gap-1.5 pl-6 text-[12px] text-(--m-yellow)">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" /> {w.message}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </div>
    </MDialog>
  );
}
