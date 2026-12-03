"use client";
// Tools > Policy manager: Issues (disapproved and limited ads, assets, keywords, asset groups with policy names,
// evidence and fixes), appeals ("Dispute decision" / "Made changes to comply"), Appeal history, Advertiser
// verification, Certifications, plus account-level enforcement (warnings, strikes, suspension) from src/policy.
// Sources: https://support.google.com/google-ads/answer/9180826 (Policy manager), /1722120 (fix disapproved ads),
// https://support.google.com/adspolicy/answer/10922738 (strikes). Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GDialog, GEmpty, GPage, GRadio, GSpinner, GTable, GTabs, KeyValue, StatusDot } from "../ui";
import { safeQuery, useGHref, useGRun, useGoogle } from "../hooks";
import { APPEAL_OPTIONS, POLICY_MANAGER, POLICY_TOPICS, type GooglePolicySummary } from "../lib/engine";
import { gDate, gDateTime } from "../lib/format";
import { REVIEW_MISTAKE_HINT } from "@paperbid/engine";
import { NoAccount } from "../wizard/campaign-wizard";

interface IssueRow {
  key: string;
  entity: "ad" | "asset" | "keyword" | "assetGroup";
  id: string;
  label: string;
  where: string;
  policy: GooglePolicySummary;
  editHref: string;
}

function statusOf(p: GooglePolicySummary): { tone: "red" | "yellow" | "grey" | "green"; label: string } {
  if (p.appeal?.status === "IN_PROGRESS") return { tone: "grey", label: "Appeal in progress" };
  if (p.approvalStatus === "DISAPPROVED") return { tone: "red", label: "Disapproved" };
  if (p.approvalStatus === "APPROVED_LIMITED") return { tone: "yellow", label: "Eligible (limited)" };
  if (p.approvalStatus === "AREA_OF_INTEREST_ONLY") return { tone: "yellow", label: "Eligible (limited all locations)" };
  if (p.reviewStatus === "REVIEW_IN_PROGRESS") return { tone: "grey", label: "Under review" };
  return { tone: "green", label: "Eligible" };
}

