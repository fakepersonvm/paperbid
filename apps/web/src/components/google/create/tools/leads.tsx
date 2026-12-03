"use client";
// Local Services Leads inbox: phone calls, messages and bookings from Local Services campaigns, newest first, with the
// charge for each lead (leads Google identifies as invalid are shown but never charged) and the advertiser's status.
// "Dispute lead" calls google.localServices.lead.dispute, which always fails since 2026 (manual disputes were removed);
// the page shows that error as Google does. Source: SOURCES.lsaToPmax, verified 2026-11-30. OWNER: google ui-create.

import { useMemo, useState } from "react";
import Link from "next/link";
import { GBanner, GButton, GCard, GDialog, GEmpty, GPage, GSelect, GSpinner, GTable, StatusDot } from "../ui";
import { safeQuery, useGHref, useGRun, useGoogle, useParam } from "../hooks";
import { LEAD_STATUS_LABEL, LEAD_TYPE_LABEL, SETTABLE_LEAD_STATUSES, leadSummary, type LeadRow } from "../lib/leads";
import { gDateTime, money } from "../lib/format";
import { NoAccount } from "../wizard/campaign-wizard";

export function LeadsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const href = useGHref();
  const campaignParam = useParam("campaignId");
  const [status, setStatus] = useState<string>("");
  const [campaignId, setCampaignId] = useState<string>(campaignParam ?? "");
  const [dispute, setDispute] = useState<{ lead: LeadRow; error: string | null } | null>(null);
  const lsaCampaigns = useMemo(() => Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.type === "LOCAL_SERVICES" && c.status !== "REMOVED"), [ctx.g, ctx.accountId]);
  const rows = useMemo(
    () => (ctx.accountId ? (safeQuery<LeadRow[]>(ctx.state, "google.localServices.leads", { customerId: ctx.accountId, ...(campaignId ? { campaignId } : {}), ...(status ? { status } : {}), limit: 300 }) ?? []) : []),
    [ctx.state, ctx.accountId, campaignId, status],
  );
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const sum = leadSummary(rows);
  const tryDispute = async (lead: LeadRow) => {
    const r = await run("google.localServices.lead.dispute", { leadId: lead.id }, { quietErrors: true });
    setDispute({ lead, error: r.ok ? null : (r.error?.message ?? "This lead can't be disputed.") });
  };
  return (
    <GPage title="Leads" subtitle="Calls, messages and bookings from your Local Services campaigns">
      {lsaCampaigns.length === 0 ? (
        <GEmpty
          title="No Local Services campaigns"
          action={
            <Link className="text-sm font-medium text-(--g-primary)" href={href("/google/aw/campaigns/new")}>
              Create a campaign
            </Link>
          }
        >
          Leads appear here once a Local Services campaign is running. Local Services campaigns are available to local service businesses such as plumbers and cleaners.
        </GEmpty>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ["Leads", String(sum.leads)],
              ["Charged leads", String(sum.charged)],
              ["Cost", money(sum.cost)],
              ["Avg. cost per lead", sum.costPerLead === null ? "—" : money(sum.costPerLead)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-(--g-border) bg-(--g-surface) px-4 py-3">
                <p className="text-xs text-(--g-text-2)">{k}</p>
                <p className="text-2xl">{v}</p>
              </div>
            ))}
          </div>
          {sum.notCharged > 0 && <p className="text-sm text-(--g-text-2)">{sum.notCharged} lead{sum.notCharged === 1 ? " was" : "s were"} identified as invalid (spam, out of area or repeat callers) and not charged.</p>}
          <GCard
            padded={false}
            title="Leads inbox"
            actions={
              <div className="flex flex-wrap gap-2">
                <GSelect aria-label="Campaign" className="w-56" value={campaignId} onChange={(e) => setCampaignId(e.target.value)} options={[{ value: "", label: "All campaigns" }, ...lsaCampaigns.map((c) => ({ value: c.id, label: c.name }))]} />
                <GSelect aria-label="Status" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "All statuses" }, ...Object.entries(LEAD_STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
              </div>
            }
          >
            <GTable
              rows={rows}
              rowKey={(r) => r.id}
              empty={<GEmpty title="No leads yet">New leads show up here as people call, message or book you. Fast-forward the sim to see them arrive.</GEmpty>}
              columns={[
                { id: "at", header: "Received", cell: (r) => gDateTime(r.at) },
                { id: "type", header: "Lead type", cell: (r) => LEAD_TYPE_LABEL[r.type] },
                { id: "job", header: "Job type", cell: (r) => r.jobType },
                { id: "campaign", header: "Campaign", cell: (r) => <span className="text-xs text-(--g-text-2)">{r.campaignName}</span> },
                { id: "charge", header: "Charge", align: "right", cell: (r) => (r.charged ? money(r.cost) : <span className="text-(--g-text-2)">Not charged</span>) },
                {
                  id: "status",
                  header: "Status",
                  cell: (r) => (
                    <div className="flex items-center gap-2">
                      {r.status === "NEW" && <StatusDot tone="yellow" label="New" />}
                      <GSelect
                        aria-label="Lead status"
                        className="w-32"
                        value={r.status === "NEW" ? "" : r.status}
                        onChange={(e) => e.target.value && void run("google.localServices.lead.update", { leadId: r.id, status: e.target.value }, { success: "Lead updated" })}
                        options={[...(r.status === "NEW" ? [{ value: "", label: "Set status" }] : []), ...SETTABLE_LEAD_STATUSES.map((s) => ({ value: s, label: LEAD_STATUS_LABEL[s] }))]}
                      />
                    </div>
                  ),
                },
                {
                  id: "dispute",
                  header: "",
                  cell: (r) =>
                    r.charged ? (
                      <GButton size="sm" variant="text" onClick={() => void tryDispute(r)}>
                        Dispute lead
                      </GButton>
                    ) : null,
                },
              ]}
            />
          </GCard>
        </div>
      )}
      <GDialog open={!!dispute} onClose={() => setDispute(null)} title="Dispute lead" footer={<GButton variant="primary" onClick={() => setDispute(null)}>OK</GButton>}>
        {dispute?.error ? <GBanner tone="warning">{dispute.error}</GBanner> : <p className="text-sm">Your dispute was submitted.</p>}
      </GDialog>
    </GPage>
  );
}
