"use client";
// Admin: Account settings, Access and security, Linked accounts, and the new-account onboarding flow.
// Time zone and currency can't be changed after the account is created (real rule). Sources:
// https://support.google.com/google-ads/answer/9978556 (account settings), /6372672 (access levels),
// /7516587 (account setup), /6220081 (Merchant Center linking). Verified 2026-11. OWNER: google ui-create.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, ShoppingBag, UserPlus } from "lucide-react";
import type { Brand } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { accountZoneLabel } from "@/lib/sim/display-zone.ts";
import { fictionalBrands } from "@/components/shell/engine-compat";
import { GBanner, GButton, GCard, GChoiceCard, GDialog, GEmpty, GField, GInput, GPage, GPanel, GSelect, GSpinner, GTable, GTextField, GToggle, KeyValue, StatusDot } from "../ui";
import { useGHref, useGRun, useGoogle } from "../hooks";
import { ACCESS_LEVELS, SIM_USER } from "../lib/engine";
import { gDate, money } from "../lib/format";
import { NoAccount } from "../wizard/campaign-wizard";

export function AccountSettingsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const [name, setName] = useState<string | null>(null);
  const [tt, setTt] = useState<string | null>(null);
  const [suffix, setSuffix] = useState<string | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const c = ctx.customer;
  const aa = c.settings.automatedAssets;
  const upd = (p: Record<string, unknown>, msg = "Setting saved") => run("google.customer.update", { customerId: ctx.accountId, ...p }, { success: msg, surface: "save" });
  return (
    <GPage title="Account settings" width="narrow">
      <GCard padded={false}>
        <GPanel title="Account name" summary={c.descriptiveName}>
          <div className="flex gap-2">
            <GInput value={name ?? c.descriptiveName} onChange={(e) => setName(e.target.value)} maxLength={255} aria-label="Account name" />
            <GButton
              variant="primary"
              disabled={!name || name === c.descriptiveName}
              onClick={async () => {
                const r = await upd({ descriptiveName: name!.trim() }, "Account name saved");
                if (r.ok) await run("account.update", { accountId: ctx.accountId, name: name!.trim() }, { quietErrors: true });
                setName(null);
              }}
            >
              Save
            </GButton>
          </div>
        </GPanel>
        <GPanel title="Time zone" summary={`${accountZoneLabel(c.timeZone, ctx.now)} (can't be changed)`}>
          <p className="text-sm text-(--g-text-2)">You can&apos;t change the time zone after the account is created. Reports and ad schedules use this time zone.</p>
        </GPanel>
        <GPanel title="Currency" summary="US Dollar (USD)">
          <p className="text-sm text-(--g-text-2)">The currency can&apos;t be changed after the account is created.</p>
        </GPanel>
        <GPanel title="Customer ID" summary={c.id}>
          <KeyValue items={[["Customer ID", c.id], ["Created", gDate(c.createdAt)], ["Mode", "Expert mode"]]} />
        </GPanel>
        <GPanel title="Auto-tagging" summary={c.autoTaggingEnabled ? "Yes" : "No"}>
          <GToggle checked={c.autoTaggingEnabled} onChange={(v) => void upd({ autoTaggingEnabled: v })} label="Tag the URL that people click through from my ad" description="Adds the Google Click Identifier (GCLID) so conversions and Google Analytics data can be attributed" />
        </GPanel>
        <GPanel title="Tracking" summary={c.trackingTemplate || c.finalUrlSuffix ? "Custom" : "None"}>
          <div className="space-y-3">
            <GTextField label="Tracking template" value={tt ?? c.trackingTemplate ?? ""} onChange={setTt} placeholder="{lpurl}?source=google" double={false} error={tt && !tt.includes("{lpurl}") ? "Tracking template must include {lpurl}" : null} />
            <GTextField label="Final URL suffix" value={suffix ?? c.finalUrlSuffix ?? ""} onChange={setSuffix} placeholder="utm_source=google&utm_medium=cpc" double={false} />
            <GButton variant="primary" disabled={tt === null && suffix === null} onClick={async () => { const r = await upd({ trackingTemplate: (tt ?? c.trackingTemplate) || null, finalUrlSuffix: (suffix ?? c.finalUrlSuffix) || null }, "Tracking saved"); if (r.ok) { setTt(null); setSuffix(null); } }}>
              Save
            </GButton>
          </div>
        </GPanel>
        <GPanel title="Call reporting" summary={c.settings.callReportingEnabled ? "On" : "Off"}>
          <GToggle checked={c.settings.callReportingEnabled} onChange={(v) => void upd({ callReportingEnabled: v })} label="Turn on call reporting" description="Uses Google forwarding numbers to report calls from your call assets" />
        </GPanel>
        <GPanel title="Automatically created assets" summary={Object.values(aa).every(Boolean) ? "All on" : "Custom"}>
          {(
            [
              ["dynamicSitelinks", "Dynamic sitelinks"],
              ["dynamicCallouts", "Dynamic callouts"],
              ["dynamicStructuredSnippets", "Dynamic structured snippets"],
              ["dynamicImages", "Dynamic image assets"],
              ["businessLogoAndName", "Business logo and name"],
            ] as const
          ).map(([k, l]) => (
            <GToggle key={k} checked={aa[k]} onChange={(v) => void upd({ automatedAssets: { ...aa, [k]: v } })} label={l} />
          ))}
        </GPanel>
        <GPanel title="Content suitability" summary={c.contentSuitability.inventoryType === "STANDARD" ? "Standard inventory" : c.contentSuitability.inventoryType === "EXPANDED" ? "Expanded inventory" : "Limited inventory"}>
          <p className="text-sm text-(--g-text-2)">Manage inventory types and excluded content in Tools &gt; Content suitability.</p>
        </GPanel>
      </GCard>
    </GPage>
  );
}