export function PolicyManagerPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const href = useGHref();
  const [tab, setTab] = useState<"issues" | "appeal-history" | "advertiser-verification" | "certifications">("issues");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [appealOpen, setAppealOpen] = useState(false);
  const [reason, setReason] = useState<"DISPUTE_DECISION" | "MADE_CHANGES">("DISPUTE_DECISION");
  const [confirmed, setConfirmed] = useState(false);
  const rows: IssueRow[] = useMemo(() => {
    const out: IssueRow[] = [];
    const g = ctx.g;
    for (const a of Object.values(g.ads)) {
      if (a.customerId !== ctx.accountId || a.status === "REMOVED") continue;
      if (a.policy.approvalStatus === "APPROVED" && !a.policy.appeal) continue;
      if (a.policy.approvalStatus === "UNKNOWN" && !a.policy.appeal) continue;
      const head = "headlines" in a && Array.isArray(a.headlines) ? (a.headlines as Array<{ text: string }>).slice(0, 2).map((h) => h.text).join(" | ") : (a.name ?? a.type);
      out.push({ key: `ad:${a.id}`, entity: "ad", id: a.id, label: head || "Ad", where: `${g.campaigns[a.campaignId]?.name ?? ""} > ${g.adGroups[a.adGroupId]?.name ?? ""}`, policy: a.policy, editHref: href("/google/aw/ads/edit", { adId: a.id }) });
    }
    for (const a of Object.values(g.assets)) {
      if (a.customerId !== ctx.accountId) continue;
      if (a.policy.approvalStatus === "APPROVED" || a.policy.approvalStatus === "UNKNOWN") if (!a.policy.appeal) continue;
      const d = a.data;
      const label = d.type === "TEXT" ? d.text : d.type === "SITELINK" ? d.linkText : d.type === "CALLOUT" ? d.calloutText : (a.name ?? a.type);
      out.push({ key: `asset:${a.id}`, entity: "asset", id: a.id, label, where: `Asset · ${a.type.toLowerCase().replace(/_/g, " ")}`, policy: a.policy, editHref: href("/google/aw/assets") });
    }
    for (const k of Object.values(g.adGroupCriteria)) {
      if (k.customerId !== ctx.accountId || k.target.kind !== "KEYWORD" || !k.policy || k.status === "REMOVED") continue;
      if ((k.policy.approvalStatus === "APPROVED" || k.policy.approvalStatus === "UNKNOWN") && !k.policy.appeal) continue;
      out.push({ key: `kw:${k.id}`, entity: "keyword", id: k.id, label: k.target.text, where: `${g.campaigns[k.campaignId]?.name ?? ""} > ${g.adGroups[k.adGroupId]?.name ?? ""}`, policy: k.policy, editHref: href("/google/aw/keywords", { adGroupId: k.adGroupId }) });
    }
    return out;
  }, [ctx.g, ctx.accountId, href]);
  const fromEngine = safeQuery<{ issues?: unknown[] }>(ctx.state, "google.policy.issues", { customerId: ctx.accountId });
  const account = safeQuery<{ status?: string; strikes?: number; reason?: string | null; holdUntil?: string | null; canRequestReview?: boolean; strikeAcknowledged?: unknown }>(ctx.state, "policy.account", { accountId: ctx.accountId });
  const appeals = rows.filter((r) => r.policy.appeal);
  // Coaching mode: say when a decision was a reviewer mistake (the real product never tells you; an appeal fixes it).
  const coaching = !!ctx.state?.settings.coaching;
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const disapproved = rows.filter((r) => r.policy.approvalStatus === "DISAPPROVED");
  const submit = async () => {
    const chosen = rows.filter((r) => sel.has(r.key));
    const byEntity = new Map<string, string[]>();
    for (const r of chosen) byEntity.set(r.entity, [...(byEntity.get(r.entity) ?? []), r.id]);
    for (const [entity, ids] of byEntity) await run("google.policy.appeal", { entity, ids, reason }, { success: "Appeal submitted", successDescription: "Most appeals are reviewed within 1–2 business days.", surface: "action" });
    setAppealOpen(false);
    setSel(new Set());
    setConfirmed(false);
  };
  return (
    <GPage title="Policy manager" subtitle="Find and fix policy issues, submit appeals and manage certifications">
      {account?.status && account.status !== "good_standing" && (
        <div className="mb-4">
          <GBanner tone={/suspend/i.test(account.status) ? "error" : "warning"} title={`Account status: ${account.status.replace(/_/g, " ").toLowerCase()}`} action={account.canRequestReview ? <GButton size="sm" variant="outline" onClick={() => void run("policy.account.requestReview", { accountId: ctx.accountId }, { success: "Account review requested", surface: "action" })}>Request review</GButton> : account.strikes ? <GButton size="sm" variant="outline" onClick={() => void run("policy.account.acknowledgeStrike", { accountId: ctx.accountId }, { success: "Strike acknowledged" })}>Acknowledge strike</GButton> : undefined}>
            {account.reason ?? `Strikes: ${account.strikes ?? 0}`}
            {account.holdUntil && ` · Hold until ${gDate(account.holdUntil)}`}
          </GBanner>
        </div>
      )}
      <GTabs<typeof tab> tabs={POLICY_MANAGER.tabs.map((t) => ({ id: t.id as typeof tab, label: t.label, count: t.id === "issues" ? rows.length : t.id === "appeal-history" ? appeals.length : undefined }))} value={tab} onChange={setTab} />
      {tab === "issues" && (
        <GCard padded={false}>
          {sel.size > 0 && (
            <div className="flex items-center gap-2 bg-(--g-primary-soft) px-4 py-2 text-sm">
              <span>{sel.size} selected</span>
              <GButton size="sm" variant="primary" onClick={() => setAppealOpen(true)}>
                Appeal
              </GButton>
            </div>
          )}
          <GTable
            rows={rows}
            rowKey={(r) => r.key}
            selectable
            selected={sel}
            onSelect={setSel}
            empty={<GEmpty title="No policy issues">All your ads, assets and keywords comply with Google Ads policies.</GEmpty>}
            columns={[
              { id: "i", header: "Item", cell: (r) => <span className="line-clamp-2 text-(--g-text)">{r.label}</span> },
              { id: "t", header: "Type", cell: (r) => (r.entity === "ad" ? "Ad" : r.entity === "asset" ? "Asset" : r.entity === "keyword" ? "Keyword" : "Asset group") },
              { id: "w", header: "Campaign > Ad group", cell: (r) => <span className="text-xs text-(--g-text-2)">{r.where}</span> },
              { id: "s", header: "Status", cell: (r) => <StatusDot {...statusOf(r.policy)} /> },
              {
                id: "p",
                header: "Policy",
                cell: (r) => (
                  <div className="space-y-1">
                    {(r.policy.topics.length ? r.policy.topics : (r.policy.review?.findings ?? []).map((f) => ({ topic: f.topic, evidences: f.triggers.map((t) => t.excerpt ?? ""), type: "PROHIBITED" as const, constraints: [] }))).map((t) => {
                      const spec = POLICY_TOPICS[t.topic];
                      const finding = r.policy.review?.findings.find((f) => f.topic === t.topic);
                      return (
                        <div key={t.topic} className="text-xs">
                          <a href={spec?.helpUrl ?? finding?.helpUrl ?? "https://support.google.com/adspolicy/answer/6008942"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-(--g-primary) hover:underline">
                            {spec?.label ?? finding?.policyName ?? t.topic} <ExternalLink className="size-3" />
                          </a>
                          {t.evidences.filter(Boolean).length > 0 && <p className="text-(--g-text-2)">Evidence: {t.evidences.filter(Boolean).join(", ")}</p>}
                          {finding?.fix && <p className="text-(--g-text-2)">Fix: {finding.fix}</p>}
                          {coaching && finding?.falsePositive && <p className="mt-1 rounded bg-(--g-primary-soft) px-2 py-1 text-(--g-text)">Coaching: {finding.coachingHint ?? REVIEW_MISTAKE_HINT.google}</p>}
                        </div>
                      );
                    })}
                  </div>
                ),
              },
              { id: "a", header: "", cell: (r) => <Link className="text-sm font-medium text-(--g-primary)" href={r.editHref}>Edit</Link> },
            ]}
          />
          {fromEngine?.issues && fromEngine.issues.length > rows.length && <p className="px-4 py-2 text-xs text-(--g-text-2)">{fromEngine.issues.length - rows.length} more issues on other entities.</p>}
        </GCard>
      )}
      {tab === "appeal-history" && (
        <GCard padded={false}>
          <GTable
            rows={appeals}
            rowKey={(r) => r.key}
            empty={<GEmpty title="No appeals yet" />}
            columns={[
              { id: "i", header: "Item", cell: (r) => r.label },
              { id: "r", header: "Reason", cell: (r) => APPEAL_OPTIONS.find((o) => o.id === r.policy.appeal!.reason)?.label },
              { id: "s", header: "Submitted", cell: (r) => gDateTime(r.policy.appeal!.submittedAt) },
              { id: "o", header: "Status", cell: (r) => <StatusDot tone={r.policy.appeal!.status === "OVERTURNED" ? "green" : r.policy.appeal!.status === "UPHELD" ? "red" : "grey"} label={r.policy.appeal!.status === "IN_PROGRESS" ? "In progress" : r.policy.appeal!.status === "OVERTURNED" ? "Approved: decision overturned" : "Denied: decision upheld"} /> },
            ]}
          />
        </GCard>
      )}
      {tab === "advertiser-verification" && (
        <GCard title="Advertiser verification">
          <KeyValue items={[["Status", ctx.customer.advertiserVerification.status.replace(/_/g, " ").toLowerCase()], ["Due", ctx.customer.advertiserVerification.dueAt ? gDate(ctx.customer.advertiserVerification.dueAt) : "—"]]} />
          <Link className="mt-3 inline-block text-sm font-medium text-(--g-primary)" href={href("/google/aw/billing/verification")}>
            Go to advertiser verification
          </Link>
        </GCard>
      )}
      {tab === "certifications" && (
        <GCard title="Certifications" description="Some restricted categories (healthcare, financial services, gambling, political) need certification to run in certain countries">
          <ul className="space-y-2 text-sm">
            {["HEALTHCARE_AND_MEDICINES", "FINANCIAL_SERVICES", "GAMBLING_AND_GAMES", "POLITICAL_CONTENT"].map((t) => (
              <li key={t} className="flex items-center justify-between">
                <span>{POLICY_TOPICS[t]?.label}</span>
                <a className="text-(--g-primary)" href={POLICY_TOPICS[t]?.helpUrl} target="_blank" rel="noreferrer">
                  Learn about certification
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-(--g-text-2)">Simulator: certifications aren&apos;t granted in the sim; ads in these categories stay limited.</p>
        </GCard>
      )}
      {disapproved.length > 0 && tab === "issues" && <p className="mt-3 text-xs text-(--g-text-2)">Editorial issues (capitalization, punctuation, spacing) can&apos;t be appealed. Edit the ad to fix them; edits are reviewed again.</p>}
      <GDialog
        open={appealOpen}
        onClose={() => setAppealOpen(false)}
        title="Appeal policy decisions"
        footer={
          <>
            <GButton variant="text" onClick={() => setAppealOpen(false)}>
              Cancel
            </GButton>
            <GButton variant="primary" disabled={reason === "MADE_CHANGES" && !confirmed} onClick={() => void submit()}>
              Submit
            </GButton>
          </>
        }
      >
        <p className="mb-3 text-sm">Reason for appeal</p>
        {APPEAL_OPTIONS.map((o) => (
          <GRadio key={o.id} name="reason" value={o.id} checked={reason === o.id} onChange={() => setReason(o.id)} label={o.label} description={o.description} />
        ))}
        {reason === "MADE_CHANGES" && <GCheckbox className="mt-3" checked={confirmed} onChange={setConfirmed} label="I confirm I've made changes to comply with policy" />}
      </GDialog>
    </GPage>
  );
}
