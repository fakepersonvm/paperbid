"use client";
// /google/aw/settings?campaignId= — Campaign settings editor (and the edit panel for campaigns). Reuses the
// creation steps (bidding, campaign settings, AI Max, budget) on a draft rebuilt from the stored campaign and
// saves only what changed (google.campaign.update / setTargeting / setBidding / budget.update / setSharedSets).
// Campaign type can't change after creation (CAMPAIGN_TYPE_IMMUTABLE). OWNER: google ui-create.

import { useMemo, useState } from "react";
import { toast } from "@/components/ui/toast";
import { GBanner, GButton, GCard, GCheckbox, GEmpty, GField, GLinkButton, GPage, GSelect, GSpinner, GTextField, StatusDot } from "../ui";
import { useGHref, useGRun, useGoogle, useParam, type GoogleContext } from "../hooks";
import { CAMPAIGN_TYPES, LOCAL_SERVICES, campaignPrimaryStatus } from "../lib/engine";
import { campaignSettingsCommands, campaignToDraft } from "../lib/convert";
import { validateDraft, type WizardDraft } from "../lib/wizard";
import { BiddingStep, BudgetStep } from "../wizard/step-setup";
import { AiMaxStep, SettingsStep } from "../wizard/steps";
import { NoAccount } from "../wizard/campaign-wizard";


