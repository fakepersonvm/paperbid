"use client";
// Delivery column: status dot + label, secondary line (learning progress, reason), "In draft"
// chip, and a hover card explaining the status the way Ads Manager's delivery tooltips do
// (learning progress, learning limited reason, rejection reasons with Request review, issues with
// one-click fixes). OWNER: meta ui-manage.
// Sources (verified 2026-11): delivery statuses https://www.facebook.com/business/help/2224914561162373 ;
// learning phase https://www.facebook.com/business/help/112167992830700 ;
// request another review https://www.facebook.com/business/help/2083565201907237

import Link from "next/link";
import type { MetaAd, MetaAdSet } from "@/lib/meta/manage/engine";
import { metaSpec } from "@/lib/meta/manage/engine";
import type { TableRow } from "@/lib/meta/manage/rows";
import { metaHref } from "@/lib/meta/manage/account";
import { fmtDateTime } from "@/lib/meta/manage/format";
import { learningLimitedGuidance } from "@/lib/meta/manage/learning";
import { MBadge, MButton, MHoverCard, MStatusDot } from "./ui";
import { useMetaCommand } from "./use-meta-command";
import { ReviewCoachTip } from "./coaching";

function LearningBar({ events }: { events: number }) {
  const need = metaSpec.LEARNING_PHASE.exitEvents;
  const pct = Math.min(100, (events / need) * 100);
  return (
    <div className="mt-2">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-(--m-rule-2)">
        <div className="h-full rounded-full bg-(--m-green)" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[12px] text-(--m-ink-2)">{metaSpec.LEARNING_MESSAGES.learningProgress(events, need)}</p>
    </div>
  );
}

