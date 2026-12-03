"use client";
// Opportunity score and recommendations: score 0-100, recommendations with point values,
// Apply (runs the recommendation's command) and Dismiss with a reason. OWNER: meta ui-manage.
// Source (verified 2026-11): "About opportunity score" https://www.facebook.com/business/help/1176080130318380
// Coaching: recommendations are suggestions that serve Meta's goals too; the learner decides.

import Link from "next/link";
import { useState } from "react";
import { useSimState } from "@/lib/sim/provider";
import { metaHref, useMetaAccountId } from "@/lib/meta/manage/account";
import { fmtDate } from "@/lib/meta/manage/format";
import { recommendationReviewLink } from "@/lib/meta/manage/learning";
import { MBadge, MButton, MDialog, MTabs } from "./ui";
import { useMetaCommand } from "./use-meta-command";
import { CoachTip } from "./coaching";

const DISMISS_REASONS = ["Not relevant to my business", "Already tried it", "Doesn't fit my strategy", "Something else"];
const TAB = { campaign: "campaigns", adset: "adsets", ad: "ads" } as const;
const PARAM = { campaign: "selected_campaign_ids", adset: "selected_adset_ids", ad: "selected_ad_ids" } as const;

export function Opportunities() {
  const state = useSimState()!;
  const accountId = useMetaAccountId()!;
  const run = useMetaCommand();
  const [tab, setTab] = useState<"active" | "applied" | "dismissed">("active");
  const [dismissing, setDismissing] = useState<string | null>(null);
  const [reason, setReason] = useState(DISMISS_REASONS[0]!);
  const settings = state.meta.accounts[accountId];
  const all = Object.values(state.meta.recommendations).filter((r) => r.accountId === accountId);
  const list = all.filter((r) => r.status === tab).sort((a, b) => b.points - a.points);
  const score = settings?.opportunityScore.score ?? 0;
  const potential = all.filter((r) => r.status === "active").reduce((n, r) => n + r.points, 0);
  const entityName = (level: string, id: string | null) => {
    if (!id) return null;
    return (level === "campaign" ? state.meta.campaigns[id] : level === "adset" ? state.meta.adSets[id] : state.meta.ads[id])?.name ?? id;
  };
  return (
    <div className="mx-auto w-full max-w-[960px] space-y-4 px-4 py-4">
      <h1 className="text-[20px] font-bold">Opportunity score</h1>
      <section className="flex flex-wrap items-center gap-6 rounded-xl border border-(--m-rule) bg-(--m-card) p-5">
        <div className="grid size-28 place-items-center rounded-full" style={{ background: `conic-gradient(var(--m-blue) ${score * 3.6}deg, var(--m-rule-2) 0)` }}>
          <span className="grid size-[92px] place-items-center rounded-full bg-(--m-card)">
            <span className="text-center">
              <span className="block text-[28px] leading-none font-bold">{settings?.opportunityScore.updatedAt ? score : "—"}</span>
              <span className="text-[11px] text-(--m-ink-3)">out of 100</span>
            </span>
          </span>
        </div>
        <div className="min-w-0 flex-1 text-[13px]">
          <p className="text-[15px] font-bold">Your opportunity score</p>
          <p className="mt-1 text-(--m-ink-2)">
            Opportunity score shows how well your ad account is set up to perform. Applying recommendations can raise it by up to {potential} points. It updates in real time as you apply recommendations and daily as your ads run.
          </p>
          {settings?.opportunityScore.updatedAt && <p className="mt-1 text-[12px] text-(--m-ink-3)">Last updated {fmtDate(settings.opportunityScore.updatedAt)}</p>}
        </div>
      </section>
      <CoachTip id="opportunity" title="Recommendations are suggestions, not rules">
        Many recommendations push more automation (Advantage+), bigger budgets or more ad sets consolidated. They often help, but read each one and decide whether it fits your goal before applying.
      </CoachTip>
      <MTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "active", label: `Recommendations (${all.filter((r) => r.status === "active").length})` },
          { id: "applied", label: "Applied" },
          { id: "dismissed", label: "Dismissed" },
        ]}
      />
      <ul className="space-y-3">
        {list.length === 0 && (
          <li className="rounded-xl border border-(--m-rule) bg-(--m-card) px-4 py-10 text-center text-[13px] text-(--m-ink-3)">
            {tab === "active" ? "No recommendations right now. Recommendations appear once your campaigns have been running for a while." : "Nothing here yet."}
          </li>
        )}
        {list.map((r) => {
          const name = entityName(r.level, r.entityId);
          const review = recommendationReviewLink(r, accountId, (id) => state.meta.adSets[id]?.campaignId ?? null);
          return (
            <li key={r.id} className="rounded-xl border border-(--m-rule) bg-(--m-card) p-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-bold">{r.title}</h2>
                    {r.status === "active" && <MBadge tone="blue">+{r.points} points</MBadge>}
                  </div>
                  <p className="mt-1 text-[13px] text-(--m-ink-2)">{r.body}</p>
                  {r.estimatedImpact && <p className="mt-1 text-[13px] font-semibold text-(--m-green)">{r.estimatedImpact}</p>}
                  {name && r.level !== "account" && r.entityId && (
                    <p className="mt-1 text-[12px] text-(--m-ink-3)">
                      Applies to{" "}
                      <Link href={metaHref(`/meta/adsmanager/manage/${TAB[r.level]}`, accountId, { [PARAM[r.level]]: r.entityId })} className="font-semibold text-(--m-blue) hover:underline">
                        {name}
                      </Link>
                    </p>
                  )}
                  {r.status === "dismissed" && r.dismissReason && <p className="mt-1 text-[12px] text-(--m-ink-3)">Dismissed: {r.dismissReason}</p>}
                </div>
                {r.status === "active" && (
                  <div className="flex gap-2">
                    <MButton onClick={() => setDismissing(r.id)}>Dismiss</MButton>
                    {review ? (
                      <Link href={review.href} className="m-focus inline-flex h-9 items-center rounded-md border border-transparent bg-(--m-blue) px-3 text-[13px] font-semibold text-(--m-on-blue) hover:bg-(--m-blue-hover)">
                        {review.label}
                      </Link>
                    ) : (
                      <MButton variant="primary" disabled={!r.apply} title={r.apply ? undefined : "Apply this from the campaign's settings"} onClick={() => void run({ type: "meta.recommendation.apply", payload: { recommendationId: r.id } }, { success: { title: "Recommendation applied", description: r.title, variant: "success" } })}>
                        Apply
                      </MButton>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <MDialog
        open={!!dismissing}
        onClose={() => setDismissing(null)}
        title="Dismiss recommendation"
        width={440}
        footer={
          <>
            <MButton onClick={() => setDismissing(null)}>Cancel</MButton>
            <MButton
              variant="primary"
              onClick={() => {
                const id = dismissing!;
                setDismissing(null);
                void run({ type: "meta.recommendation.dismiss", payload: { recommendationId: id, reason } }, { success: { title: "Recommendation dismissed", variant: "default" } });
              }}
            >
              Dismiss
            </MButton>
          </>
        }
      >
        <fieldset className="space-y-1.5 text-[13px]">
          <legend className="mb-1 font-semibold">Why are you dismissing this?</legend>
          {DISMISS_REASONS.map((d) => (
            <label key={d} className="flex items-center gap-2">
              <input type="radio" name="dismiss-reason" checked={reason === d} onChange={() => setReason(d)} className="accent-(--m-blue)" /> {d}
            </label>
          ))}
        </fieldset>
      </MDialog>
    </div>
  );
}
