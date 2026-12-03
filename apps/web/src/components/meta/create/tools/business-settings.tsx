"use client";
// OWNER: meta ui-create. Business settings for the Business portfolio (formerly Business Manager):
// business info and verification, people, ad accounts, Pages, Instagram accounts, apps, datasets,
// catalogs, domains (verification), brand safety block lists and ad authorizations (social issues,
// elections or politics: authorization + "Paid for by" disclaimers).
// Sources (verified 2026-11): https://www.facebook.com/business/help/1710077379203657 (Business portfolio);
// https://www.facebook.com/business/help/208949576550051 (ad authorizations); spec/tools.ts.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { Building2, Camera, Database, FileCheck2, Globe, LayoutGrid, Megaphone, ShieldCheck, ShoppingBag, Smartphone, Users, Wallet } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { accountZoneLabel } from "@/lib/sim/display-zone.ts";
import { useMetaAct, useMetaRun, metaHref } from "@/lib/meta/create/hooks";
import { fmtDate } from "@/lib/meta/create/format";
import { APP_STORES, CATALOG_VERTICAL_LABELS, CONNECTION_METHOD_LABELS, SPECIAL_AD_CATEGORY_MESSAGES, actParam, type MetaBusiness } from "@/lib/meta/create/engine";
import { Card, MetaToolPage } from "../ui/page-shell";
import { KV, MBadge, MBanner, MButton, MCheckbox, MDialog, MEmpty, MField, MInput, MSelect, MTextInput, TABLE } from "../ui/primitives";

const SECTIONS: { id: string; label: string; icon: typeof Building2; group: string }[] = [
  { id: "info", label: "Business info", icon: Building2, group: "Business" },
  { id: "people", label: "People", icon: Users, group: "Users" },
  { id: "ad_accounts", label: "Ad accounts", icon: Wallet, group: "Accounts" },
  { id: "pages", label: "Pages", icon: LayoutGrid, group: "Accounts" },
  { id: "instagram_accounts", label: "Instagram accounts", icon: Camera, group: "Accounts" },
  { id: "apps", label: "Apps", icon: Smartphone, group: "Accounts" },
  { id: "datasets", label: "Datasets", icon: Database, group: "Data sources" },
  { id: "catalogs", label: "Catalogs", icon: ShoppingBag, group: "Data sources" },
  { id: "domains", label: "Domains", icon: Globe, group: "Brand safety and suitability" },
  { id: "brand_safety", label: "Block lists", icon: ShieldCheck, group: "Brand safety and suitability" },
  { id: "ad_authorizations", label: "Ad authorizations", icon: Megaphone, group: "Registrations" },
];

export function BusinessSettingsRoute() {
  const p = useParams<{ section?: string }>();
  return <BusinessSettingsPage section={p.section ?? "info"} />;
}

