"use client";
// Account quality: ad account standing (from the policy ledger, `policy.account`), restriction
// with Request review, and every rejected ad with its policy reasons and Request review.
// OWNER: meta ui-manage.
// Sources (verified 2026-11): Account Quality https://www.facebook.com/business/help/422289316306981 ;
// request another review https://www.facebook.com/business/help/2083565201907237 ;
// Advertising Standards https://transparency.meta.com/policies/ad-standards/

import Link from "next/link";
import { useMemo } from "react";
import { query } from "@paperbid/engine";
import { useSimState } from "@/lib/sim/provider";
import { metaHref, useMetaAccountId } from "@/lib/meta/manage/account";
import { fmtDateTime } from "@/lib/meta/manage/format";
import { metaSpec } from "@/lib/meta/manage/engine";
import { MBadge, MButton, MNotice, MStatusDot } from "./ui";
import { useMetaCommand } from "./use-meta-command";
import { CoachTip, ReviewCoachTip } from "./coaching";

interface PolicyAccountView {
  status: "good_standing" | "warning" | "at_risk" | "on_hold" | "restricted" | "suspended";
  reason: string | null;
  violations: { policyName: string; at: string; overturned: boolean; ref?: { kind: string; id: string } }[];
  review: { requestedAt: string; resolveAt: string; status: string } | null;
  canRequestReview: boolean;
}

const STATUS: Record<PolicyAccountView["status"], { label: string; tone: "green" | "yellow" | "red"; body: string }> = {
  good_standing: { label: "No issues", tone: "green", body: "Your ad account is in good standing. Keep following our Advertising Standards to avoid restrictions." },
  warning: { label: "Some of your ads were rejected", tone: "yellow", body: "Some of your ads didn't follow our Advertising Standards. More rejections can lead to restrictions on your ad account." },
  at_risk: { label: "Your ad account is at risk of being restricted", tone: "yellow", body: "Several of your ads were rejected recently. If more ads are rejected, your ad account may be restricted from advertising." },
  on_hold: { label: "Ad account on hold", tone: "red", body: "Your ad account is on hold." },
  restricted: { label: "Your ad account has been restricted from advertising", tone: "red", body: "Your ad account doesn't follow our Advertising Standards. Your ads have stopped running. If you think this is a mistake, you can request a review." },
  suspended: { label: "Ad account restricted", tone: "red", body: "Your ad account is restricted." },
};

function safePolicy(state: ReturnType<typeof useSimState>, accountId: string): PolicyAccountView | null {
  if (!state) return null;
  try {
    return query<PolicyAccountView>(state, "policy.account", { accountId });
  } catch {
    return null;
  }
}

