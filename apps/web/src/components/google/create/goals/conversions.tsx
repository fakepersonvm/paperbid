"use client";
// Goals: Summary (account-default goals), Conversions summary table, new conversion action flow (website / app /
// phone calls / import / lead forms), conversion action details, conversion settings (enhanced conversions,
// consent mode, customer data terms, attribution), custom goals and the Google tag setup (simulated install).
// Sources: https://support.google.com/google-ads/answer/10995103 (goals), /1722054 (conversion setup),
// /3123169 (windows), /6259715 (attribution), /9888656 (enhanced conversions), /10000067 (consent mode),
// /11994839 (Google tag). Verified 2026-11. OWNER: google ui-create.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Globe, Phone, Smartphone, Upload, FileText, Check, Copy } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GChoiceCard, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTable, GTextField, GToggle, KeyValue, StatusDot } from "../ui";
import { useGHref, useGRun, useGoogle, useParam, type GoogleContext } from "../hooks";
import {
  ACTION_OPTIMIZATION,
  CONSENT_MODE,
  CONVERSION_CATEGORIES,
  CONVERSION_DEFAULTS,
  CONVERSION_ORIGINS,
  CONVERSION_SOURCES,
  CONVERSION_TRACKING_STATUS,
  ENHANCED_CONVERSIONS,
  TAG_INSTALL_METHODS,
  googleTagId,
  type GoogleConversionAction,
  type GoogleConversionCategory,
  type GoogleConversionOrigin,
  type GoogleConversionSource,
} from "../lib/engine";
import { gDate, gDateTime, money, num } from "../lib/format";
import { NoAccount } from "../wizard/campaign-wizard";
import { toast } from "@/components/ui/toast";
import { selectStats } from "@/components/google/manage/lib/report";

function useAccountReady() {
  const ctx = useGoogle();
  return ctx;
}

function actionsOf(ctx: GoogleContext): GoogleConversionAction[] {
  return Object.values(ctx.g.conversionActions).filter((a) => a.customerId === ctx.accountId && a.status !== "REMOVED");
}