export function BusinessSettingsPage({ section }: { section: string }) {
  const state = useSimState();
  const { accountId } = useMetaAct();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const businesses = Object.values(state?.meta.businesses ?? {});
  const fromAccount = accountId ? state?.meta.accounts[accountId]?.businessId : undefined;
  const businessId = params.get("business_id") ?? fromAccount ?? businesses[0]?.id ?? null;
  const business = businessId ? state?.meta.businesses[businessId] : undefined;
  const current = SECTIONS.some((s) => s.id === section) ? section : "info";
  const href = (id: string) => metaHref(accountId, `/meta/business_settings/${id}`, { business_id: params.get("business_id") });
  return (
    <MetaToolPage tool="Business settings" title="Business settings" subtitle={business ? `${business.name} · Business portfolio ID ${business.id}` : undefined} wide noAccountSwitcher>
      {!business ? (
        <Card>
          <MEmpty icon={<Building2 className="size-6" />} title="No business portfolio yet" body="A business portfolio is created with your first Meta ad account." action={<Link href="/onboarding" className="inline-flex h-9 items-center rounded-md bg-(--m-blue) px-4 text-sm font-semibold text-(--m-on-blue)">Create an ad account</Link>} />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
          <nav aria-label="Business settings" className="space-y-3">
            {businesses.length > 1 && (
              <MSelect
                aria-label="Business portfolio"
                value={business.id}
                onChange={(e) => {
                  const q = new URLSearchParams(params.toString());
                  q.set("business_id", e.target.value);
                  router.replace(`${pathname}?${q.toString()}`);
                }}
                options={businesses.map((b) => ({ value: b.id, label: b.name }))}
              />
            )}
            {Array.from(new Set(SECTIONS.map((s) => s.group))).map((g) => (
              <div key={g}>
                <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-(--m-ink-3) uppercase">{g}</p>
                {SECTIONS.filter((s) => s.group === g).map((s) => (
                  <Link key={s.id} href={href(s.id)} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px]", current === s.id ? "bg-(--m-sel) font-semibold text-(--m-sel-ink)" : "text-(--m-ink) hover:bg-(--m-hover)")}>
                    <s.icon className="size-4" />
                    {s.label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <div className="min-w-0">
            <Section business={business} section={current} accountId={accountId} />
          </div>
        </div>
      )}
    </MetaToolPage>
  );
}

function Section({ business: b, section, accountId }: { business: MetaBusiness; section: string; accountId: string | null }) {
  switch (section) {
    case "people":
      return <People b={b} />;
    case "ad_accounts":
      return <AdAccounts b={b} />;
    case "pages":
      return <Pages b={b} />;
    case "instagram_accounts":
      return <Instagram b={b} />;
    case "apps":
      return <Apps b={b} />;
    case "datasets":
      return <Datasets b={b} accountId={accountId} />;
    case "catalogs":
      return <Catalogs b={b} accountId={accountId} />;
    case "domains":
      return <Domains b={b} />;
    case "brand_safety":
      return <BlockLists b={b} />;
    case "ad_authorizations":
      return <Authorizations b={b} />;
    default:
      return <Info b={b} />;
  }
}

function Panel({ title, action, children, subtitle }: { title: string; action?: ReactNode; children: ReactNode; subtitle?: string }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--m-rule) px-4 py-3">
        <div>
          <h2 className="text-[15px] font-bold">{title}</h2>
          {subtitle && <p className="text-[12px] text-(--m-ink-3)">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </Card>
  );
}

function Info({ b }: { b: MetaBusiness }) {
  const run = useMetaRun();
  return (
    <div className="space-y-4">
      <Panel title="Business info">
        <MField label="Business portfolio name">
          <MTextInput value={b.name} maxLength={100} onCommit={(name) => name.trim() && name !== b.name && void run({ type: "meta.business.update", payload: { businessId: b.id, name: name.trim() } }, { success: "Business name updated" })} />
        </MField>
        <div className="mt-3">
          <KV k="Business portfolio ID" v={<span className="font-mono">{b.id}</span>} />
          <KV k="Created" v={fmtDate(b.createdAt)} />
          <KV k="Primary Page" v={b.primaryPageId ?? "—"} />
        </div>
      </Panel>
      <Panel title="Business verification" subtitle="Verify your business to unlock features like higher ad limits and more access to tools.">
        {b.verificationStatus === "verified" ? (
          <MBanner tone="success" title="Verified">Your business is verified.</MBanner>
        ) : b.verificationStatus === "pending" ? (
          <MBanner tone="info" title="Verification in review">We&apos;re reviewing your business details. This usually takes about a day.</MBanner>
        ) : (
          <div className="space-y-2">
            <p className="text-[13px] text-(--m-ink-2)">Not verified. You&apos;ll provide your legal business name, address, phone number and website, then confirm with a document or domain.</p>
            <MButton variant="primary" onClick={() => void run({ type: "meta.business.update", payload: { businessId: b.id, verificationStatus: "pending" } }, { success: "Verification started" })}>
              Start verification
            </MButton>
          </div>
        )}
      </Panel>
    </div>
  );
}

function People({ b }: { b: MetaBusiness }) {
  return (
    <Panel title="People" subtitle="People with access to this business portfolio.">
      <div className={TABLE.wrap}>
        <table className={TABLE.table}>
          <thead>
            <tr>
              {["Name", "Email", "Access", "Added"].map((h) => (
                <th key={h} className={TABLE.th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.people.map((p) => (
              <tr key={p.id} className={TABLE.tr}>
                <td className={TABLE.td + " font-semibold"}>{p.name}{p.isYou && <MBadge className="ml-2">You</MBadge>}</td>
                <td className={TABLE.td}>{p.email}</td>
                <td className={TABLE.td}>{p.role === "full_control" ? "Full control" : "Partial access"}</td>
                <td className={TABLE.td}>{fmtDate(p.addedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[12px] text-(--m-ink-3)">The simulator has one person per business. In real portfolios, you can invite people with full control or partial access and assign tasks per asset.</p>
    </Panel>
  );
}

function AdAccounts({ b }: { b: MetaBusiness }) {
  const state = useSimState();
  return (
    <Panel title="Ad accounts" action={<Link href="/onboarding" className="inline-flex h-8 items-center rounded-md border border-(--m-rule) px-3 text-[13px] font-semibold hover:bg-(--m-hover)">Create a new ad account</Link>}>
      <ul className="divide-y divide-(--m-rule-2)">
        {b.adAccountIds.map((id) => {
          const a = state?.accounts[id];
          if (!a) return null;
          return (
            <li key={id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{a.name}</span>
                <span className="text-[12px] text-(--m-ink-3)">ID {actParam(a.id)} · {a.currency} · {accountZoneLabel(a.timezone, state?.now)}</span>
              </span>
              <MBadge tone={a.status === "active" ? "green" : a.status === "unsettled" ? "red" : "gray"}>{a.status === "active" ? "Active" : a.status}</MBadge>
              <Link className="text-(--m-blue) hover:underline" href={metaHref(a.id, "/meta/adsmanager/manage/campaigns")}>
                Open in Ads Manager
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Pages({ b }: { b: MetaBusiness }) {
  const state = useSimState();
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", category: "Business", username: "", website: "", phone: "" });
  const [wa, setWa] = useState<{ id: string; v: string } | null>(null);
  return (
    <Panel title="Pages" action={<MButton size="sm" variant="primary" onClick={() => setOpen(true)}>Add</MButton>}>
      <ul className="divide-y divide-(--m-rule-2)">
        {b.pageIds.map((id) => {
          const p = state?.meta.pages[id];
          if (!p) return null;
          return (
            <li key={id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{p.name}{b.primaryPageId === p.id && <MBadge className="ml-2" tone="blue">Primary</MBadge>}</span>
                <span className="text-[12px] text-(--m-ink-3)">
                  {p.category} · ID {p.id} · {p.followers.toLocaleString("en-US")} followers{p.username ? ` · @${p.username}` : ""}
                </span>
                <span className="block text-[12px] text-(--m-ink-3)">WhatsApp: {p.whatsappNumber ?? "Not connected"} · Messenger {p.messengerEnabled ? "on" : "off"}</span>
              </span>
              <MButton size="xs" variant="outline" onClick={() => setWa({ id: p.id, v: p.whatsappNumber ?? "" })}>
                {p.whatsappNumber ? "Edit WhatsApp" : "Connect WhatsApp"}
              </MButton>
            </li>
          );
        })}
      </ul>
      <MDialog open={open} onClose={() => setOpen(false)} title="Create a Page" width="max-w-md" footer={<><MButton onClick={() => setOpen(false)}>Cancel</MButton><MButton variant="primary" disabled={!f.name.trim()} onClick={async () => { const r = await run({ type: "meta.page.create", payload: { businessId: b.id, name: f.name.trim(), category: f.category, ...(f.username ? { username: f.username } : {}), ...(f.website ? { website: f.website } : {}), ...(f.phone ? { phone: f.phone } : {}) } }, { success: "Page created" }); if (r.ok) setOpen(false); }}>Create Page</MButton></>}>
        <div className="space-y-3">
          <MField label="Page name"><MInput value={f.name} maxLength={75} onChange={(e) => setF({ ...f, name: e.target.value })} /></MField>
          <MField label="Category"><MInput value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></MField>
          <MField label="Username" optional><MInput value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></MField>
          <MField label="Website" optional><MInput value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></MField>
          <MField label="Phone" optional><MInput value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></MField>
        </div>
      </MDialog>
      <MDialog open={!!wa} onClose={() => setWa(null)} title="WhatsApp business number" width="max-w-md" footer={<><MButton onClick={() => setWa(null)}>Cancel</MButton><MButton variant="primary" onClick={async () => { if (!wa) return; const r = await run({ type: "meta.page.update", payload: { pageId: wa.id, whatsappNumber: wa.v.trim() || null } }, { success: "WhatsApp updated" }); if (r.ok) setWa(null); }}>Save</MButton></>}>
        <MField label="Phone number" hint="Simulated. Use a fictional 555 number."><MInput value={wa?.v ?? ""} onChange={(e) => wa && setWa({ ...wa, v: e.target.value })} placeholder="+1 555 010 0199" /></MField>
      </MDialog>
    </Panel>
  );
}

function Instagram({ b }: { b: MetaBusiness }) {
  const state = useSimState();
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [u, setU] = useState("");
  const [pageId, setPageId] = useState(b.primaryPageId ?? "");
  return (
    <Panel title="Instagram accounts" action={<MButton size="sm" variant="primary" onClick={() => setOpen(true)}>Add</MButton>}>
      <ul className="divide-y divide-(--m-rule-2)">
        {b.instagramAccountIds.map((id) => {
          const i = state?.meta.instagramAccounts[id];
          if (!i) return null;
          return (
            <li key={id} className="py-2.5 text-[13px]">
              <p className="font-semibold">@{i.username}</p>
              <p className="text-[12px] text-(--m-ink-3)">
                {i.name} · {i.accountType === "business" ? "Business" : "Creator"} account · {i.followers.toLocaleString("en-US")} followers · Connected Page: {i.pageId ? state?.meta.pages[i.pageId]?.name ?? i.pageId : "None"}
              </p>
            </li>
          );
        })}
      </ul>
      <MDialog open={open} onClose={() => setOpen(false)} title="Connect an Instagram account" width="max-w-md" footer={<><MButton onClick={() => setOpen(false)}>Cancel</MButton><MButton variant="primary" disabled={!u.trim()} onClick={async () => { const r = await run({ type: "meta.instagram.connect", payload: { businessId: b.id, username: u.trim().replace(/^@/, ""), ...(pageId ? { pageId } : {}) } }, { success: "Instagram account connected" }); if (r.ok) { setOpen(false); setU(""); } }}>Connect</MButton></>}>
        <div className="space-y-3">
          <MField label="Username" hint="Simulated professional account."><MInput value={u} maxLength={30} onChange={(e) => setU(e.target.value)} placeholder="@yourbusiness" /></MField>
          <MField label="Facebook Page"><MSelect value={pageId} onChange={(e) => setPageId(e.target.value)} options={[{ value: "", label: "None" }, ...b.pageIds.map((id) => ({ value: id, label: state?.meta.pages[id]?.name ?? id }))]} /></MField>
        </div>
      </MDialog>
    </Panel>
  );
}

function Apps({ b }: { b: MetaBusiness }) {
  const state = useSimState();
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [store, setStore] = useState<(typeof APP_STORES)[number]>("itunes");
  const [url, setUrl] = useState("https://apps.apple.com/app/id1234567890");
  const [sdk, setSdk] = useState(true);
  return (
    <Panel title="Apps" subtitle="Apps you promote with App promotion campaigns." action={<MButton size="sm" variant="primary" onClick={() => setOpen(true)}>Add</MButton>}>
      {b.appIds.length === 0 ? (
        <p className="text-[13px] text-(--m-ink-3)">No apps yet.</p>
      ) : (
        <ul className="divide-y divide-(--m-rule-2)">
          {b.appIds.map((id) => {
            const a = state?.meta.apps[id];
            if (!a) return null;
            return (
              <li key={id} className="py-2.5 text-[13px]">
                <p className="font-semibold">{a.name}</p>
                <p className="text-[12px] text-(--m-ink-3)">
                  App ID {a.id} · {a.stores.map((s) => (s.store === "google_play" ? "Google Play" : s.store === "itunes_ipad" ? "App Store (iPad)" : "App Store")).join(", ")} · SDK {a.sdkInstalled ? "installed" : "not installed"}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <MDialog open={open} onClose={() => setOpen(false)} title="Add an app" width="max-w-md" footer={<><MButton onClick={() => setOpen(false)}>Cancel</MButton><MButton variant="primary" disabled={!name.trim()} onClick={async () => { const r = await run({ type: "meta.app.create", payload: { businessId: b.id, name: name.trim(), stores: [{ store, storeUrl: url }], sdkInstalled: sdk } }, { success: "App added" }); if (r.ok) setOpen(false); }}>Add app</MButton></>}>
        <div className="space-y-3">
          <MField label="App name"><MInput value={name} onChange={(e) => setName(e.target.value)} /></MField>
          <MField label="App store"><MSelect value={store} onChange={(e) => setStore(e.target.value as typeof store)} options={APP_STORES.map((s) => ({ value: s, label: s === "google_play" ? "Google Play" : s === "itunes_ipad" ? "App Store (iPad)" : "App Store" }))} /></MField>
          <MField label="Store URL"><MInput value={url} onChange={(e) => setUrl(e.target.value)} /></MField>
          <MCheckbox checked={sdk} onChange={setSdk} label="The Meta SDK is installed (app events are sent)" />
        </div>
      </MDialog>
    </Panel>
  );
}

function Datasets({ b, accountId }: { b: MetaBusiness; accountId: string | null }) {
  const state = useSimState();
  return (
    <Panel title="Datasets" subtitle="Pixels, Conversions API connections and other event sources." action={<Link href={metaHref(accountId, "/meta/events_manager/connect")} className="inline-flex h-8 items-center rounded-md bg-(--m-blue) px-3 text-[13px] font-semibold text-(--m-on-blue)">Add</Link>}>
      {b.datasetIds.length === 0 ? (
        <p className="text-[13px] text-(--m-ink-3)">No datasets yet.</p>
      ) : (
        <ul className="divide-y divide-(--m-rule-2)">
          {b.datasetIds.map((id) => {
            const d = state?.meta.datasets[id];
            if (!d) return null;
            return (
              <li key={id} className="flex flex-wrap items-center gap-2 py-2.5 text-[13px]">
                <span className="min-w-0 flex-1">
                  <Link className="font-semibold text-(--m-blue) hover:underline" href={metaHref(accountId, `/meta/events_manager/datasets/${d.id}/overview`)}>{d.name}</Link>
                  <span className="block text-[12px] text-(--m-ink-3)">ID {d.id} · {d.accountIds.length} ad account(s) · {d.connections.filter((c) => c.status === "active").map((c) => CONNECTION_METHOD_LABELS[c.method]).join(", ") || "Not set up"}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Catalogs({ b, accountId }: { b: MetaBusiness; accountId: string | null }) {
  const state = useSimState();
  return (
    <Panel title="Catalogs" action={<Link href={metaHref(accountId, "/meta/commerce")} className="inline-flex h-8 items-center rounded-md bg-(--m-blue) px-3 text-[13px] font-semibold text-(--m-on-blue)">Open Commerce Manager</Link>}>
      {b.catalogIds.length === 0 ? (
        <p className="text-[13px] text-(--m-ink-3)">No catalogs yet.</p>
      ) : (
        <ul className="divide-y divide-(--m-rule-2)">
          {b.catalogIds.map((id) => {
            const c = state?.meta.catalogs[id];
            if (!c) return null;
            return (
              <li key={id} className="py-2.5 text-[13px]">
                <Link className="font-semibold text-(--m-blue) hover:underline" href={metaHref(accountId, `/meta/commerce/catalogs/${c.id}/items`)}>{c.name}</Link>
                <p className="text-[12px] text-(--m-ink-3)">{CATALOG_VERTICAL_LABELS[c.vertical]} · ID {c.id}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Domains({ b }: { b: MetaBusiness }) {
  const run = useMetaRun();
  const [domain, setDomain] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <Panel title="Domains" subtitle="Verify the domains you own to manage link editing permissions and event settings.">
      <div className="mb-3 flex gap-2">
        <MInput className="max-w-sm" value={domain} placeholder="example.com" onChange={(e) => setDomain(e.target.value)} error={!!err} />
        <MButton variant="primary" disabled={!domain.trim()} onClick={async () => { setErr(null); const r = await run({ type: "meta.business.addDomain", payload: { businessId: b.id, domain: domain.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "") } }, { quiet: true, success: "Domain added" }); if (r.ok) setDomain(""); else setErr(r.error?.message ?? "Couldn't add domain."); }}>
          Add
        </MButton>
      </div>
      {err && <p className="mb-2 text-[13px] text-(--m-red)">{err}</p>}
      {b.domains.length === 0 ? (
        <p className="text-[13px] text-(--m-ink-3)">No domains added.</p>
      ) : (
        <ul className="divide-y divide-(--m-rule-2)">
          {b.domains.map((d) => (
            <li key={d.domain} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 font-semibold">{d.domain}</span>
              {d.verified ? <MBadge tone="green">Verified {fmtDate(d.verifiedAt)}</MBadge> : <MBadge tone="yellow">Not verified</MBadge>}
              {!d.verified && (
                <MButton size="xs" variant="outline" onClick={() => void run({ type: "meta.business.verifyDomain", payload: { businessId: b.id, domain: d.domain } }, { success: "Domain verified", successDescription: "Verified with the meta-tag method (simulated)." })}>
                  Verify
                </MButton>
              )}
              <MButton size="xs" variant="ghost" onClick={() => void run({ type: "meta.business.removeDomain", payload: { businessId: b.id, domain: d.domain } }, { success: "Domain removed" })}>
                Remove
              </MButton>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[12px] text-(--m-ink-3)">Verification methods: add a meta-tag to your homepage, upload an HTML file, or add a DNS TXT record. The sim verifies instantly.</p>
    </Panel>
  );
}

function BlockLists({ b }: { b: MetaBusiness }) {
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [domains, setDomains] = useState("");
  const parsed = useMemo(() => domains.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean), [domains]);
  return (
    <Panel title="Block lists" subtitle="Prevent your ads from appearing on specific websites and apps in Audience Network, Facebook in-stream videos and Ads on Facebook Reels." action={<MButton size="sm" variant="primary" onClick={() => setOpen(true)}>Create block list</MButton>}>
      {b.blockLists.length === 0 ? (
        <p className="text-[13px] text-(--m-ink-3)">No block lists yet. After you create one, apply it in Advertising settings &gt; Brand safety.</p>
      ) : (
        <ul className="divide-y divide-(--m-rule-2)">
          {b.blockLists.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{l.name}</span>
                <span className="text-[12px] text-(--m-ink-3)">{l.domains.length} domains · Created {fmtDate(l.createdAt)}</span>
              </span>
              <MButton size="xs" variant="ghost" onClick={() => void run({ type: "meta.business.deleteBlockList", payload: { businessId: b.id, blockListId: l.id } }, { success: "Block list deleted" })}>
                Delete
              </MButton>
            </li>
          ))}
        </ul>
      )}
      <MDialog open={open} onClose={() => setOpen(false)} title="Create block list" width="max-w-md" footer={<><MButton onClick={() => setOpen(false)}>Cancel</MButton><MButton variant="primary" disabled={!name.trim() || parsed.length === 0} onClick={async () => { const r = await run({ type: "meta.business.createBlockList", payload: { businessId: b.id, name: name.trim(), domains: parsed } }, { success: "Block list created" }); if (r.ok) { setOpen(false); setName(""); setDomains(""); } }}>Create</MButton></>}>
        <div className="space-y-3">
          <MField label="Block list name"><MInput value={name} onChange={(e) => setName(e.target.value)} /></MField>
          <MField label="Domains and app store URLs" hint={`${parsed.length} entries. One per line or separated by commas.`}>
            <textarea className="h-32 w-full rounded-md border border-(--m-rule) bg-(--m-card) p-2 text-[13px]" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder={"example-games.com\nclickbait-news.example"} />
          </MField>
        </div>
      </MDialog>
    </Panel>
  );
}

function Authorizations({ b }: { b: MetaBusiness }) {
  const run = useMetaRun();
  const [paidFor, setPaidFor] = useState("");
  const auth = b.politicalAuthorization;
  return (
    <div className="space-y-4">
      <Panel title="Ads about social issues, elections or politics" subtitle="Authorization is required to run these ads, and each ad needs a 'Paid for by' disclaimer.">
        <div className="space-y-3">
          <KV k="Authorization status" v={auth.status === "authorized" ? <MBadge tone="green">Authorized</MBadge> : auth.status === "pending" ? <MBadge tone="blue">In review</MBadge> : <MBadge>Not started</MBadge>} />
          {auth.status === "none" && (
            <MButton variant="primary" icon={<FileCheck2 className="size-4" />} onClick={() => void run({ type: "meta.business.requestPoliticalAuthorization", payload: { businessId: b.id } }, { success: "Authorization submitted", successDescription: "Review usually takes about 48 hours." })}>
              Get authorized
            </MButton>
          )}
          <MBanner tone="warning">{SPECIAL_AD_CATEGORY_MESSAGES.countryBlocked} Since October 6, 2025, Meta doesn&apos;t allow these ads in the EU.</MBanner>
        </div>
      </Panel>
      <Panel title="Disclaimers" subtitle='The "Paid for by" disclaimer shows on your ads and in the Ad Library.'>
        {auth.disclaimers.length > 0 && (
          <ul className="mb-3 divide-y divide-(--m-rule-2)">
            {auth.disclaimers.map((d) => (
              <li key={d.id} className="py-2 text-[13px]">
                Paid for by <span className="font-semibold">{d.paidForBy}</span> <span className="text-[12px] text-(--m-ink-3)">· {fmtDate(d.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <MInput className="max-w-sm" value={paidFor} maxLength={100} placeholder="Organization name" onChange={(e) => setPaidFor(e.target.value)} />
          <MButton variant="outline" disabled={!paidFor.trim()} onClick={async () => { const r = await run({ type: "meta.business.addDisclaimer", payload: { businessId: b.id, paidForBy: paidFor.trim() } }, { success: "Disclaimer added" }); if (r.ok) setPaidFor(""); }}>
            Add disclaimer
          </MButton>
        </div>
      </Panel>
    </div>
  );
}
