"use client";
// "Review and publish" dialog: every unpublished item with its changes (before → after),
// validation errors and warnings, per-item selection, then Publish. OWNER: meta ui-manage.
// Source (verified 2026-11): "About drafts in Ads Manager" / "Review and publish your ads"
// https://www.facebook.com/business/help/1630566300492547

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, XCircle } from "lucide-react";
import type { SimError } from "@paperbid/engine";
import { useSimState } from "@/lib/sim/provider";
import { HangingSpinner, glitchToast, useHangingAction } from "@/components/glitch";
import { MBadge, MButton, MCheckbox, MDialog, MNotice } from "./ui";
import { draftItems, LEVEL_NOUN, type DraftItem } from "./drafts";
import { useSim } from "@/lib/sim/provider";
import { errorToast } from "./use-meta-command";

export interface PublishResult {
  published: { level: "campaign" | "adset" | "ad"; id: string }[];
  reviewSubmitted?: string[];
}

function ItemRow({ item, checked, onCheck }: { item: DraftItem; checked: boolean; onCheck: (v: boolean) => void }) {
  return (
    <li className="flex gap-3 border-b border-(--m-rule-2) py-2.5 last:border-b-0">
      <MCheckbox checked={checked} onChange={onCheck} label={`Publish ${item.name}`} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{item.name}</span>
          {item.isNew ? <MBadge tone="green">New</MBadge> : <MBadge tone="gray">Edited</MBadge>}
        </div>
        {item.parentName && <p className="text-[12px] text-(--m-ink-3)">in {item.parentName}</p>}
        {item.changes.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {item.changes.map((c) => (
              <li key={c.field} className="flex flex-wrap items-center gap-1 text-[12px] text-(--m-ink-2)">
                <span className="font-semibold text-(--m-ink)">{c.label}:</span>
                {c.before !== null && (
                  <>
                    <span className="line-through decoration-(--m-ink-3)">{c.before}</span>
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </>
                )}
                <span>{c.after}</span>
              </li>
            ))}
          </ul>
        )}
        {item.errors.map((e, i) => (
          <p key={`e${i}`} className="mt-1 flex items-start gap-1 text-[12px] text-(--m-red)">
            <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {e.message}
          </p>
        ))}
        {item.warnings.map((w, i) => (
          <p key={`w${i}`} className="mt-1 flex items-start gap-1 text-[12px] text-(--m-yellow)">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {w.message}
          </p>
        ))}
      </div>
    </li>
  );
}

export function ReviewPublishDialog({ accountId, open, onClose, onPublished }: { accountId: string; open: boolean; onClose: () => void; onPublished?: (r: PublishResult) => void }) {
  const state = useSimState();
  const { dispatch } = useSim();
  const items = useMemo(() => (state && open ? draftItems(state, accountId, true) : []), [state, accountId, open]);
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [error, setError] = useState<SimError | null>(null);
  const pub = useHangingAction("meta.publish", accountId);
  const selected = items.filter((i) => !unchecked.includes(i.id));
  const blocking = selected.reduce((n, i) => n + i.errors.length, 0);

  const publish = () =>
    pub.run(async () => {
      setError(null);
      const ids = selected.length === items.length ? undefined : selected.map((i) => i.id);
      const res = await dispatch<PublishResult>({ type: "meta.drafts.publish", payload: { accountId, ...(ids ? { ids } : {}) } });
      if (!res.ok) {
        if (res.error?.transient) errorToast(res.error, () => void publish());
        else setError(res.error ?? { code: "unknown", message: "Something went wrong" });
        return;
      }
      const n = res.data?.reviewSubmitted?.length ?? 0;
      glitchToast(res.state, "meta.publish", {
        title: "Your changes were published",
        description: n ? `${n} ad${n === 1 ? " is" : "s are"} now in review. Most ads are reviewed within 24 hours.` : undefined,
        variant: "success",
      }, String(res.state.log.at(-1)?.seq ?? ""));
      setUnchecked([]);
      onPublished?.(res.data ?? { published: [] });
      onClose();
    });

  const groups: [string, DraftItem[]][] = (["campaign", "adset", "ad"] as const)
    .map((l) => [l, items.filter((i) => i.level === l)] as [string, DraftItem[]])
    .filter(([, l]) => l.length > 0);

  return (
    <MDialog
      open={open}
      onClose={() => !pub.pending && onClose()}
      dismissible={!pub.pending}
      title="Review and publish"
      description={`${items.length} unpublished item${items.length === 1 ? "" : "s"}. Review your edits before you publish them.`}
      width={680}
      footer={
        <>
          <HangingSpinner state={pub} label="Publishing" className="mr-auto text-(--m-ink-2)" />
          <MButton onClick={onClose} disabled={pub.pending}>
            Close
          </MButton>
          <MButton variant="create" disabled={pub.pending || selected.length === 0} onClick={() => void publish()}>
            {pub.pending ? "Publishing..." : `Publish${selected.length !== items.length ? ` ${selected.length}` : ""}`}
          </MButton>
        </>
      }
    >
      {items.length === 0 ? (
        <p className="py-6 text-center text-(--m-ink-2)">You don&apos;t have any unpublished edits.</p>
      ) : (
        <div className="space-y-4">
          {error && (
            <MNotice tone="error" title={error.title ?? "Fix errors before publishing"}>
              <span className="whitespace-pre-line">{error.message}</span>
            </MNotice>
          )}
          {blocking > 0 && !error && (
            <MNotice tone="error" title="Fix errors before publishing">
              {blocking} error{blocking === 1 ? "" : "s"} need{blocking === 1 ? "s" : ""} your attention. Edit the items below, or uncheck them to publish the rest.
            </MNotice>
          )}
          {groups.map(([level, list]) => {
            const [one, many] = LEVEL_NOUN[level as keyof typeof LEVEL_NOUN];
            return (
              <section key={level}>
                <h3 className="mb-1 text-[13px] font-bold text-(--m-ink-2) capitalize">
                  {list.length} {list.length === 1 ? one : many}
                </h3>
                <ul>
                  {list.map((i) => (
                    <ItemRow key={i.id} item={i} checked={!unchecked.includes(i.id)} onCheck={(v) => setUnchecked((u) => (v ? u.filter((x) => x !== i.id) : [...u, i.id]))} />
                  ))}
                </ul>
              </section>
            );
          })}
          <p className="text-[12px] text-(--m-ink-3)">
            New ads and edits to creative, targeting or destination go through ad review before they run. Edits to published ad sets may cause them to re-enter the learning phase.
          </p>
        </div>
      )}
    </MDialog>
  );
}