export function AccountQuality() {
  const state = useSimState()!;
  const accountId = useMetaAccountId()!;
  const run = useMetaCommand();
  const policy = useMemo(() => safePolicy(state, accountId), [state, accountId]);
  const rejected = Object.values(state.meta.ads).filter((a) => a.accountId === accountId && a.status !== "DELETED" && (a.review.status === "REJECTED" || a.review.status === "APPEAL_IN_REVIEW" || a.review.status === "APPROVED_LIMITED"));
  const st = STATUS[policy?.status ?? "good_standing"];
  const acct = state.accounts[accountId]!;
  return (
    <div className="mx-auto w-full max-w-[960px] space-y-4 px-4 py-4">
      <h1 className="text-[20px] font-bold">Account quality</h1>
      <section className="rounded-xl border border-(--m-rule) bg-(--m-card) p-5">
        <div className="flex items-center gap-2">
          <MStatusDot tone={st.tone} className="size-3" />
          <h2 className="text-[16px] font-bold">{st.label}</h2>
        </div>
        <p className="mt-1 text-[13px] text-(--m-ink-2)">{st.body}</p>
        {policy?.reason && <p className="mt-1 text-[13px]">Reason: {policy.reason}</p>}
        <p className="mt-2 text-[12px] text-(--m-ink-3)">
          {acct.name} · Ad account ID {accountId.replace(/^act_/, "")}
        </p>
        {policy?.review?.status === "pending" && (
          <MNotice className="mt-3" tone="info" title="Review in progress">
            You requested a review on {fmtDateTime(policy.review.requestedAt)}. We&apos;ll notify you when it&apos;s complete.
          </MNotice>
        )}
        {policy?.canRequestReview && (
          <MButton className="mt-3" variant="primary" onClick={() => void run({ type: "policy.account.requestReview", payload: { accountId } }, { success: { title: "Review requested", description: "We'll review your ad account and notify you of our decision.", variant: "success" } })}>
            Request review
          </MButton>
        )}
      </section>
      <CoachTip id="quality" title="Fix, then appeal">
        If an ad was rejected, read the policy reason first. Edit the ad (that starts a fresh review) when the reviewer was right, and request a review only when nothing in the ad matches the policy cited (reviewers do make mistakes). Repeated rejections can restrict the whole account.
      </CoachTip>
      <section className="rounded-xl border border-(--m-rule) bg-(--m-card)">
        <h2 className="border-b border-(--m-rule) px-5 py-3 text-[15px] font-bold">Ads with issues ({rejected.length})</h2>
        {rejected.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13px] text-(--m-ink-3)">None of your ads have been rejected or limited.</p>
        ) : (
          <ul>
            {rejected.map((a) => (
              <li key={a.id} className="border-t border-(--m-rule-2) px-5 py-3 first:border-t-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={metaHref("/meta/adsmanager/manage/ads", accountId, { selected_ad_ids: a.id })} className="font-semibold text-(--m-blue) hover:underline">
                    {a.name}
                  </Link>
                  {a.review.status === "REJECTED" && <MBadge tone="red">Rejected</MBadge>}
                  {a.review.status === "APPEAL_IN_REVIEW" && <MBadge tone="blue">In review (requested)</MBadge>}
                  {a.review.status === "APPROVED_LIMITED" && <MBadge tone="yellow">Active (limited)</MBadge>}
                  <span className="ml-auto text-[12px] text-(--m-ink-3)">{a.review.reviewedAt ? `Reviewed ${fmtDateTime(a.review.reviewedAt)}` : ""}</span>
                </div>
                {a.review.reasons.map((r, i) => (
                  <div key={i} className="mt-2 rounded-md bg-(--m-card-2) p-2 text-[13px]">
                    <p className="font-semibold">{r.title}</p>
                    <p className="text-(--m-ink-2)">{r.message}</p>
                    {r.placements?.length ? <p className="mt-1 text-[12px] text-(--m-ink-3)">Limited in: {r.placements.map((p) => metaSpec.PLACEMENTS[p]?.label ?? p).join(", ")}</p> : null}
                  </div>
                ))}
                <ReviewCoachTip adId={a.id} className="mt-2" />
                {a.review.status === "REJECTED" && (
                  <div className="mt-2 flex gap-2">
                    <MButton size="sm" variant="primary" onClick={() => void run({ type: "meta.ad.requestReview", payload: { adId: a.id } }, { success: { title: "Review requested", variant: "success" } })}>
                      Request review
                    </MButton>
                    <Link href={metaHref("/meta/adsmanager/manage/ads", accountId, { selected_ad_ids: a.id, edit: "1" })} className="m-focus inline-flex h-7 items-center rounded-md border border-(--m-rule) px-2.5 text-[12px] font-semibold hover:bg-(--m-hover)">
                      Edit ad
                    </Link>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {policy && policy.violations.length > 0 && (
        <section className="rounded-xl border border-(--m-rule) bg-(--m-card)">
          <h2 className="border-b border-(--m-rule) px-5 py-3 text-[15px] font-bold">Policy history (last 90 days)</h2>
          <ul className="text-[13px]">
            {policy.violations.map((v, i) => (
              <li key={i} className="flex flex-wrap gap-2 border-t border-(--m-rule-2) px-5 py-2 first:border-t-0">
                <span className="font-semibold">{v.policyName}</span>
                {v.overturned && <MBadge tone="green">Overturned</MBadge>}
                <span className="ml-auto text-(--m-ink-3)">{fmtDateTime(v.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