function DeliveryDetails({ row, accountId }: { row: TableRow; accountId: string }) {
  const run = useMetaCommand();
  const d = row.delivery;
  const info = metaSpec.DELIVERY_STATUS_INFO[d.status];
  const adSet = row.level === "adset" ? (row.published as MetaAdSet) : null;
  const ad = row.level === "ad" ? (row.published as MetaAd) : null;
  const reason = adSet?.learning.limitedReason ? learningLimitedGuidance(adSet.learning.limitedReason, { accountId, campaignId: adSet.campaignId }) : null;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <MStatusDot tone={d.tone} />
        <span className="text-[14px] font-bold">{d.label}</span>
        <span className="ml-auto text-[11px] text-(--m-ink-3)">{d.effectiveStatus}</span>
      </div>
      <p className="text-(--m-ink-2)">{info?.description}</p>
      {d.status === "learning" && adSet && (
        <>
          <LearningBar events={adSet.learning.eventsSinceStart} />
          <p className="text-[12px] text-(--m-ink-3)">{metaSpec.LEARNING_MESSAGES.learning}</p>
          {adSet.learning.startedAt && <p className="text-[12px] text-(--m-ink-3)">Learning since {fmtDateTime(adSet.learning.startedAt)}</p>}
        </>
      )}
      {d.status === "learning_limited" && reason && (
        <div className="rounded-md bg-(--m-yellow-soft) p-2">
          <p className="font-semibold">{reason.label}</p>
          <p className="text-[12px] text-(--m-ink-2)">{reason.body}</p>
          {reason.links.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              {reason.links.map((l) => (
                <Link key={l.label} href={l.href} className="m-focus rounded text-[12px] font-semibold text-(--m-blue) hover:underline">
                  {l.label}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
      {(d.status === "rejected" || ad?.review.status === "REJECTED") && ad && (
        <div className="space-y-1.5">
          {ad.review.reasons.map((r, i) => (
            <div key={i} className="rounded-md bg-(--m-red-soft) p-2">
              <p className="font-semibold">{r.title}</p>
              <p className="text-[12px] text-(--m-ink-2)">{r.message}</p>
            </div>
          ))}
          <ReviewCoachTip adId={ad.id} className="text-[12px]" />
          {ad.review.appeal?.status === "in_review" || ad.review.status === "APPEAL_IN_REVIEW" ? (
            <p className="text-[12px] text-(--m-ink-2)">You requested another review. We&apos;ll notify you when it&apos;s complete.</p>
          ) : (
            <div className="flex gap-2">
              <MButton size="sm" variant="primary" onClick={() => void run({ type: "meta.ad.requestReview", payload: { adId: ad.id } }, { success: { title: "Review requested", description: "We'll review your ad again and let you know the outcome.", variant: "success" } })}>
                Request review
              </MButton>
              <Link href={metaHref("/meta/account_quality", accountId)} className="m-focus self-center rounded text-[12px] font-semibold text-(--m-blue) hover:underline">
                Go to Account quality
              </Link>
            </div>
          )}
        </div>
      )}
      {d.status === "in_review" && ad?.review.submittedAt && <p className="text-[12px] text-(--m-ink-3)">Submitted for review {fmtDateTime(ad.review.submittedAt)}.</p>}
      {d.status === "scheduled" && row.startTime && <p className="text-[12px] text-(--m-ink-2)">Starts {fmtDateTime(row.startTime)}</p>}
      {(d.status === "account_unsettled" || d.status === "pending_billing_info" || d.status === "spending_limit_reached") && (
        <Link href={metaHref("/meta/billing_hub/payment_activity", accountId)} className="m-focus inline-block rounded text-[12px] font-semibold text-(--m-blue) hover:underline">
          Go to Billing & payments
        </Link>
      )}
      {row.issues.length > 0 && (
        <ul className="space-y-1.5 border-t border-(--m-rule-2) pt-2">
          {row.issues.map((i) => (
            <li key={i.code + i.createdAt}>
              <p className="flex items-center gap-1.5 font-semibold">
                <MStatusDot tone={i.severity === "error" ? "red" : i.severity === "warning" ? "yellow" : "blue"} /> {i.title}
              </p>
              <p className="text-[12px] text-(--m-ink-2)">{i.message}</p>
              {i.fix && (
                <MButton size="sm" className="mt-1" onClick={() => void run({ type: i.fix!.command, payload: i.fix!.payload }, { success: { title: i.fix!.label, variant: "success" } })}>
                  {i.fix.label}
                </MButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {d.inDraft && <p className="border-t border-(--m-rule-2) pt-2 text-[12px] text-(--m-ink-2)">You have unpublished edits. Publish them to apply the changes.</p>}
    </div>
  );
}

export function DeliveryCell({ row, accountId }: { row: TableRow; accountId: string }) {
  const d = row.delivery;
  const adSet = row.level === "adset" ? (row.published as MetaAdSet) : null;
  let detail = d.detail;
  if (d.status === "learning_limited" && adSet?.learning.limitedReason) detail = metaSpec.LEARNING_LIMITED_REASONS[adSet.learning.limitedReason].label;
  return (
    <MHoverCard content={<DeliveryDetails row={row} accountId={accountId} />} width={320}>
      <span tabIndex={0} className="m-focus flex min-w-0 cursor-default flex-col rounded py-0.5">
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <MStatusDot tone={d.tone} />
          <span className="text-[13px]">{d.label}</span>
          {d.inDraft && <MBadge tone="gray">In draft</MBadge>}
        </span>
        {detail && <span className="max-w-[180px] truncate pl-3.5 text-[11px] text-(--m-ink-3)">{detail}</span>}
        {d.status === "learning" && adSet && (
          <span className="mt-0.5 ml-3.5 block h-1 w-24 overflow-hidden rounded-full bg-(--m-rule-2)">
            <span className="block h-full bg-(--m-green)" style={{ width: `${Math.min(100, (adSet.learning.eventsSinceStart / metaSpec.LEARNING_PHASE.exitEvents) * 100)}%` }} />
          </span>
        )}
      </span>
    </MHoverCard>
  );
}