/** All conv. / Conversions in the last 30 days per conversion action (from stats segmented by conversionActionId). */
function convStats(ctx: GoogleContext): Map<string, { conv: number; value: number }> {
  const out = new Map<string, { conv: number; value: number }>();
  if (!ctx.state) return out;
  const from = new Date(new Date(ctx.today + "T00:00:00Z").getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  // Reported numbers only (conversion lag), with weekly / monthly rollups spread over the days in range.
  for (const r of selectStats(ctx.state, { customerId: ctx.accountId, range: { from, to: ctx.today }, grain: "base", segmentKey: "conversionActionId" })) {
    const id = r.segment?.conversionActionId;
    if (!id) continue;
    const cur = out.get(id) ?? { conv: 0, value: 0 };
    cur.conv += r.metrics.all_conversions ?? r.metrics.conversions ?? 0;
    cur.value += r.metrics.all_conversions_value ?? r.metrics.conversion_value ?? 0;
    out.set(id, cur);
  }
  return out;
}

function TagStatusBanner({ ctx }: { ctx: GoogleContext }) {
  const href = useGHref();
  const tag = ctx.customer?.googleTag;
  if (!tag || tag.installed) return null;
  return (
    <GBanner tone="warning" title="Your Google tag isn't installed" action={<Link className="text-sm font-medium text-(--g-primary)" href={href("/google/aw/googletag")}>Set up the Google tag</Link>}>
      Website conversion actions stay Unverified until we detect the tag ({tag.tagId}) on your site.
    </GBanner>
  );
}

// ---------------------------------------------------------------------------------------------
// Goals summary
// ---------------------------------------------------------------------------------------------

export function GoalsSummaryPage() {
  const ctx = useAccountReady();
  const run = useGRun();
  const href = useGHref();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const actions = actionsOf(ctx);
  const goals = new Map<string, { category: GoogleConversionCategory; origin: GoogleConversionOrigin; actions: GoogleConversionAction[]; biddable: boolean }>();
  for (const g of ctx.customer?.conversionGoals ?? []) goals.set(`${g.category}:${g.origin}`, { category: g.category, origin: g.origin, actions: [], biddable: g.biddable });
  for (const a of actions) {
    const k = `${a.category}:${a.origin}`;
    const e = goals.get(k) ?? { category: a.category, origin: a.origin, actions: [], biddable: false };
    e.actions.push(a);
    goals.set(k, e);
  }
  const stats = convStats(ctx);
  const setDefault = async (key: string, biddable: boolean) => {
    const next = [...goals.values()].map((g) => ({ category: g.category, origin: g.origin, biddable: `${g.category}:${g.origin}` === key ? biddable : g.biddable }));
    await run("google.conversionGoal.setAccountDefault", { customerId: ctx.accountId, goals: next }, { success: biddable ? "Added to account-default goals" : "Removed from account-default goals", surface: "save" });
  };
  return (
    <GPage title="Summary" subtitle="Conversion goals help you optimize campaigns for the actions you care about" actions={<Link href={href("/google/aw/conversions/new")} className="inline-flex h-9 items-center rounded-full bg-(--g-primary) px-5 text-sm font-medium text-(--g-on-primary)">+ Create conversion action</Link>}>
      <div className="space-y-4">
        <TagStatusBanner ctx={ctx} />
        {goals.size === 0 ? (
          <GCard>
            <GEmpty title="Measure what matters to your business" action={<Link className="font-medium text-(--g-primary)" href={href("/google/aw/conversions/new")}>Create a conversion action</Link>}>
              Conversion goals group conversion actions (like purchases or leads) so Smart Bidding can optimize for them.
            </GEmpty>
          </GCard>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {[...goals.entries()].map(([key, g]) => {
              const conv = g.actions.reduce((n, a) => n + (stats.get(a.id)?.conv ?? 0), 0);
              const primary = g.actions.filter((a) => a.primaryForGoal).length;
              return (
                <GCard key={key} title={`${CONVERSION_CATEGORIES[g.category].goal} (${CONVERSION_ORIGINS[g.origin]})`} actions={g.biddable ? <span className="rounded bg-(--g-primary-soft) px-2 py-0.5 text-xs text-(--g-primary)">Account-default goal</span> : undefined}>
                  <KeyValue
                    items={[
                      ["Conversion actions", `${g.actions.length} (${primary} primary)`],
                      ["All conv. (last 30 days)", num(Math.round(conv))],
                      ["Status", g.actions.length ? <StatusDot tone={CONVERSION_TRACKING_STATUS[g.actions[0]!.trackingStatus].tone} label={CONVERSION_TRACKING_STATUS[g.actions[0]!.trackingStatus].label} /> : "No actions"],
                    ]}
                  />
                  <div className="mt-3 flex items-center justify-between border-t border-(--g-surface-3) pt-3">
                    <GToggle checked={g.biddable} onChange={(v) => void setDefault(key, v)} label="Use as an account-default goal" />
                  </div>
                  {g.biddable && primary === 0 && <p className="mt-2 text-xs text-(--g-red)">This goal has no primary actions, so it can&apos;t be used for bidding.</p>}
                </GCard>
              );
            })}
          </div>
        )}
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Conversions summary
// ---------------------------------------------------------------------------------------------

export function ConversionsPage() {
  const ctx = useAccountReady();
  const href = useGHref();
  const router = useRouter();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const actions = actionsOf(ctx);
  const stats = convStats(ctx);
  return (
    <GPage
      title="Conversions"
      subtitle="Summary of the conversion actions in this account"
      actions={
        <>
          <Link className="inline-flex h-9 items-center rounded-full border border-(--g-border) px-5 text-sm font-medium text-(--g-primary)" href={href("/google/aw/conversions/settings")}>
            Settings
          </Link>
          <Link className="inline-flex h-9 items-center rounded-full bg-(--g-primary) px-5 text-sm font-medium text-(--g-on-primary)" href={href("/google/aw/conversions/new")}>
            + Create conversion action
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        <TagStatusBanner ctx={ctx} />
        <GCard padded={false}>
          <GTable
            rows={actions}
            rowKey={(a) => a.id}
            onRowClick={(a) => router.push(href("/google/aw/conversions/detail", { conversionActionId: a.id }))}
            empty={<GEmpty title="No conversion actions yet">Create one to start measuring conversions.</GEmpty>}
            columns={[
              { id: "n", header: "Conversion action", cell: (a) => <span className="text-(--g-primary)">{a.name}</span> },
              { id: "o", header: "Action optimization", cell: (a) => (a.primaryForGoal ? "Primary action" : "Secondary action") },
              { id: "g", header: "Conversion goal", cell: (a) => `${CONVERSION_CATEGORIES[a.category].goal} (${CONVERSION_ORIGINS[a.origin]})` },
              { id: "s", header: "Conversion source", cell: (a) => CONVERSION_SOURCES[a.source].label },
              { id: "t", header: "Tracking status", cell: (a) => <StatusDot tone={CONVERSION_TRACKING_STATUS[a.trackingStatus].tone} label={CONVERSION_TRACKING_STATUS[a.trackingStatus].label} title={CONVERSION_TRACKING_STATUS[a.trackingStatus].explanation} /> },
              { id: "c", header: "All conv.", align: "right", cell: (a) => num(Math.round((stats.get(a.id)?.conv ?? 0) * 100) / 100) },
              { id: "v", header: "All conv. value", align: "right", cell: (a) => money(stats.get(a.id)?.value ?? 0) },
              { id: "w", header: "Click-through conv. window", align: "right", cell: (a) => `${a.clickThroughLookbackWindowDays} days` },
              { id: "am", header: "Attribution model", cell: (a) => (a.attributionModel === "DATA_DRIVEN" ? "Data-driven" : "Last click") },
            ]}
          />
        </GCard>
        <p className="text-xs text-(--g-text-2)">Conversions are reported on the date of the ad interaction, so recent days keep rising as conversions come in.</p>
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// New conversion action
// ---------------------------------------------------------------------------------------------

type Kind = "WEBSITE" | "APP" | "CALLS" | "IMPORT" | "LEAD_FORM";

const KINDS: Array<{ id: Kind; label: string; description: string; icon: React.ReactNode }> = [
  { id: "WEBSITE", label: "Website", description: "Track sales and other actions on your website", icon: <Globe className="size-6" /> },
  { id: "APP", label: "App", description: "Track app installs and in-app actions", icon: <Smartphone className="size-6" /> },
  { id: "CALLS", label: "Phone calls", description: "Track calls from your ads or your website", icon: <Phone className="size-6" /> },
  { id: "IMPORT", label: "Import", description: "Import conversions from Google Analytics, offline sources or a CRM", icon: <Upload className="size-6" /> },
  { id: "LEAD_FORM", label: "Lead forms", description: "Track submissions of your lead form assets", icon: <FileText className="size-6" /> },
];

const SOURCES_BY_KIND: Record<Kind, GoogleConversionSource[]> = {
  WEBSITE: ["WEBPAGE", "WEBPAGE_CODELESS"],
  APP: ["FIREBASE_ANDROID_FIRST_OPEN", "FIREBASE_IOS_FIRST_OPEN", "GOOGLE_PLAY_DOWNLOAD"],
  CALLS: ["AD_CALL", "WEBSITE_CALL", "CLICK_TO_CALL"],
  IMPORT: ["GOOGLE_ANALYTICS_4_PURCHASE", "GOOGLE_ANALYTICS_4_CUSTOM", "UPLOAD_CLICKS", "UPLOAD_CALLS"],
  LEAD_FORM: ["GOOGLE_HOSTED"],
};

const LEADY: GoogleConversionCategory[] = ["CONTACT", "SUBMIT_LEAD_FORM", "BOOK_APPOINTMENT", "SIGNUP", "REQUEST_QUOTE", "PHONE_CALL_LEAD", "IMPORTED_LEAD", "QUALIFIED_LEAD", "CONVERTED_LEAD", "GET_DIRECTIONS", "OUTBOUND_CLICK"];

export function NewConversionActionPage() {
  const ctx = useAccountReady();
  const run = useGRun();
  const href = useGHref();
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(null);
  const [domain, setDomain] = useState("");
  const [scanned, setScanned] = useState(false);
  const [source, setSource] = useState<GoogleConversionSource>("WEBPAGE");
  const [category, setCategory] = useState<GoogleConversionCategory>("PURCHASE");
  const [name, setName] = useState("");
  const [primary, setPrimary] = useState(true);
  const [valueMode, setValueMode] = useState<"SAME_VALUE" | "DIFFERENT_VALUES" | "NO_VALUE">("DIFFERENT_VALUES");
  const [value, setValue] = useState("");
  const [counting, setCounting] = useState<"ONE_PER_CLICK" | "MANY_PER_CLICK">("MANY_PER_CLICK");
  const [ct, setCt] = useState<number>(CONVERSION_DEFAULTS.clickThroughDays.default);
  const [ev, setEv] = useState<number>(CONVERSION_DEFAULTS.engagedViewDays.default);
  const [vt, setVt] = useState<number>(CONVERSION_DEFAULTS.viewThroughDays.default);
  const [attr, setAttr] = useState<"DATA_DRIVEN" | "LAST_CLICK">("DATA_DRIVEN");
  const [callSec, setCallSec] = useState<number>(CONVERSION_DEFAULTS.phoneCallSeconds);
  const [enhanced, setEnhanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; label: string | null } | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const origin = CONVERSION_SOURCES[source].origin;
  const pickKind = (k: Kind) => {
    setKind(k);
    setSource(SOURCES_BY_KIND[k][0]!);
    setCategory(k === "CALLS" ? "PHONE_CALL_LEAD" : k === "LEAD_FORM" ? "SUBMIT_LEAD_FORM" : k === "APP" ? "DOWNLOAD" : k === "IMPORT" ? "PURCHASE" : ctx.brand?.primaryConversion === "lead" ? "SUBMIT_LEAD_FORM" : "PURCHASE");
    setDomain(ctx.brand?.website ?? "");
  };
  const onCategory = (c: GoogleConversionCategory) => {
    setCategory(c);
    setCounting(LEADY.includes(c) ? CONVERSION_DEFAULTS.leadCountingType : CONVERSION_DEFAULTS.countingType);
    setValueMode(c === "PURCHASE" ? "DIFFERENT_VALUES" : "SAME_VALUE");
  };
  const save = async () => {
    setErr(null);
    if (!name.trim()) return setErr("Enter a conversion name");
    if (name.length > 100) return setErr("Conversion name is too long. Use 100 characters or fewer.");
    if (actionsOf(ctx).some((a) => a.name.toLowerCase() === name.trim().toLowerCase())) return setErr("A conversion action with this name already exists");
    setBusy(true);
    const r = await run<{ id: string; tagSnippetLabel?: string | null }>(
      "google.conversionAction.create",
      {
        customerId: ctx.accountId,
        name: name.trim(),
        category,
        source,
        primaryForGoal: primary,
        countingType: counting,
        value: { mode: valueMode, defaultValue: Number(value) || 0, alwaysUseDefault: valueMode === "SAME_VALUE" },
        clickThroughLookbackWindowDays: ct,
        viewThroughLookbackWindowDays: vt,
        engagedViewLookbackWindowDays: ev,
        attributionModel: attr,
        enhancedConversions: enhanced,
        ...(kind === "CALLS" ? { phoneCallDurationSeconds: callSec } : {}),
      },
      { success: "Conversion action created", surface: "save", quietErrors: true },
    );
    setBusy(false);
    if (!r.ok) return setErr(`${r.error?.message}${r.error?.platformCode ? ` (${r.error.platformCode})` : ""}`);
    const id = r.data?.id ?? "";
    setCreated({ id, label: r.data?.tagSnippetLabel ?? (id ? r.state.google.conversionActions[id]?.tagSnippetLabel ?? null : null) });
  };
  if (created)
    return (
      <GPage title="Set up conversion tracking" width="narrow">
        <GCard title={`${name} was created`}>
          {CONVERSION_SOURCES[source].needsTag ? (
            <TagInstructions ctx={ctx} eventLabel={created.label} category={category} />
          ) : (
            <p className="text-sm text-(--g-text-2)">{kind === "IMPORT" ? "Upload conversions from Goals > Conversions > Uploads, or link Google Analytics in Data manager." : "No tag is needed for this source."}</p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <GButton variant="primary" onClick={() => router.push(href("/google/aw/conversions"))}>
              Done
            </GButton>
          </div>
        </GCard>
      </GPage>
    );
  return (
    <GPage title="Start tracking conversions" width="narrow">
      <div className="space-y-5">
        <GCard title="Select the kinds of conversions you want to track">
          <div className="grid gap-3 sm:grid-cols-3">
            {KINDS.map((k) => (
              <GChoiceCard key={k.id} selected={kind === k.id} icon={k.icon} title={k.label} description={k.description} onSelect={() => pickKind(k.id)} />
            ))}
          </div>
        </GCard>
        {kind === "WEBSITE" && (
          <GCard title="Scan your website" description="We'll check your site for the Google tag and suggest conversion actions">
            <div className="flex gap-2">
              <GInput value={domain} onChange={(e) => (setDomain(e.target.value), setScanned(false))} placeholder="example.com" />
              <GButton onClick={() => setScanned(true)} disabled={!domain.trim()}>
                Scan
              </GButton>
            </div>
            {scanned && (
              <div className="mt-3 space-y-3">
                <GBanner tone={ctx.customer?.googleTag.installed ? "success" : "warning"}>{ctx.customer?.googleTag.installed ? `Google tag ${ctx.customer.googleTag.tagId} found on ${domain}.` : `We didn't find a Google tag on ${domain}. You'll get install instructions after you create the conversion action.`}</GBanner>
                <GRadio name="src" value="WEBPAGE" checked={source === "WEBPAGE"} onChange={() => setSource("WEBPAGE")} label="Create conversion actions manually using code" description="Add an event snippet to the page or button where the conversion happens" />
                <GRadio name="src" value="WEBPAGE_CODELESS" checked={source === "WEBPAGE_CODELESS"} onChange={() => setSource("WEBPAGE_CODELESS")} label="Create conversion actions automatically (URL)" description="Count a conversion when someone loads a page, like /thank-you" />
              </div>
            )}
          </GCard>
        )}
        {kind && kind !== "WEBSITE" && (
          <GCard title="Conversion source">
            {SOURCES_BY_KIND[kind].map((s) => (
              <GRadio key={s} name="src" value={s} checked={source === s} onChange={() => setSource(s)} label={CONVERSION_SOURCES[s].label} />
            ))}
          </GCard>
        )}
        {kind && (kind !== "WEBSITE" || scanned) && (
          <GCard title="Conversion action details">
            <div className="max-w-xl space-y-4">
              <GField label="Goal and action optimization" hint={`Conversion origin: ${CONVERSION_ORIGINS[origin]}`}>
                <GSelect value={category} onChange={(e) => onCategory(e.target.value as GoogleConversionCategory)} options={(Object.keys(CONVERSION_CATEGORIES) as GoogleConversionCategory[]).map((c) => ({ value: c, label: CONVERSION_CATEGORIES[c].action }))} />
              </GField>
              <div>
                <GRadio name="opt" value="P" checked={primary} onChange={() => setPrimary(true)} label={ACTION_OPTIMIZATION.PRIMARY.label} description={ACTION_OPTIMIZATION.PRIMARY.description} />
                <GRadio name="opt" value="S" checked={!primary} onChange={() => setPrimary(false)} label={ACTION_OPTIMIZATION.SECONDARY.label} description={ACTION_OPTIMIZATION.SECONDARY.description} />
              </div>
              <GTextField label="Conversion name" value={name} onChange={setName} max={100} double={false} error={err && /name/i.test(err) ? err : null} />
              <GField label="Value">
                <div className="space-y-1">
                  <GRadio name="val" value="SAME_VALUE" checked={valueMode === "SAME_VALUE"} onChange={() => setValueMode("SAME_VALUE")} label="Use the same value for each conversion" />
                  <GRadio name="val" value="DIFFERENT_VALUES" checked={valueMode === "DIFFERENT_VALUES"} onChange={() => setValueMode("DIFFERENT_VALUES")} label="Use different values for each conversion" description="Your tag passes the value (e.g. order total). The default is used when no value is sent." />
                  <GRadio name="val" value="NO_VALUE" checked={valueMode === "NO_VALUE"} onChange={() => setValueMode("NO_VALUE")} label="Don't use a value for this conversion action (not recommended)" />
                  {valueMode !== "NO_VALUE" && <GInput className="ml-7 w-40" prefix="$" value={value} onChange={(e) => setValue(e.target.value)} placeholder={String(ctx.brand?.aov ?? 1)} aria-label="Default value" />}
                </div>
              </GField>
              <GField label="Count" hint={LEADY.includes(category) ? "One is recommended for leads" : "Every is recommended for purchases"}>
                <GRadio name="cnt" value="MANY_PER_CLICK" checked={counting === "MANY_PER_CLICK"} onChange={() => setCounting("MANY_PER_CLICK")} label="Every" description="Count every conversion after an ad interaction" />
                <GRadio name="cnt" value="ONE_PER_CLICK" checked={counting === "ONE_PER_CLICK"} onChange={() => setCounting("ONE_PER_CLICK")} label="One" description="Count only the first conversion after an ad interaction" />
              </GField>
              <div className="grid gap-4 sm:grid-cols-3">
                <WindowSelect label="Click-through conversion window" value={ct} onChange={setCt} min={1} max={90} presets={[7, 14, 30, 45, 60, 90]} />
                <WindowSelect label="Engaged-view conversion window" value={ev} onChange={setEv} min={1} max={30} presets={[1, 3, 7, 14, 30]} />
                <WindowSelect label="View-through conversion window" value={vt} onChange={setVt} min={1} max={30} presets={[1, 3, 7, 14, 30]} />
              </div>
              <GField label="Attribution">
                <GSelect value={attr} onChange={(e) => setAttr(e.target.value as typeof attr)} options={CONVERSION_DEFAULTS.attributionModels.map((m) => ({ value: m.id, label: m.label }))} />
              </GField>
              {kind === "CALLS" && (
                <GField label="Call length" hint="Count calls at least this long as conversions">
                  <GInput className="w-32" suffix="sec" value={callSec} onChange={(e) => setCallSec(Number(e.target.value) || 0)} />
                </GField>
              )}
              {kind === "WEBSITE" && <GCheckbox checked={enhanced} onChange={setEnhanced} label="Turn on enhanced conversions for this action" description="Sends hashed first-party data (like email) to improve measurement. Requires accepting the customer data terms." />}
            </div>
          </GCard>
        )}
        {err && <GBanner tone="error">{err}</GBanner>}
        {kind && (kind !== "WEBSITE" || scanned) && (
          <div className="flex justify-end gap-2">
            <GButton variant="text" onClick={() => history.back()}>
              Cancel
            </GButton>
            <GButton variant="primary" loading={busy} onClick={() => void save()}>
              Save and continue
            </GButton>
          </div>
        )}
      </div>
    </GPage>
  );
}

function WindowSelect({ label, value, onChange, min, max, presets }: { label: string; value: number; onChange(v: number): void; min: number; max: number; presets: number[] }) {
  const opts = [...new Set([...presets, value])].filter((n) => n >= min && n <= max).sort((a, b) => a - b);
  return (
    <GField label={label}>
      <GSelect value={String(value)} onChange={(e) => onChange(Number(e.target.value))} options={opts.map((n) => ({ value: String(n), label: `${n} day${n > 1 ? "s" : ""}` }))} />
    </GField>
  );
}

function Snippet({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-(--g-surface-2) p-3 font-mono text-xs leading-relaxed text-(--g-text)">{code}</pre>
      <button
        type="button"
        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-(--g-surface) px-2 py-1 text-xs text-(--g-primary) shadow-sm"
        onClick={() => {
          void navigator.clipboard?.writeText(code);
          setCopied(true);
        }}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function TagInstructions({ ctx, eventLabel, category }: { ctx: GoogleContext; eventLabel: string | null; category: GoogleConversionCategory }) {
  const tagId = ctx.customer?.googleTag.tagId ?? (ctx.accountId ? googleTagId(ctx.accountId) : "AW-XXXXXXXXXX");
  const label = eventLabel ?? `${tagId}/AbC-D_efG-h12_34-567`;
  const global = `<!-- Google tag (gtag.js) -->\n<script async src="https://www.googletagmanager.com/gtag/js?id=${tagId}"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}\n  gtag('js', new Date());\n  gtag('config', '${tagId}');\n</script>`;
  const event = category === "PURCHASE" ? `<script>\n  gtag('event', 'conversion', {\n      'send_to': '${label}',\n      'value': 1.0,\n      'currency': 'USD',\n      'transaction_id': ''\n  });\n</script>` : `<script>\n  gtag('event', 'conversion', {'send_to': '${label}'});\n</script>`;
  return (
    <div className="space-y-4 text-sm">
      <GBanner tone="info">Simulator: there&apos;s no real website. Use &quot;Install the tag&quot; on the Google tag page to simulate installing it; we&apos;ll detect it within a few hours of sim time.</GBanner>
      <div>
        <p className="mb-1 font-medium">1. Install the Google tag on every page of your website</p>
        <p className="mb-2 text-(--g-text-2)">Paste it right after the &lt;head&gt; tag.</p>
        <Snippet code={global} />
      </div>
      <div>
        <p className="mb-1 font-medium">2. Add the event snippet to the conversion page</p>
        <Snippet code={event} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Conversion action details
// ---------------------------------------------------------------------------------------------

export function ConversionDetailPage() {
  const ctx = useAccountReady();
  const run = useGRun();
  const href = useGHref();
  const router = useRouter();
  const id = useParam("conversionActionId");
  const a = id ? ctx.g.conversionActions[id] : undefined;
  const [edit, setEdit] = useState<Partial<GoogleConversionAction> | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  if (!a)
    return (
      <GPage title="Conversion action">
        <GCard>
          <GEmpty title="Conversion action not found" action={<Link className="text-(--g-primary)" href={href("/google/aw/conversions")}>Back to conversions</Link>} />
        </GCard>
      </GPage>
    );
  const cur = { ...a, ...(edit ?? {}) };
  const st = CONVERSION_TRACKING_STATUS[a.trackingStatus];
  const save = async () => {
    if (!edit) return;
    const r = await run("google.conversionAction.update", { conversionActionId: a.id, ...edit }, { success: "Conversion action saved", successDescription: edit.primaryForGoal !== undefined || edit.category ? "Smart Bidding campaigns that use this goal may enter a learning period." : undefined, surface: "save" });
    if (r.ok) setEdit(null);
  };
  return (
    <GPage
      title={a.name}
      breadcrumbs={<Link className="hover:underline" href={href("/google/aw/conversions")}>Conversions</Link>}
      actions={
        <GButton
          variant="text"
          onClick={async () => {
            if (!window.confirm("Remove this conversion action? Its historical data stays in reports.")) return;
            const r = await run("google.conversionAction.remove", { conversionActionId: a.id, ids: [a.id] }, { success: "Conversion action removed" });
            if (r.ok) router.push(href("/google/aw/conversions"));
          }}
        >
          Remove
        </GButton>
      }
    >
      <div className="space-y-5">
        <GCard title="Details">
          <div className="max-w-xl space-y-4">
            <KeyValue items={[["Status", <StatusDot key="s" tone={st.tone} label={st.label} title={st.explanation} />], ["Source", CONVERSION_SOURCES[a.source].label], ["Last conversion", a.lastConversionAt ? gDateTime(a.lastConversionAt) : "—"], ["Created", gDate(a.createdAt)]]} />
            <GTextField label="Conversion name" value={cur.name} onChange={(v) => setEdit({ ...edit, name: v })} max={100} double={false} />
            <GField label="Goal and action optimization">
              <GSelect value={cur.category} onChange={(e) => setEdit({ ...edit, category: e.target.value as GoogleConversionCategory })} options={(Object.keys(CONVERSION_CATEGORIES) as GoogleConversionCategory[]).map((c) => ({ value: c, label: CONVERSION_CATEGORIES[c].action }))} />
            </GField>
            <GRadio name="opt" value="P" checked={cur.primaryForGoal} onChange={() => setEdit({ ...edit, primaryForGoal: true })} label={ACTION_OPTIMIZATION.PRIMARY.label} description={ACTION_OPTIMIZATION.PRIMARY.description} />
            <GRadio name="opt" value="S" checked={!cur.primaryForGoal} onChange={() => setEdit({ ...edit, primaryForGoal: false })} label={ACTION_OPTIMIZATION.SECONDARY.label} description={ACTION_OPTIMIZATION.SECONDARY.description} />
            <GField label="Count">
              <GSelect value={cur.countingType} onChange={(e) => setEdit({ ...edit, countingType: e.target.value as GoogleConversionAction["countingType"] })} options={[{ value: "MANY_PER_CLICK", label: "Every" }, { value: "ONE_PER_CLICK", label: "One" }]} />
            </GField>
            <div className="grid gap-4 sm:grid-cols-3">
              <WindowSelect label="Click-through window" value={cur.clickThroughLookbackWindowDays} onChange={(v) => setEdit({ ...edit, clickThroughLookbackWindowDays: v })} min={1} max={90} presets={[7, 14, 30, 45, 60, 90]} />
              <WindowSelect label="Engaged-view window" value={cur.engagedViewLookbackWindowDays} onChange={(v) => setEdit({ ...edit, engagedViewLookbackWindowDays: v })} min={1} max={30} presets={[1, 3, 7, 14, 30]} />
              <WindowSelect label="View-through window" value={cur.viewThroughLookbackWindowDays} onChange={(v) => setEdit({ ...edit, viewThroughLookbackWindowDays: v })} min={1} max={30} presets={[1, 3, 7, 14, 30]} />
            </div>
            <GField label="Attribution">
              <GSelect value={cur.attributionModel} onChange={(e) => setEdit({ ...edit, attributionModel: e.target.value as "DATA_DRIVEN" | "LAST_CLICK" })} options={CONVERSION_DEFAULTS.attributionModels.map((m) => ({ value: m.id, label: m.label }))} />
            </GField>
            <GCheckbox checked={cur.enhancedConversions} onChange={(v) => setEdit({ ...edit, enhancedConversions: v })} label="Enhanced conversions" />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <GButton variant="text" disabled={!edit} onClick={() => setEdit(null)}>
              Cancel
            </GButton>
            <GButton variant="primary" disabled={!edit} onClick={() => void save()}>
              Save
            </GButton>
          </div>
        </GCard>
        {CONVERSION_SOURCES[a.source].needsTag && (
          <GCard title="Tag setup">
            <TagInstructions ctx={ctx} eventLabel={a.tagSnippetLabel} category={a.category} />
          </GCard>
        )}
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Conversion settings
// ---------------------------------------------------------------------------------------------

export function ConversionSettingsPage() {
  const ctx = useAccountReady();
  const run = useGRun();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const s = ctx.customer.settings;
  return (
    <GPage title="Conversion settings" width="narrow">
      <div className="space-y-5">
        <GCard title="Customer data terms" description="Required to use enhanced conversions and Customer Match">
          {s.customerDataTermsAccepted ? (
            <p className="flex items-center gap-2 text-sm text-(--g-green)">
              <Check className="size-4" /> You accepted the customer data terms
            </p>
          ) : (
            <GButton variant="primary" onClick={() => void run("google.customer.acceptCustomerDataTerms", { customerId: ctx.accountId }, { success: "Customer data terms accepted", surface: "save" })}>
              Accept customer data terms
            </GButton>
          )}
        </GCard>
        <GCard title="Enhanced conversions" description="Improve measurement by sending hashed first-party customer data from your conversion tags">
          <div className="space-y-2">
            <GToggle
              checked={s.enhancedConversions.web}
              onChange={(v) => void run("google.measurement.update", { customerId: ctx.accountId, enhancedConversions: { ...s.enhancedConversions, web: v, method: s.enhancedConversions.method ?? "GOOGLE_TAG" } }, { success: "Enhanced conversions updated", surface: "save" })}
              label="Turn on enhanced conversions for web"
              description={!s.customerDataTermsAccepted ? "Accept the customer data terms first" : undefined}
            />
            <GToggle checked={s.enhancedConversions.leads} onChange={(v) => void run("google.measurement.update", { customerId: ctx.accountId, enhancedConversions: { ...s.enhancedConversions, leads: v, method: s.enhancedConversions.method ?? "GOOGLE_TAG" } }, { success: "Enhanced conversions updated", surface: "save" })} label="Turn on enhanced conversions for leads" />
            <GField label="Setup method">
              <GSelect value={s.enhancedConversions.method ?? "GOOGLE_TAG"} onChange={(e) => void run("google.measurement.update", { customerId: ctx.accountId, enhancedConversions: { ...s.enhancedConversions, method: e.target.value } }, { surface: "save" })} options={ENHANCED_CONVERSIONS.methods.map((m) => ({ value: m.id, label: m.label }))} />
            </GField>
          </div>
        </GCard>
        <GCard title="Consent mode" description="Adjust how your tags behave based on users' consent choices (EEA and UK traffic)">
          {CONSENT_MODE.modes.map((m) => (
            <GRadio key={m.id} name="consent" value={m.id} checked={s.consentMode.status === m.id} onChange={() => void run("google.measurement.update", { customerId: ctx.accountId, consentMode: m.id }, { success: "Consent mode updated", surface: "save" })} label={m.label} />
          ))}
        </GCard>
        <GCard title="Default attribution model" description="Used for new website conversion actions">
          <p className="text-sm">{s.defaultAttributionModel === "DATA_DRIVEN" ? "Data-driven" : "Last click"}</p>
          <p className="mt-1 text-xs text-(--g-text-2)">First click, linear, time decay and position-based models were retired in 2023. Change the model per conversion action.</p>
        </GCard>
        <GCard title="Auto-tagging">
          <GToggle checked={ctx.customer.autoTaggingEnabled} onChange={(v) => void run("google.customer.update", { customerId: ctx.accountId, autoTaggingEnabled: v }, { success: v ? "Auto-tagging on" : "Auto-tagging off", surface: "save" })} label="Tag the URL that people click through from my ad (GCLID)" />
        </GCard>
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Custom goals
// ---------------------------------------------------------------------------------------------

export function CustomGoalsPage() {
  const ctx = useAccountReady();
  const run = useGRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  const goals = Object.values(ctx.g.customConversionGoals).filter((g) => g.customerId === ctx.accountId && g.status !== "REMOVED");
  const actions = actionsOf(ctx);
  return (
    <GPage title="Custom goals" subtitle="Combine conversion actions from different goals into one goal for specific campaigns" actions={<GButton variant="primary" onClick={() => setOpen(true)}>+ Custom goal</GButton>}>
      {open && (
        <GCard title="New custom goal" className="mb-4">
          <div className="max-w-xl space-y-3">
            <GTextField label="Custom goal name" value={name} onChange={setName} max={100} double={false} />
            <p className="text-sm font-medium">Conversion actions</p>
            {actions.map((a) => (
              <GCheckbox key={a.id} checked={ids.includes(a.id)} onChange={(v) => setIds(v ? [...ids, a.id] : ids.filter((x) => x !== a.id))} label={a.name} description={`${CONVERSION_CATEGORIES[a.category].goal} (${CONVERSION_ORIGINS[a.origin]})`} />
            ))}
            {actions.length === 0 && <p className="text-sm text-(--g-text-2)">Create conversion actions first.</p>}
            <div className="flex justify-end gap-2">
              <GButton variant="text" onClick={() => setOpen(false)}>
                Cancel
              </GButton>
              <GButton
                variant="primary"
                disabled={!name.trim() || !ids.length}
                onClick={async () => {
                  const r = await run("google.customGoal.create", { customerId: ctx.accountId, name: name.trim(), conversionActionIds: ids }, { success: "Custom goal saved", surface: "save" });
                  if (r.ok) {
                    setOpen(false);
                    setName("");
                    setIds([]);
                  }
                }}
              >
                Save
              </GButton>
            </div>
          </div>
        </GCard>
      )}
      <GCard padded={false}>
        <GTable
          rows={goals}
          rowKey={(g) => g.id}
          empty={<GEmpty title="No custom goals">Custom goals are used by campaigns that select &quot;Use a custom goal&quot; in conversion goals.</GEmpty>}
          columns={[
            { id: "n", header: "Custom goal", cell: (g) => g.name },
            { id: "a", header: "Conversion actions", cell: (g) => g.conversionActionIds.map((id) => ctx.g.conversionActions[id]?.name ?? id).join(", ") },
            { id: "x", header: "", cell: (g) => <GButton size="sm" variant="text" onClick={() => void run("google.customGoal.remove", { customGoalId: g.id, ids: [g.id] }, { success: "Custom goal removed" })}>Remove</GButton> },
          ]}
        />
      </GCard>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Google tag
// ---------------------------------------------------------------------------------------------

export function GoogleTagPage() {
  const ctx = useAccountReady();
  const run = useGRun();
  const [method, setMethod] = useState<string>("MANUAL");
  const [coverage, setCoverage] = useState(100);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const tag = ctx.customer.googleTag;
  return (
    <GPage title="Google tag" subtitle="The Google tag measures conversions and builds remarketing lists from your website" width="narrow">
      <div className="space-y-5">
        <GCard title={`Tag ID ${tag.tagId}`}>
          <KeyValue
            items={[
              ["Status", tag.installed ? <StatusDot key="a" tone={tag.lastHitAt ? "green" : "yellow"} label={tag.lastHitAt ? "Active" : "Installed: waiting for data"} /> : <StatusDot key="b" tone="red" label="Not detected" />],
              ["Installed", tag.installedAt ? gDateTime(tag.installedAt) : "—"],
              ["Last tag hit", tag.lastHitAt ? gDateTime(tag.lastHitAt) : "—"],
              ["Page coverage", tag.installed ? `${Math.round(tag.coverage * 100)}% of pages` : "—"],
              ["Website", ctx.brand?.website ?? "—"],
            ]}
          />
        </GCard>
        <GCard title={tag.installed ? "Update installation" : "Set up the Google tag"} description="Choose how to install the tag on your website">
          <div className="space-y-2">
            {TAG_INSTALL_METHODS.map((m) => (
              <GRadio key={m.id} name="m" value={m.id} checked={method === m.id} onChange={setMethod} label={m.label} />
            ))}
            <GField label="Pages the tag is installed on" hint="Partial coverage under-reports conversions and triggers an 'Improve your Google tag coverage' recommendation">
              <div className="flex items-center gap-3">
                <input type="range" min={10} max={100} step={5} value={coverage} onChange={(e) => setCoverage(Number(e.target.value))} className="w-64 accent-(--g-primary)" aria-label="Coverage" />
                <span className="text-sm">{coverage}%</span>
              </div>
            </GField>
          </div>
          {method === "MANUAL" && (
            <div className="mt-4">
              <TagInstructions ctx={ctx} eventLabel={null} category="PAGE_VIEW" />
            </div>
          )}
          <div className="mt-4 flex justify-end">
            <GButton
              variant="primary"
              onClick={async () => {
                const r = await run("google.tag.install", { customerId: ctx.accountId, method, coverage: coverage / 100 }, { surface: "save" });
                if (r.ok) toast({ title: "Tag installed (simulated)", description: "Google will detect the tag on your site within a few hours. Fast-forward the sim clock to see conversions recording.", variant: "success" });
              }}
            >
              {tag.installed ? "Save" : "Install the tag"}
            </GButton>
          </div>
        </GCard>
      </div>
    </GPage>
  );
}
