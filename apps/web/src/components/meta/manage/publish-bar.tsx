"use client";
// Bottom drafts bar: "You have N unpublished edits" with Discard drafts and Review and publish.
// Fixed contract (docs/platforms/meta.md 6.3) used by ui-create's full-screen edit view too.
// OWNER: meta ui-manage.

import { useMemo, useState } from "react";
import { Info } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { draftsOf } from "@/lib/meta/manage/engine";
import { MButton, MDialog } from "./ui";
import { ReviewPublishDialog, type PublishResult } from "./review-publish-dialog";
import { useMetaCommand } from "./use-meta-command";

export interface MetaPublishBarProps {
  accountId: string;
  /** Hide when there are no drafts (default true). */
  autoHide?: boolean;
  onPublished?(result: { published: { level: "campaign" | "adset" | "ad"; id: string }[] }): void;
}

export function MetaPublishBar({ accountId, autoHide = true, onPublished }: MetaPublishBarProps) {
  const state = useSimState();
  const run = useMetaCommand();
  const [review, setReview] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const drafts = useMemo(() => (state ? draftsOf(state, accountId) : []), [state, accountId]);
  const count = drafts.length;
  if (count === 0 && autoHide && !review) return null;
  const newCount = drafts.filter((d) => d.isNew).length;

  return (
    <>
      <div role="region" aria-label="Unpublished edits" className="sticky bottom-0 z-[500] flex flex-wrap items-center gap-3 border-t border-(--m-rule) bg-(--m-card) px-4 py-2.5 shadow-[0_-2px_8px_rgb(0_0_0/0.06)]">
        <Info className="size-4 shrink-0 text-(--m-blue)" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-[13px]">
          {count === 0 ? (
            "All edits are published."
          ) : (
            <>
              <span className="font-semibold">
                You have {count} unpublished {count === 1 ? "edit" : "edits"}.
              </span>{" "}
              <span className="text-(--m-ink-2)">{newCount ? `${newCount} new item${newCount === 1 ? "" : "s"} in draft. ` : ""}Drafts are saved automatically. Publish to make them live.</span>
            </>
          )}
        </p>
        <MButton disabled={count === 0} onClick={() => setConfirmDiscard(true)}>
          Discard drafts
        </MButton>
        <MButton variant="create" disabled={count === 0} onClick={() => setReview(true)}>
          Review and publish{count ? ` (${count})` : ""}
        </MButton>
      </div>
      <ReviewPublishDialog accountId={accountId} open={review} onClose={() => setReview(false)} onPublished={(r: PublishResult) => onPublished?.(r)} />
      <MDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title="Discard drafts?"
        width={440}
        footer={
          <>
            <MButton onClick={() => setConfirmDiscard(false)}>Cancel</MButton>
            <MButton
              variant="danger"
              onClick={async () => {
                setConfirmDiscard(false);
                await run({ type: "meta.drafts.discard", payload: { accountId } }, { success: { title: "Drafts discarded", variant: "default" }, surface: "meta.drafts.action" });
              }}
            >
              Discard drafts
            </MButton>
          </>
        }
      >
        <p className="text-[13px] text-(--m-ink-2)">
          This will discard {count} unpublished {count === 1 ? "edit" : "edits"}. {newCount ? "New campaigns, ad sets and ads that were never published will be deleted. " : ""}Published items go back to their last published version. You can&apos;t undo this.
        </p>
      </MDialog>
    </>
  );
}