export function CampaignSettingsPage() {
  const ctx = useGoogle();
  const href = useGHref();
  const campaignId = useParam("campaignId");
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const campaigns = Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED");
  const c = campaignId ? ctx.g.campaigns[campaignId] : undefined;
  if (!c)
    return (
      <GPage title="Campaign settings" subtitle="Select a campaign to see and edit its settings">
        <GCard>
          {campaigns.length === 0 ? (
            <GEmpty title="No campaigns yet" action={<a className="text-sm font-medium text-(--g-primary)" href={href("/google/aw/campaigns/new")}>Create a campaign</a>} />
          ) : (
            <ul className="divide-y divide-(--g-surface-3)">
              {campaigns.map((x) => (
                <li key={x.id}>
                  <a className="flex items-center justify-between px-2 py-3 text-sm hover:bg-(--g-hover)" href={href("/google/aw/settings", { campaignId: x.id })}>
                    <span className="text-(--g-primary)">{x.name}</span>
                    <span className="text-(--g-text-2)">{CAMPAIGN_TYPES[x.type].label}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </GCard>
      </GPage>
    );
  return (
    <GPage title="Campaign settings" subtitle={c.name}>
      <CampaignSettingsForm key={c.id + c.updatedAt} ctx={ctx} campaignId={c.id} />
    </GPage>
  );
}

export function CampaignSettingsForm({ ctx, campaignId, onDone, compact }: { ctx: GoogleContext; campaignId: string; onDone?: () => void; compact?: boolean }) {
  const run = useGRun();
  const c = ctx.g.campaigns[campaignId]!;
  const initial = useMemo(() => campaignToDraft(c, ctx.g, ctx.today, ctx.brand), [c, ctx.g, ctx.today, ctx.brand]);
  const [d, setD] = useState<WizardDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<WizardDraft>) => setD((x) => ({ ...x, ...p }));
  const status = ctx.state ? campaignPrimaryStatus(ctx.state, c.id) : null;
  const started = c.startDate <= ctx.today;
  const keepSteps = new Set(["bidding", "settings", "aiMax", "budget", "budgetAndDates", "budgetAndBidding", "name"]);
  const issues = validateDraft(d, {
    today: started ? c.startDate : ctx.today,
    existingCampaignNames: Object.values(ctx.g.campaigns).filter((x) => x.customerId === c.customerId && x.id !== c.id && x.status !== "REMOVED").map((x) => x.name),
    pmaxCount: 0,
    primaryConversionActions: Object.values(ctx.g.conversionActions).filter((a) => a.customerId === c.customerId && a.status === "ENABLED" && a.primaryForGoal).length,
    merchantLinked: true,
    hasPaymentMethod: true,
    accountBalance: ctx.account?.balance ?? 0,
  }).filter((i) => keepSteps.has(i.step) && !i.field.startsWith("adGroups") && !i.field.startsWith("assetGroups"));
  const cmds = campaignSettingsCommands(c, initial, d, ctx.g);
  const save = async () => {
    setErr(null);
    if (issues.some((i) => i.severity === "error")) return setErr(issues.find((i) => i.severity === "error")!.message);
    setSaving(true);
    for (const cmd of cmds) {
      const r = await run(cmd.type, cmd.payload, { quietErrors: true });
      if (!r.ok) {
        setSaving(false);
        setErr(`${r.error?.message ?? "Couldn't save"}${r.error?.platformCode ? ` (${r.error.platformCode})` : ""}`);
        return;
      }
    }
    setSaving(false);
    toast({ title: "Changes saved", description: "Your campaign settings were updated.", variant: "success" });
    onDone?.();
  };
  const setStatus = async (s: string) => {
    if (s === "REMOVED") {
      if (!window.confirm("Remove this campaign? Removed campaigns can't be enabled again.")) return;
      await run("google.campaign.remove", { ids: [c.id] }, { success: "Campaign removed", surface: "action" });
    } else await run("google.campaign.setStatus", { ids: [c.id], status: s }, { success: s === "PAUSED" ? "Campaign paused" : "Campaign enabled", surface: "action" });
  };
  const disabled = c.status === "REMOVED";
  return (
    <div className="space-y-5">
      {c.experiment?.role === "TRIAL" && <GBanner tone="info">This is an experiment trial campaign. Edit it from Experiments.</GBanner>}
      {disabled && <GBanner tone="warning">Removed campaigns can&apos;t be edited.</GBanner>}
      <GCard title="Campaign" padded>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
          <GTextField label="Campaign name" value={d.name} onChange={(v) => set({ name: v })} max={256} double={false} error={issues.find((i) => i.field === "name")?.message} disabled={disabled} />
          <GField label="Status">
            <GSelect value={c.status} disabled={disabled} onChange={(e) => void setStatus(e.target.value)} options={[{ value: "ENABLED", label: "Enabled" }, { value: "PAUSED", label: "Paused" }, { value: "REMOVED", label: "Removed" }]} />
          </GField>
        </div>
        <div className="mt-3 flex flex-wrap gap-6 text-sm text-(--g-text-2)">
          <span>Type: {CAMPAIGN_TYPES[c.type].label}{c.subtype !== "STANDARD" ? ` (${CAMPAIGN_TYPES[c.type].subtypes.find((s) => s.id === c.subtype)?.label})` : ""}</span>
          {status && <StatusDot tone={status.tone} label={status.label} />}
          <span>ID: {c.id}</span>
        </div>
      </GCard>
      <fieldset disabled={disabled} className="space-y-5">
        {c.type === "LOCAL_SERVICES" && <LocalServicesSettings ctx={ctx} campaignId={c.id} />}
        <BiddingStep d={d} set={set} ctx={ctx} issues={issues} />
        {c.type === "SEARCH" && !compact && <AiMaxStep d={d} set={set} ctx={ctx} issues={issues} />}
        {/* Daily <-> shared budget switches are allowed; a campaign total budget can't change type after creation. */}
        <BudgetStep d={d} set={(p) => set(p.budgetMode && p.budgetMode !== initial.budgetMode && (p.budgetMode === "TOTAL" || initial.budgetMode === "TOTAL") ? { ...p, budgetMode: initial.budgetMode } : p)} ctx={ctx} issues={issues} />
        {initial.budgetMode === "SHARED" && d.budgetMode === "DAILY" && <GBanner tone="info">This campaign will get its own average daily budget and stop sharing &quot;{ctx.g.budgets[initial.sharedBudgetId ?? ""]?.name ?? "the shared budget"}&quot;.</GBanner>}
        {initial.budgetMode === "TOTAL" && <p className="text-xs text-(--g-text-2)">You can&apos;t switch between a daily budget and a campaign total budget after the campaign is created.</p>}
        <SettingsStep d={d} set={set} ctx={ctx} issues={issues} />
      </fieldset>
      {err && <GBanner tone="error" title="Your changes weren't saved">{err}</GBanner>}
      <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-(--g-border) bg-(--g-bg) py-3">
        <span className="mr-auto text-xs text-(--g-text-2)">{cmds.length ? `${cmds.length} change group(s) to save` : "No changes"}</span>
        {onDone && (
          <GButton variant="text" onClick={onDone}>
            Cancel
          </GButton>
        )}
        <GButton variant="primary" loading={saving} disabled={!cmds.length || disabled} onClick={() => void save()}>
          Save
        </GButton>
      </div>
    </div>
  );
}

/** Local Services: job types and lead types (google.localServices.update) and a link to the Leads inbox. */
function LocalServicesSettings({ ctx, campaignId }: { ctx: GoogleContext; campaignId: string }) {
  const run = useGRun();
  const href = useGHref();
  const c = ctx.g.campaigns[campaignId]!;
  const ls = c.localServices;
  const [jobTypes, setJobTypes] = useState<string[]>(ls?.jobTypes ?? []);
  const [messageLeads, setMessageLeads] = useState(ls?.messageLeads ?? true);
  const [bookingLeads, setBookingLeads] = useState(ls?.bookingLeads ?? false);
  if (!ls) return null;
  const all = LOCAL_SERVICES.jobTypes[ls.category] ?? [];
  const changed = JSON.stringify([...jobTypes].sort()) !== JSON.stringify([...ls.jobTypes].sort()) || messageLeads !== ls.messageLeads || bookingLeads !== ls.bookingLeads;
  return (
    <GCard
      title="Local Services"
      description={`${ls.category} · Business Profile ${ls.businessProfileId ?? "not linked"}. Your ad uses the name, address, hours and reviews from your Business Profile.`}
      actions={
        <GLinkButton size="sm" variant="text" href={href("/google/aw/leads", { campaignId })}>
          View leads
        </GLinkButton>
      }
    >
      <p className="mb-1 text-sm font-medium">Job types</p>
      <div className="grid gap-1 sm:grid-cols-2">
        {all.map((j) => (
          <GCheckbox key={j} checked={jobTypes.includes(j)} onChange={(on) => setJobTypes(on ? [...jobTypes, j] : jobTypes.filter((x) => x !== j))} label={j} />
        ))}
      </div>
      {!jobTypes.length && <p className="mt-1 text-xs text-(--g-text-2)">All job types</p>}
      <p className="mb-1 mt-4 text-sm font-medium">Lead types</p>
      <GCheckbox checked onChange={() => {}} disabled label="Phone calls" description="Always on" />
      <GCheckbox checked={messageLeads} onChange={setMessageLeads} label="Messages" />
      <GCheckbox checked={bookingLeads} onChange={setBookingLeads} label="Bookings" />
      <div className="mt-3">
        <GButton size="sm" variant="primary" disabled={!changed} onClick={() => void run("google.localServices.update", { campaignId, jobTypes, messageLeads, bookingLeads }, { success: "Local Services settings saved", surface: "save" })}>
          Save Local Services settings
        </GButton>
      </div>
    </GCard>
  );
}