export function AccessPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [level, setLevel] = useState("STANDARD");
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const users = ctx.customer.access.users;
  return (
    <GPage title="Access and security" actions={<GButton variant="primary" onClick={() => setOpen(true)}><UserPlus className="size-4" /> Add users</GButton>}>
      <div className="space-y-5">
        <GCard title="Users" padded={false}>
          <GTable
            rows={users}
            rowKey={(u) => u.email}
            columns={[
              { id: "n", header: "Name", cell: (u) => `${u.name}${u.isYou ? " (you)" : ""}` },
              { id: "e", header: "Email", cell: (u) => u.email },
              {
                id: "l",
                header: "Access level",
                cell: (u) => (
                  <GSelect className="w-40" value={u.accessLevel} disabled={u.isYou} onChange={(e) => void run("google.access.update", { customerId: ctx.accountId, email: u.email, accessLevel: e.target.value }, { success: "Access updated", surface: "save" })} options={ACCESS_LEVELS.map((a) => ({ value: a.id, label: a.label }))} aria-label="Access level" />
                ),
              },
              { id: "s", header: "Status", cell: (u) => <StatusDot tone={u.status === "ACTIVE" ? "green" : "yellow"} label={u.status === "ACTIVE" ? "Active" : "Invitation sent"} /> },
              { id: "x", header: "", cell: (u) => <GButton size="sm" variant="text" onClick={() => void run("google.access.remove", { customerId: ctx.accountId, email: u.email, accessLevel: u.accessLevel }, { success: "Access removed", surface: "save" })}>Remove</GButton> },
            ]}
          />
        </GCard>
        <GCard title="Access levels">
          <KeyValue items={ACCESS_LEVELS.map((a) => [a.label, a.description] as [string, string])} />
        </GCard>
        <GCard title="Managers">
          {ctx.customer.access.managers.length ? (
            <ul className="text-sm">
              {ctx.customer.access.managers.map((m) => (
                <li key={m.customerId}>
                  {m.name} ({m.customerId}) · {m.status.toLowerCase()}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-(--g-text-2)">No manager accounts are linked to this account.</p>
          )}
        </GCard>
        <GCard title="Security">
          <GToggle checked={ctx.customer.access.require2sv} onChange={() => {}} disabled label="Require 2-Step Verification for all users" description="Simulator: you are the only real user, so this can't be enforced here." />
        </GCard>
      </div>
      <GDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Invite others to access this account"
        footer={
          <>
            <GButton variant="text" onClick={() => setOpen(false)}>
              Cancel
            </GButton>
            <GButton
              variant="primary"
              disabled={!/^\S+@\S+\.\S+$/.test(email)}
              onClick={async () => {
                const r = await run("google.access.invite", { customerId: ctx.accountId, email: email.trim(), accessLevel: level }, { success: "Invitation sent", successDescription: "Simulated invitations are accepted automatically after a while.", surface: "save" });
                if (r.ok) {
                  setOpen(false);
                  setEmail("");
                }
              }}
            >
              Send invitation
            </GButton>
          </>
        }
      >
        <div className="space-y-3">
          <GTextField label="Email" value={email} onChange={setEmail} placeholder="teammate@example.com" double={false} />
          <GField label="Access level">
            <GSelect value={level} onChange={(e) => setLevel(e.target.value)} options={ACCESS_LEVELS.map((a) => ({ value: a.id, label: `${a.label}: ${a.description}` }))} />
          </GField>
        </div>
      </GDialog>
    </GPage>
  );
}

export function LinkedAccountsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const href = useGHref();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const merchants = Object.values(ctx.g.merchant.accounts);
  const pending = merchants.filter((m) => m.pendingLinkCustomerIds.includes(ctx.accountId!));
  const linked = merchants.filter((m) => ctx.customer!.links.merchantCenterIds.includes(m.id) || m.linkedCustomerIds.includes(ctx.accountId!));
  return (
    <GPage title="Linked accounts" subtitle="Link Google products to share data and use features like Shopping campaigns">
      <div className="space-y-5">
        <GCard title={<span className="flex items-center gap-2"><ShoppingBag className="size-5 text-(--g-primary)" /> Merchant Center</span>} description="Use product data in Shopping, Performance Max and Demand Gen campaigns">
          {pending.map((m) => (
            <div key={m.id} className="mb-3 flex items-center justify-between rounded-lg border border-(--g-yellow-soft) bg-(--g-yellow-soft) px-3 py-2 text-sm">
              <span>
                Link request from <strong>{m.name}</strong> ({m.id})
              </span>
              <span className="flex gap-2">
                <GButton size="sm" variant="primary" onClick={() => void run("google.merchant.link.accept", { customerId: ctx.accountId, merchantId: m.id }, { success: "Merchant Center account linked", surface: "action" })}>
                  Approve
                </GButton>
                <GButton size="sm" variant="text" onClick={() => void run("google.merchant.link.remove", { customerId: ctx.accountId, merchantId: m.id }, { success: "Request rejected" })}>
                  Reject
                </GButton>
              </span>
            </div>
          ))}
          {linked.length ? (
            <ul className="divide-y divide-(--g-surface-3)">
              {linked.map((m) => (
                <li key={m.id} className="flex items-center justify-between py-2 text-sm">
                  <StatusDot tone="green" label={`${m.name} (${m.id})`} />
                  <GButton size="sm" variant="text" onClick={() => void run("google.merchant.link.remove", { customerId: ctx.accountId, merchantId: m.id }, { success: "Link removed" })}>
                    Unlink
                  </GButton>
                </li>
              ))}
            </ul>
          ) : (
            pending.length === 0 && (
              <p className="text-sm text-(--g-text-2)">
                No linked accounts. Send a link request from{" "}
                <a className="text-(--g-primary)" href={href("/google/merchant/settings/apps-services")}>
                  Merchant Center (simulated) &gt; Settings &gt; Apps and services
                </a>
                .
              </p>
            )
          )}
        </GCard>
        {(
          [
            ["GA4", "Google Analytics (GA4)", "Import GA4 conversions and audiences", ctx.customer.links.ga4PropertyIds, "Property ID", "properties/4" + ctx.customer.id.replace(/-/g, "").slice(-8)],
            ["YOUTUBE", "YouTube", "Use your channel's videos and build YouTube user segments", ctx.customer.links.youtubeChannelIds, "Channel ID", "UC" + ctx.customer.id.replace(/-/g, "") + "simchan"],
            ["APP", "Apps (Firebase, Google Play)", "Track app conversions", ctx.customer.links.appIds, "App ID", "com." + (ctx.brand?.id ?? "example").replace(/[^a-z0-9]/gi, "") + ".app"],
            ["BUSINESS_PROFILE", "Business Profile", "Show location assets and get store visits", ctx.customer.links.businessProfileId ? [ctx.customer.links.businessProfileId] : [], "Location group", "locations/" + ctx.customer.id.replace(/-/g, "").slice(-6)],
          ] as const
        ).map(([kind, t, d, ids, idLabel, suggested]) => (
          <GCard key={kind} title={<span className="flex items-center gap-2"><Link2 className="size-5 text-(--g-text-2)" /> {t}</span>} description={d}>
            {ids.length ? (
              <ul className="divide-y divide-(--g-surface-3)">
                {ids.map((id) => (
                  <li key={id} className="flex items-center justify-between py-2 text-sm">
                    <StatusDot tone="green" label={`Linked: ${id}`} />
                    <GButton size="sm" variant="text" onClick={() => void run("google.linkedAccount.unlink", { customerId: ctx.accountId, kind, id }, { success: `${t} unlinked` })}>
                      Unlink
                    </GButton>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-(--g-text-2)">Not linked. Simulated {idLabel.toLowerCase()}: {suggested}</p>
                <GButton size="sm" variant="outline" onClick={() => void run("google.linkedAccount.link", { customerId: ctx.accountId, kind, id: suggested }, { success: `${t} linked`, surface: "action" })}>
                  Link
                </GButton>
              </div>
            )}
          </GCard>
        ))}
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Onboarding: create a Google Ads account
// ---------------------------------------------------------------------------------------------

const TIMEZONES = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Australia/Sydney"];

export function OnboardingPage() {
  const ctx = useGoogle();
  const { state } = useSim();
  const run = useGRun();
  const router = useRouter();
  const brands = state ? Object.values(state.brands) : [];
  const templates = fictionalBrands();
  const [brandId, setBrandId] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [tz, setTz] = useState("America/Chicago");
  const [funds, setFunds] = useState("10000");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ctx.ready) return <GSpinner />;
  const chosen: Brand | undefined = brandId ? state?.brands[brandId] : undefined;
  const create = async () => {
    setErr(null);
    setBusy(true);
    let bid = brandId;
    if (!bid && templateId) {
      const r = await run<{ id: string; brandId?: string }>("brand.addFictional", { templateId }, { quietErrors: true });
      if (!r.ok) {
        setBusy(false);
        return setErr(r.error?.message ?? "Couldn't add the business");
      }
      bid = r.data?.brandId ?? r.data?.id ?? (r.state.brands[templateId] ? templateId : null);
    }
    if (!bid) {
      setBusy(false);
      return setErr("Choose a business to advertise");
    }
    const brand = state?.brands[bid] ?? null;
    const acctName = name.trim() || `${brand?.name ?? templates.find((t) => t.id === templateId)?.name ?? "My business"}`;
    const r = await run<{ id: string }>("account.create", { platform: "google", name: acctName, brandId: bid, startingFunds: Number(funds) || 10000, timezone: tz }, { quietErrors: true });
    if (!r.ok || !r.data?.id) {
      setBusy(false);
      return setErr(r.error?.message ?? "Couldn't create the account");
    }
    const b = r.state.brands[bid];
    await run("google.customer.setup", { customerId: r.data.id, businessName: b?.identity?.businessName ?? b?.name, website: b?.website, skipGuidedFlow: true }, { quietErrors: true });
    setBusy(false);
    router.push(`/google/aw/campaigns/new?ocid=${r.data.id.replace(/-/g, "")}`);
  };
  return (
    <GPage title="Set up your Google Ads account" subtitle="Simulated account funded with paper money. No real ads run and no real money is spent." width="narrow">
      <div className="space-y-5">
        {ctx.googleAccounts.length > 0 && (
          <GBanner tone="info" title="You already have Google Ads accounts">
            {ctx.googleAccounts.map((a) => `${a.name} (${a.id})`).join(", ")}. You can create another one below.
          </GBanner>
        )}
        <GCard title="What business do you want to advertise?">
          {brands.length > 0 && (
            <>
              <p className="mb-2 text-sm text-(--g-text-2)">Your businesses</p>
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                {brands.map((b) => (
                  <GChoiceCard key={b.id} selected={brandId === b.id} onSelect={() => (setBrandId(b.id), setTemplateId(null))} title={b.name} description={`${b.vertical} · ${b.website}`} />
                ))}
              </div>
            </>
          )}
          {templates.length > 0 && (
            <>
              <p className="mb-2 text-sm text-(--g-text-2)">Or pick a practice business</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {templates
                  .filter((t) => !brands.some((b) => b.templateId === t.id))
                  .map((t) => (
                    <GChoiceCard key={t.id} selected={templateId === t.id} onSelect={() => (setTemplateId(t.id), setBrandId(null))} title={t.name} description={t.description} />
                  ))}
              </div>
            </>
          )}
          {brands.length === 0 && templates.length === 0 && <GEmpty title="No businesses available">Add a business from the Paperbid home page first.</GEmpty>}
        </GCard>
        <GCard title="Account details">
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <GTextField label="Account name" value={name} onChange={setName} placeholder={chosen?.name ?? "My business"} double={false} />
            <GField label="Billing country">
              <GSelect value="US" onChange={() => {}} options={[{ value: "US", label: "United States" }]} />
            </GField>
            <GField label="Time zone" hint="Can't be changed later">
              <GSelect value={tz} onChange={(e) => setTz(e.target.value)} options={TIMEZONES.map((t) => ({ value: t, label: t.replace("_", " ") }))} />
            </GField>
            <GField label="Currency" hint="Can't be changed later">
              <GSelect value="USD" onChange={() => {}} options={[{ value: "USD", label: "US Dollar (USD $)" }]} />
            </GField>
            <GField label="Starting paper money">
              <GInput prefix="$" value={funds} onChange={(e) => setFunds(e.target.value)} />
            </GField>
          </div>
          <p className="mt-3 text-xs text-(--g-text-2)">Payment method: Paper money card (automatic payments, {money(50)} initial threshold). Signed in as {SIM_USER.email}.</p>
        </GCard>
        {err && <GBanner tone="error">{err}</GBanner>}
        <div className="flex justify-end">
          <GButton variant="primary" loading={busy} disabled={!brandId && !templateId} onClick={() => void create()}>
            Create account and continue
          </GButton>
        </div>
      </div>
    </GPage>
  );
}
