"use client";
// OWNER: meta ui-create. Events Manager: data sources (datasets unify the Meta Pixel, Conversions API,
// app events and offline uploads), dataset tabs (Overview, Test events, Diagnostics, History,
// Settings), the "Connect data" flow and Custom conversions.
// Sources (verified 2026-11): spec/events.ts; https://www.facebook.com/business/help/750785952855662
// (datasets); deduplication by event_name + event_id
// https://developers.facebook.com/docs/marketing-api/conversions-api/deduplicate-pixel-and-server-events ;
// event match quality https://www.facebook.com/business/help/765081237991954 ; test events
// https://www.facebook.com/business/help/1624255387706033 (server events go through the Conversions
// API payload editor, lib/meta/create/capi.ts) ; custom conversions (100 per ad account)
// https://www.facebook.com/business/help/780705975381000

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Activity, Check, Code2, Database, Globe, Plus, Server, Smartphone, Store, Trash2, Users } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData, useMetaRun, useSafeQuery, metaHref } from "@/lib/meta/create/hooks";
import { ago, fmtDateTime, isValidUrl, num } from "@/lib/meta/create/format";
import { capiTestPayload, parseCapiPayload } from "@/lib/meta/create/capi";
import {
  CONNECTION_METHOD_LABELS,
  CUSTOM_CONVERSION_LIMITS,
  CUSTOM_CONVERSION_RULE_OPERATORS,
  DATASET_DIAGNOSTICS,
  EMQ_SCORE,
  MATCH_KEYS,
  META_STANDARD_EVENTS,
  PARTNER_INTEGRATIONS,
  STANDARD_EVENTS,
  type MetaDataset,
  type MetaMatchKey,
  type MetaStandardEvent,
} from "@/lib/meta/create/engine";
import { AccountGate, Card, LinkTabs, MetaToolPage } from "../ui/page-shell";
import { KV, MBadge, MBanner, MButton, MCheckbox, MDialog, MEmpty, MField, MInput, MNumberInput, MRadio, MSelect, MTextInput, MToggle, TABLE } from "../ui/primitives";

// Meta publishes a 0-10 score and a 6.0+ recommendation, and no named bands, so only the score is shown.
const emqTone = (v: number): "green" | "yellow" => (v >= EMQ_SCORE.recommendedMin ? "green" : "yellow");

function datasetStatus(d: MetaDataset, now: string): { label: string; tone: "green" | "yellow" | "gray" | "red" } {
  if (!d.connections.some((c) => c.status === "active")) return { label: "Not set up", tone: "gray" };
  if (!d.lastReceivedAt) return { label: "No activity yet", tone: "yellow" };
  const hours = (new Date(now).getTime() - new Date(d.lastReceivedAt).getTime()) / 3_600_000;
  return hours > 24 ? { label: "No recent activity", tone: "yellow" } : { label: "Active", tone: "green" };
}

// ------------------------------------------------------------------ Data sources

export function EventsManagerPage() {
  return (
    <MetaToolPage tool="Events Manager" title="Data sources" subtitle="Connect and manage the datasets that measure what people do on your website, in your app and offline.">
      <AccountGate>{(accountId) => <DataSources accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function DataSources({ accountId }: { accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const datasets = data?.datasets ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={metaHref(accountId, "/meta/events_manager/connect")} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-(--m-green) px-4 text-sm font-semibold text-(--m-on-green) hover:bg-(--m-green-hover)">
          <Plus className="size-4" /> Connect data
        </Link>
        <Link href={metaHref(accountId, "/meta/events_manager/custom_conversions")} className="inline-flex h-9 items-center rounded-md border border-(--m-rule) bg-(--m-card) px-4 text-sm font-semibold hover:bg-(--m-hover)">
          Custom conversions
        </Link>
      </div>
      {datasets.length === 0 ? (
        <Card>
          <MEmpty icon={<Database className="size-6" />} title="Connect your first dataset" body="Datasets let you measure the results of your ads, optimize for conversions and build audiences. Connect your website with the Meta Pixel and the Conversions API." action={<Link href={metaHref(accountId, "/meta/events_manager/connect")} className="inline-flex h-9 items-center rounded-md bg-(--m-blue) px-4 text-sm font-semibold text-(--m-on-blue)">Connect data</Link>} />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {datasets.map((d) => {
            const st = datasetStatus(d, state?.now ?? "");
            const total7 = d.eventStats.slice(-7 * Math.max(1, d.trackedEvents.length)).reduce((n, e) => n + e.browser + e.server - e.deduplicated, 0);
            return (
              <Link key={d.id} href={metaHref(accountId, `/meta/events_manager/datasets/${d.id}/overview`)} className="block rounded-lg border border-(--m-rule) bg-(--m-card) p-4 hover:border-(--m-blue)">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold">{d.name}</p>
                    <p className="text-[12px] text-(--m-ink-3)">Dataset ID: {d.id}</p>
                  </div>
                  <MBadge tone={st.tone === "gray" ? "gray" : st.tone}>{st.label}</MBadge>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {d.connections.filter((c) => c.status === "active").map((c) => (
                    <MBadge key={c.method} tone="blue">
                      {CONNECTION_METHOD_LABELS[c.method]}
                    </MBadge>
                  ))}
                  {d.connections.length === 0 && <span className="text-[12px] text-(--m-ink-3)">No connection methods set up</span>}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                  <div>
                    <p className="text-(--m-ink-3)">Events (7 days)</p>
                    <p className="font-semibold">{num(total7)}</p>
                  </div>
                  <div>
                    <p className="text-(--m-ink-3)">Tracked events</p>
                    <p className="font-semibold">{d.trackedEvents.length}</p>
                  </div>
                  <div>
                    <p className="text-(--m-ink-3)">Last received</p>
                    <p className="font-semibold">{ago(d.lastReceivedAt, state?.now ?? "")}</p>
                  </div>
                </div>
                {d.diagnostics.filter((x) => !x.dismissed).length > 0 && <p className="mt-2 text-[12px] font-semibold text-(--m-yellow)">{d.diagnostics.filter((x) => !x.dismissed).length} diagnostic issue(s)</p>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Dataset detail

const DS_TABS = [
  { id: "overview", label: "Overview" },
  { id: "test_events", label: "Test events" },
  { id: "diagnostics", label: "Diagnostics" },
  { id: "history", label: "History" },
  { id: "settings", label: "Settings" },
] as const;

export function DatasetRoute() {
  const p = useParams<{ datasetId: string; tab: string }>();
  return <DatasetPage datasetId={p.datasetId} tab={p.tab} />;
}

export function DatasetPage({ datasetId, tab }: { datasetId: string; tab: string }) {
  const state = useSimState();
  const d = state?.meta.datasets[datasetId];
  return (
    <MetaToolPage tool="Events Manager" title={d?.name ?? "Dataset"} subtitle={d ? `Dataset ID: ${d.id}${d.websiteUrl ? ` · ${d.websiteUrl}` : ""}` : undefined}>
      <AccountGate>
        {(accountId) =>
          !d ? (
            <Card>
              <MEmpty title="Dataset not found" body="This dataset doesn't exist in this workspace." action={<Link className="text-(--m-blue) hover:underline" href={metaHref(accountId, "/meta/events_manager")}>Back to data sources</Link>} />
            </Card>
          ) : (
            <div className="space-y-4">
              <LinkTabs value={tab} tabs={DS_TABS.map((t) => ({ ...t, href: metaHref(accountId, `/meta/events_manager/datasets/${d.id}/${t.id}`), count: t.id === "diagnostics" ? d.diagnostics.filter((x) => !x.dismissed).length || undefined : undefined }))} />
              {tab === "overview" && <Overview dataset={d} accountId={accountId} />}
              {tab === "test_events" && <TestEvents dataset={d} />}
              {tab === "diagnostics" && <Diagnostics dataset={d} />}
              {tab === "history" && <History dataset={d} />}
              {tab === "settings" && <DatasetSettings dataset={d} accountId={accountId} />}
            </div>
          )
        }
      </AccountGate>
    </MetaToolPage>
  );
}

interface OverviewQuery {
  events?: { eventName: string; browser: number; server: number; deduplicated: number; emq?: number | null; lastReceived?: string | null; lastReceivedAt?: string | null; fromAds?: number }[];
  chart?: { date: string; events: number }[];
}

function Overview({ dataset: d, accountId }: { dataset: MetaDataset; accountId: string }) {
  const state = useSimState();
  const q = useSafeQuery<OverviewQuery>("meta.dataset.overview", { datasetId: d.id });
  const series = useMemo(() => {
    if (q?.chart?.length) return q.chart.map((c) => ({ date: c.date, count: c.events }));
    const by = new Map<string, number>();
    for (const e of d.eventStats) by.set(e.date, (by.get(e.date) ?? 0) + e.browser + e.server - e.deduplicated);
    return Array.from(by.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(-28).map(([date, count]) => ({ date, count }));
  }, [q, d.eventStats]);
  const rows = useMemo(() => {
    if (q?.events?.length) return q.events.map((e) => ({ ...e, emq: e.emq ?? d.emq[e.eventName] ?? null, lastReceivedAt: e.lastReceivedAt ?? (e.lastReceived ? `${e.lastReceived}T00:00:00.000Z` : null) }));
    const names = Array.from(new Set([...d.trackedEvents.map((t) => t.eventName), ...d.eventStats.map((e) => e.eventName)]));
    return names.map((n) => {
      const st = d.eventStats.filter((e) => e.eventName === n).slice(-7);
      return { eventName: n, browser: st.reduce((x, e) => x + e.browser, 0), server: st.reduce((x, e) => x + e.server, 0), deduplicated: st.reduce((x, e) => x + e.deduplicated, 0), emq: d.emq[n] ?? null, lastReceivedAt: st.length ? d.lastReceivedAt : null };
    });
  }, [q, d]);
  const st = datasetStatus(d, state?.now ?? "");
  return (
    <div className="space-y-4">
      {d.connections.every((c) => c.status !== "active") && (
        <MBanner tone="warning" title="Finish setting up your dataset" action={<Link className="text-[13px] font-semibold text-(--m-blue) hover:underline" href={metaHref(accountId, `/meta/events_manager/connect?dataset=${d.id}`)}>Continue setup</Link>}>
          This dataset isn&apos;t receiving events yet. Add the Meta Pixel or set up the Conversions API.
        </MBanner>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <p className="text-[12px] text-(--m-ink-3)">Status</p>
          <p className="mt-1 flex items-center gap-2 text-[16px] font-bold">
            <span className={cn("size-2.5 rounded-full", st.tone === "green" ? "bg-(--m-green)" : st.tone === "yellow" ? "bg-(--m-yellow)" : "bg-(--m-gray-dot)")} />
            {st.label}
          </p>
          <p className="mt-1 text-[12px] text-(--m-ink-3)">Last event received {ago(d.lastReceivedAt, state?.now ?? "")}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[12px] text-(--m-ink-3)">Integrations</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {d.connections.map((c) => (
              <MBadge key={c.method} tone={c.status === "active" ? "green" : "gray"}>
                {CONNECTION_METHOD_LABELS[c.method]}
              </MBadge>
            ))}
            {d.connections.length === 0 && <span className="text-[13px]">None</span>}
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-[12px] text-(--m-ink-3)">Connected ad accounts</p>
          <p className="mt-1 text-[16px] font-bold">{d.accountIds.length}</p>
        </Card>
      </div>
      <Card className="p-4">
        <h2 className="text-[15px] font-bold">All activity</h2>
        <p className="text-[12px] text-(--m-ink-3)">Total events received per day (browser + server, after deduplication).</p>
        <div className="mt-3 h-56">
          {series.length === 0 ? (
            <p className="flex h-full items-center justify-center text-[13px] text-(--m-ink-3)">No events received yet. Fast-forward the sim clock after your ads start running, or send test events.</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--m-rule-2)" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--m-ink-3)" }} tickFormatter={(v: string) => v.slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: "var(--m-ink-3)" }} />
                <Tooltip contentStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="count" name="Events" stroke="var(--m-blue)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </Card>
      <Card>
        <div className="border-b border-(--m-rule) px-4 py-3">
          <h2 className="text-[15px] font-bold">Events</h2>
          <p className="text-[12px] text-(--m-ink-3)">Last 7 days. Events received from both the browser and the server with the same event_id are deduplicated and counted once.</p>
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-(--m-ink-3)">No events set up. Use Settings &gt; Event setup or the Connect data flow to choose which events your website sends.</p>
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  {["Event", "Integration", "Browser", "Server", "Deduplicated", "Event match quality", "Last received"].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const t = d.trackedEvents.find((x) => x.eventName === r.eventName);
                  return (
                    <tr key={r.eventName} className={TABLE.tr}>
                      <td className={TABLE.td}>
                        <p className="font-semibold">{(STANDARD_EVENTS as Record<string, { label: string }>)[r.eventName]?.label ?? r.eventName}</p>
                        <p className="text-[11px] text-(--m-ink-3)">{r.eventName}</p>
                      </td>
                      <td className={TABLE.td}>
                        <div className="flex gap-1">
                          {t?.browser && <MBadge>Browser</MBadge>}
                          {t?.server && <MBadge>Server</MBadge>}
                        </div>
                        {t?.browser && t.server && !t.deduplication && <p className="mt-1 text-[11px] text-(--m-yellow)">Missing event_id for deduplication</p>}
                      </td>
                      <td className={TABLE.td}>{num(r.browser)}</td>
                      <td className={TABLE.td}>{num(r.server)}</td>
                      <td className={TABLE.td}>{num(r.deduplicated)}</td>
                      <td className={TABLE.td}>{r.emq !== null && r.emq !== undefined ? <span title={`Meta recommends ${EMQ_SCORE.recommendedMin.toFixed(1)} or higher`}><MBadge tone={emqTone(r.emq)}>{r.emq.toFixed(1)}/{EMQ_SCORE.max}</MBadge></span> : <span className="text-(--m-ink-3)">Not available</span>}</td>
                      <td className={TABLE.td}>{ago(r.lastReceivedAt ?? null, state?.now ?? "")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function TestEvents({ dataset: d }: { dataset: MetaDataset }) {
  const run = useMetaRun();
  const [eventName, setEventName] = useState<string>("Purchase");
  const [url, setUrl] = useState(d.websiteUrl ?? "https://www.example.com/checkout/thank-you");
  const [value, setValue] = useState<number | null>(49.99);
  const [eventId, setEventId] = useState("order_1001");
  const t = d.testEvents;
  const received = [...t.received].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <Card className="space-y-3 p-4">
        <h2 className="text-[15px] font-bold">Test events</h2>
        <p className="text-[13px] text-(--m-ink-2)">Check that your website and server events are set up correctly. Events show up here within seconds and stay for 24 hours. Test activity still counts in Events Manager, ads reporting and audiences.</p>
        {t.active ? (
          <>
            <div className="rounded-md bg-(--m-card-2) p-3">
              <p className="text-[12px] text-(--m-ink-3)">Test event code</p>
              <p className="font-mono text-[18px] font-bold">{t.testEventCode}</p>
              <p className="mt-1 text-[12px] text-(--m-ink-3)">Add test_event_code to your Conversions API payload, or open your website from this tab with the browser test enabled. Started {fmtDateTime(t.startedAt)}.</p>
            </div>
            <MButton variant="outline" onClick={() => void run({ type: "meta.dataset.testEvents.stop", payload: { datasetId: d.id } })}>
              Stop test
            </MButton>
          </>
        ) : (
          <MButton variant="primary" onClick={() => void run({ type: "meta.dataset.testEvents.start", payload: { datasetId: d.id } }, { success: "Test events started" })}>
            Start testing
          </MButton>
        )}
        {t.active && (
          <div className="space-y-3 border-t border-(--m-rule-2) pt-3">
            <p className="text-[13px] font-semibold">Website events (Meta Pixel)</p>
            <p className="text-[12px] text-(--m-ink-3)">Simulates visiting your website with the browser test running.</p>
            <MField label="Event">
              <MSelect value={eventName} onChange={(e) => setEventName(e.target.value)} options={META_STANDARD_EVENTS.map((e) => ({ value: e, label: e }))} />
            </MField>
            <MField label="Event source URL">
              <MInput value={url} onChange={(e) => setUrl(e.target.value)} />
            </MField>
            <div className="grid grid-cols-2 gap-3">
              <MField label="event_id" hint="Send the same event_id from browser and server to deduplicate.">
                <MInput value={eventId} onChange={(e) => setEventId(e.target.value)} />
              </MField>
              {(STANDARD_EVENTS as Record<string, { hasValue: boolean }>)[eventName]?.hasValue && (
                <MField label="value (USD)">
                  <MNumberInput value={value} prefix="$" min={0} onCommit={setValue} />
                </MField>
              )}
            </div>
            <MButton
              variant="primary"
              onClick={() =>
                void run({ type: "meta.dataset.testEvents.send", payload: { datasetId: d.id, eventName, source: "browser", url, parameters: { ...(eventId ? { event_id: eventId } : {}), ...(value !== null && (STANDARD_EVENTS as Record<string, { hasValue: boolean }>)[eventName]?.hasValue ? { value, currency: "USD" } : {}) } } }, { success: "Test event sent" })
              }
            >
              Send browser event
            </MButton>
          </div>
        )}
        {t.active && <ServerEvents dataset={d} />}
      </Card>
      <Card>
        <div className="border-b border-(--m-rule) px-4 py-3">
          <h2 className="text-[15px] font-bold">Received events</h2>
        </div>
        {received.length === 0 ? (
          <p className="px-4 py-10 text-center text-[13px] text-(--m-ink-3)">{t.active ? "Waiting for activity… Send a test event or visit your website." : "Start testing to see events as they arrive."}</p>
        ) : (
          <ul className="divide-y divide-(--m-rule-2)">
            {received.map((e) => (
              <li key={e.id} className="px-4 py-2.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{e.eventName}</span>
                  <MBadge tone={e.source === "browser" ? "blue" : "purple"}>{e.source === "browser" ? "Browser" : "Server"}</MBadge>
                  {e.deduplicated && <MBadge tone="green">Deduplicated</MBadge>}
                  <span className="ml-auto text-[11px] text-(--m-ink-3)">{fmtDateTime(e.at)}</span>
                </div>
                {e.url && <p className="truncate text-[12px] text-(--m-ink-3)">{e.url}</p>}
                <p className="font-mono text-[11px] text-(--m-ink-2)">{JSON.stringify(e.parameters)}</p>
                {e.matchKeys.length > 0 && <p className="text-[11px] text-(--m-ink-3)">Customer information: {e.matchKeys.join(", ")}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/**
 * Test events > Server events: an editable Conversions API payload (what Meta opens in the Graph API
 * Explorer with your test code) submitted to meta.dataset.sendEvents, with the API's response.
 */
function ServerEvents({ dataset: d }: { dataset: MetaDataset }) {
  const state = useSimState();
  const run = useMetaRun();
  const fresh = () => JSON.stringify(capiTestPayload({ eventName: "Purchase", url: d.websiteUrl ?? "https://www.example.com/checkout/thank-you", value: 49.99, eventId: "order_1001", testEventCode: d.testEvents.testEventCode, now: state?.now ?? new Date(0).toISOString() }), null, 2);
  const [text, setText] = useState(fresh);
  const [result, setResult] = useState<{ ok: boolean; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const parsed = parseCapiPayload(text);
    if (!parsed.ok) {
      setResult({ ok: false, body: parsed.message });
      return;
    }
    setBusy(true);
    const r = await run<{ events_received: number; messages: string[]; fbtrace_id: string }>({ type: "meta.dataset.sendEvents", payload: { datasetId: d.id, data: parsed.data, ...(parsed.testEventCode ? { testEventCode: parsed.testEventCode } : {}) } }, { quiet: true });
    setBusy(false);
    setResult(r.ok ? { ok: true, body: JSON.stringify(r.data, null, 2) } : { ok: false, body: `${r.error?.message ?? "Request failed."}${r.error?.field ? `\n(${r.error.field})` : ""}` });
  };
  return (
    <div className="space-y-3 border-t border-(--m-rule-2) pt-3">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold">
        <Server className="size-4" /> Server events (Conversions API)
      </p>
      <p className="text-[12px] text-(--m-ink-3)">
        POST /{d.id}/events. Edit the payload and click Submit. Keep test_event_code so the events show up here. Times are Unix seconds on the sim clock; events older than 7 days are rejected.
      </p>
      <textarea aria-label="Conversions API payload" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} rows={14} className="m-focus w-full rounded-md border border-(--m-rule) bg-(--m-card-2) p-2 font-mono text-[11px] leading-snug text-(--m-ink)" />
      <div className="flex flex-wrap gap-2">
        <MButton variant="primary" loading={busy} onClick={() => void submit()}>
          Submit
        </MButton>
        <MButton
          variant="outline"
          onClick={() => {
            setText(fresh());
            setResult(null);
          }}
        >
          Reset payload
        </MButton>
      </div>
      {result && (
        <div role="status" className={cn("rounded-md border p-2", result.ok ? "border-(--m-green)/40 bg-(--m-green-soft)" : "border-(--m-red)/40 bg-(--m-red-soft)")}>
          <p className="text-[12px] font-semibold">{result.ok ? "Response" : "Error"}</p>
          <pre className="font-mono text-[11px] whitespace-pre-wrap">{result.body}</pre>
        </div>
      )}
    </div>
  );
}

function Diagnostics({ dataset: d }: { dataset: MetaDataset }) {
  const run = useMetaRun();
  const active = d.diagnostics.filter((x) => !x.dismissed);
  const dismissed = d.diagnostics.filter((x) => x.dismissed);
  return (
    <div className="space-y-3">
      {active.length === 0 && (
        <Card>
          <MEmpty icon={<Check className="size-6" />} title="No active issues" body="We'll let you know here if we find problems with the events your dataset receives." />
        </Card>
      )}
      {active.map((x) => {
        const info = DATASET_DIAGNOSTICS[x.code];
        return (
          <MBanner key={x.code} tone={info.severity === "warning" ? "warning" : "info"} title={info.title} action={<MButton size="sm" variant="outline" onClick={() => void run({ type: "meta.dataset.dismissDiagnostic", payload: { datasetId: d.id, code: x.code } })}>Dismiss</MButton>}>
            {info.body} First seen {fmtDateTime(x.firstSeenAt)}.
          </MBanner>
        );
      })}
      {dismissed.length > 0 && <p className="text-[12px] text-(--m-ink-3)">{dismissed.length} dismissed issue(s).</p>}
    </div>
  );
}

function History({ dataset: d }: { dataset: MetaDataset }) {
  const state = useSimState();
  const entries = (state?.log ?? []).filter((l) => l.ok && (l.type.startsWith("meta.dataset") || l.type.startsWith("meta.customConversion")) && JSON.stringify(l.payload ?? {}).includes(d.id)).reverse().slice(0, 100);
  return (
    <Card>
      {entries.length === 0 ? (
        <p className="px-4 py-10 text-center text-[13px] text-(--m-ink-3)">No changes yet.</p>
      ) : (
        <ul className="divide-y divide-(--m-rule-2)">
          {entries.map((e) => (
            <li key={e.seq} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
              <span className="w-40 text-(--m-ink-3)">{fmtDateTime(e.at)}</span>
              <span className="font-semibold">{e.type.replace("meta.dataset.", "").replace("meta.", "")}</span>
              <span className="text-(--m-ink-3)">{e.actor === "user" ? "You" : e.actor.toUpperCase()}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function EventSetup({ dataset: d }: { dataset: MetaDataset }) {
  const run = useMetaRun();
  const [rows, setRows] = useState(d.trackedEvents);
  const dirty = JSON.stringify(rows) !== JSON.stringify(d.trackedEvents);
  const add = (name: string) => setRows([...rows, { eventName: name, browser: true, server: d.connections.some((c) => c.method === "conversions_api" || c.method === "conversions_api_gateway" || c.method === "partner_integration"), deduplication: true, sendsValue: (STANDARD_EVENTS as Record<string, { hasValue: boolean }>)[name]?.hasValue ?? false, matchKeys: ["em", "ph", "client_ip_address", "client_user_agent", "fbp", "fbc"] }]);
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold">Event setup</h2>
          <p className="text-[12px] text-(--m-ink-3)">Choose the events your website sends and how. Only these events can be used for optimization and custom conversions.</p>
        </div>
        <MButton variant="primary" disabled={!dirty} onClick={() => void run({ type: "meta.dataset.setTrackedEvents", payload: { datasetId: d.id, events: rows } }, { success: "Event setup saved" })}>
          Save events
        </MButton>
      </div>
      <div className="mt-3 space-y-2">
        {rows.map((r, i) => (
          <div key={r.eventName} className="rounded-md border border-(--m-rule) p-3">
            <div className="flex flex-wrap items-center gap-4">
              <span className="min-w-36 text-[13px] font-semibold">{r.eventName}</span>
              <MCheckbox checked={r.browser} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, browser: v } : x)))} label="Browser (Pixel)" />
              <MCheckbox checked={r.server} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, server: v } : x)))} label="Server (CAPI)" />
              <MCheckbox checked={r.deduplication} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, deduplication: v } : x)))} label="Send event_id" />
              <MCheckbox checked={r.sendsValue} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, sendsValue: v } : x)))} label="Value and currency" />
              <button type="button" aria-label={`Remove ${r.eventName}`} className="ml-auto rounded p-1 text-(--m-ink-3) hover:text-(--m-red)" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <Trash2 className="size-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {MATCH_KEYS.map((k) => {
                const on = r.matchKeys.includes(k.id);
                return (
                  <button key={k.id} type="button" onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, matchKeys: on ? x.matchKeys.filter((m) => m !== k.id) : [...x.matchKeys, k.id as MetaMatchKey] } : x)))} className={cn("rounded-full border px-2 py-0.5 text-[11px]", on ? "border-(--m-blue) bg-(--m-blue-soft) text-(--m-sel-ink)" : "border-(--m-rule) text-(--m-ink-3)")}>
                    {k.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <MSelect className="max-w-xs" value="" placeholder="Add an event" onChange={(e) => e.target.value && add(e.target.value)} options={META_STANDARD_EVENTS.filter((e) => !rows.some((r) => r.eventName === e)).map((e) => ({ value: e, label: `${STANDARD_EVENTS[e].label} (${e})` }))} />
        <p className="text-[12px] text-(--m-ink-3)">More customer information parameters (email, phone, click ID) improve event match quality. Sending events from both the browser and the server with an event_id lets Meta deduplicate them.</p>
      </div>
    </Card>
  );
}

function DatasetSettings({ dataset: d, accountId }: { dataset: MetaDataset; accountId: string }) {
  const state = useSimState();
  const run = useMetaRun();
  const data = useMetaAccountData(accountId);
  const [allow, setAllow] = useState(d.settings.trafficPermissions.allow.join("\n"));
  const [block, setBlock] = useState(d.settings.trafficPermissions.block.join("\n"));
  const accounts = Object.values(state?.accounts ?? {}).filter((a) => a.platform === "meta" && state?.meta.accounts[a.id]?.businessId === d.businessId);
  const upd = (payload: Record<string, unknown>) => run({ type: "meta.dataset.updateSettings", payload: { datasetId: d.id, ...payload } }, { success: "Settings saved" });
  return (
    <div className="space-y-4">
      <EventSetup dataset={d} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3 p-4">
          <h2 className="text-[15px] font-bold">Conversions API</h2>
          <p className="text-[13px] text-(--m-ink-2)">Send web events directly from your server for more reliable measurement.</p>
          {d.capiTokenGenerated ? <MBanner tone="success">An access token was generated for this dataset. (Simulated: no real token exists.)</MBanner> : <MButton variant="outline" onClick={() => void run({ type: "meta.dataset.setupConnection", payload: { datasetId: d.id, method: "conversions_api", detail: "manual" } }, { success: "Access token generated" })}>Generate access token</MButton>}
          <div className="space-y-1">
            {d.connections.map((c) => (
              <KV key={c.method} k={CONNECTION_METHOD_LABELS[c.method]} v={<MBadge tone={c.status === "active" ? "green" : "gray"}>{c.status === "active" ? "Active" : c.status === "not_set_up" ? "Not set up" : c.status}</MBadge>} />
            ))}
          </div>
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="text-[15px] font-bold">Automatic advanced matching</h2>
          <div className="flex items-start justify-between gap-3">
            <p className="text-[13px] text-(--m-ink-2)">Use customer information from your website forms (like email and phone) to match more website visitors to people on Meta. Information is hashed before it&apos;s sent.</p>
            <MToggle checked={d.settings.automaticAdvancedMatching} label="Automatic advanced matching" onChange={(v) => void upd({ automaticAdvancedMatching: v })} />
          </div>
          {d.settings.automaticAdvancedMatching && (
            <div className="flex flex-wrap gap-1.5">
              {MATCH_KEYS.filter((k) => ["em", "ph", "fn", "ln", "ct", "st", "zp", "country", "external_id"].includes(k.id)).map((k) => {
                const on = d.settings.automaticAdvancedMatchingKeys.includes(k.id);
                return (
                  <button key={k.id} type="button" onClick={() => void upd({ automaticAdvancedMatchingKeys: on ? d.settings.automaticAdvancedMatchingKeys.filter((x) => x !== k.id) : [...d.settings.automaticAdvancedMatchingKeys, k.id] })} className={cn("rounded-full border px-2 py-0.5 text-[11px]", on ? "border-(--m-blue) bg-(--m-blue-soft) text-(--m-sel-ink)" : "border-(--m-rule) text-(--m-ink-3)")}>
                    {k.label}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex items-start justify-between gap-3 border-t border-(--m-rule-2) pt-3">
            <div>
              <p className="text-[13px] font-semibold">Track events using first-party cookies</p>
              <p className="text-[12px] text-(--m-ink-3)">Lets the Pixel use first-party cookies to measure more conversions.</p>
            </div>
            <MToggle checked={d.settings.firstPartyCookies} label="First-party cookies" onChange={(v) => void upd({ firstPartyCookies: v })} />
          </div>
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="text-[15px] font-bold">Connected ad accounts</h2>
          {accounts.map((a) => {
            const on = d.accountIds.includes(a.id);
            return (
              <div key={a.id} className="flex items-center justify-between gap-3 text-[13px]">
                <span>
                  {a.name} <span className="text-(--m-ink-3)">({a.id})</span>
                </span>
                <MButton size="sm" variant={on ? "ghost" : "outline"} onClick={() => void run({ type: on ? "meta.dataset.disconnectAccount" : "meta.dataset.connectAccount", payload: { datasetId: d.id, accountId: a.id } }, { success: on ? "Ad account disconnected" : "Ad account connected" })}>
                  {on ? "Disconnect" : "Connect"}
                </MButton>
              </div>
            );
          })}
          {data?.business && <p className="text-[12px] text-(--m-ink-3)">Ad accounts in {data.business.name}.</p>}
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="text-[15px] font-bold">Traffic permissions</h2>
          <p className="text-[12px] text-(--m-ink-3)">Create an allow list or block list of domains that can send events to this dataset. One domain per line.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <MField label="Allow list">
              <textarea className="h-24 w-full rounded-md border border-(--m-rule) bg-(--m-card) p-2 text-[13px]" value={allow} onChange={(e) => setAllow(e.target.value)} />
            </MField>
            <MField label="Block list">
              <textarea className="h-24 w-full rounded-md border border-(--m-rule) bg-(--m-card) p-2 text-[13px]" value={block} onChange={(e) => setBlock(e.target.value)} />
            </MField>
          </div>
          <MButton size="sm" variant="outline" onClick={() => void upd({ trafficPermissions: { allow: allow.split(/\s+/).filter(Boolean), block: block.split(/\s+/).filter(Boolean) } })}>
            Save traffic permissions
          </MButton>
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Connect data

export function ConnectDataPage() {
  return (
    <MetaToolPage tool="Events Manager" title="Connect data sources" subtitle="Measure what people do on your website, in your app or offline.">
      <AccountGate>{(accountId) => <ConnectFlow accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

type Method = "capi_and_pixel" | "pixel" | "conversions_api_gateway" | "partner_integration";

function ConnectFlow({ accountId }: { accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const router = useRouter();
  const [kind, setKind] = useState<"web" | "app" | "offline" | "crm" | null>(null);
  const [step, setStep] = useState<"kind" | "dataset" | "method" | "events" | "done">("kind");
  const [name, setName] = useState(`${data?.brand?.name ?? "My"} dataset`);
  const [website, setWebsite] = useState(data?.brand?.website ?? "https://www.example.com");
  const [datasetId, setDatasetId] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("capi_and_pixel");
  const [partner, setPartner] = useState<string>(PARTNER_INTEGRATIONS[0]);
  const [events, setEvents] = useState<string[]>(["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"]);
  const [error, setError] = useState<string | null>(null);
  const existing = data?.datasets ?? [];
  const ds = datasetId ? state?.meta.datasets[datasetId] : undefined;

  const createDataset = async () => {
    setError(null);
    if (!data?.business) return setError("Your Business portfolio is still being set up. Advance the clock by 1 hour, then try again.");
    if (kind === "web" && !isValidUrl(website)) return setError("Enter a valid URL, like https://www.example.com.");
    const r = await run<{ id: string }>({ type: "meta.dataset.create", payload: { businessId: data.business.id, name: name.trim() || "Dataset", websiteUrl: kind === "web" ? website : undefined, accountIds: [accountId] } }, { quiet: true });
    if (!r.ok || !r.data?.id) return setError(r.error?.message ?? "Couldn't create dataset.");
    setDatasetId(r.data.id);
    setStep(kind === "web" ? "method" : "done");
    if (kind === "offline") await run({ type: "meta.dataset.setupConnection", payload: { datasetId: r.data.id, method: "offline_upload" } }, { quiet: true });
    if (kind === "app") await run({ type: "meta.dataset.setupConnection", payload: { datasetId: r.data.id, method: "app_sdk" } }, { quiet: true });
    if (kind === "crm") await run({ type: "meta.dataset.setupConnection", payload: { datasetId: r.data.id, method: "partner_integration", detail: "CRM" } }, { quiet: true });
  };
  const connect = async () => {
    if (!datasetId) return;
    setError(null);
    const calls: { method: string; detail?: string }[] = method === "capi_and_pixel" ? [{ method: "pixel", detail: website }, { method: "conversions_api", detail: "manual" }] : method === "pixel" ? [{ method: "pixel", detail: website }] : method === "conversions_api_gateway" ? [{ method: "conversions_api_gateway" }] : [{ method: "partner_integration", detail: partner }];
    for (const c of calls) {
      const r = await run({ type: "meta.dataset.setupConnection", payload: { datasetId, ...c } }, { quiet: true });
      if (!r.ok) return setError(r.error?.message ?? "Couldn't set up the connection.");
    }
    setStep("events");
  };
  const saveEvents = async () => {
    if (!datasetId) return;
    const server = method !== "pixel";
    const r = await run({ type: "meta.dataset.setTrackedEvents", payload: { datasetId, events: events.map((e) => ({ eventName: e, browser: true, server, deduplication: server, sendsValue: (STANDARD_EVENTS as Record<string, { hasValue: boolean }>)[e]?.hasValue ?? false, matchKeys: server ? ["em", "ph", "client_ip_address", "client_user_agent", "fbp", "fbc", "external_id"] : ["client_ip_address", "client_user_agent", "fbp", "fbc"] })) } }, { quiet: true });
    if (!r.ok) return setError(r.error?.message ?? "Couldn't save events.");
    setStep("done");
  };

  const kinds = [
    { id: "web" as const, icon: Globe, label: "Web", body: "Connect your website with the Meta Pixel and the Conversions API." },
    { id: "app" as const, icon: Smartphone, label: "App", body: "Measure app installs and in-app events with the Meta SDK." },
    { id: "offline" as const, icon: Store, label: "Offline", body: "Upload in-store or phone sales to measure offline conversions." },
    { id: "crm" as const, icon: Users, label: "CRM", body: "Send lead stages from your CRM to optimize for conversion leads." },
  ];
  return (
    <Card className="mx-auto max-w-3xl p-5">
      {error && <MBanner tone="error" className="mb-3">{error}</MBanner>}
      {step === "kind" && (
        <div className="space-y-4">
          <h2 className="text-[17px] font-bold">Connect a new data source</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {kinds.map((k) => (
              <button key={k.id} type="button" onClick={() => setKind(k.id)} className={cn("flex items-start gap-3 rounded-lg border p-4 text-left", kind === k.id ? "border-(--m-blue) bg-(--m-sel) ring-1 ring-(--m-blue)" : "border-(--m-rule) hover:bg-(--m-hover)")}>
                <k.icon className="mt-0.5 size-5 text-(--m-blue)" />
                <span>
                  <span className="block text-[14px] font-semibold">{k.label}</span>
                  <span className="block text-[12px] text-(--m-ink-3)">{k.body}</span>
                </span>
              </button>
            ))}
          </div>
          {existing.length > 0 && kind === "web" && <MBanner tone="info">You already have {existing.length} dataset{existing.length === 1 ? "" : "s"}. Most businesses need just one dataset per website.</MBanner>}
          <div className="flex justify-end">
            <MButton variant="primary" disabled={!kind} onClick={() => setStep("dataset")}>
              Next
            </MButton>
          </div>
        </div>
      )}
      {step === "dataset" && (
        <div className="space-y-4">
          <h2 className="text-[17px] font-bold">Create a dataset</h2>
          <MField label="Dataset name">
            <MTextInput value={name} debounceMs={0} onCommit={setName} />
          </MField>
          {kind === "web" && (
            <MField label="Website URL" hint="Used to check your setup. The sim doesn't contact this website.">
              <MTextInput value={website} debounceMs={0} onCommit={setWebsite} />
            </MField>
          )}
          <div className="flex justify-between">
            <MButton variant="ghost" onClick={() => setStep("kind")}>Back</MButton>
            <MButton variant="primary" onClick={() => void createDataset()}>Create</MButton>
          </div>
        </div>
      )}
      {step === "method" && (
        <div className="space-y-4">
          <h2 className="text-[17px] font-bold">Choose how to connect your website</h2>
          <div className="space-y-3">
            <MRadio name="m" checked={method === "capi_and_pixel"} onChange={() => setMethod("capi_and_pixel")} label="Conversions API and Meta Pixel" badge={<MBadge tone="green">Recommended</MBadge>} description="Send events from your server and from browsers for more reliable measurement. Set an event_id so duplicate events are counted once." />
            <MRadio name="m" checked={method === "pixel"} onChange={() => setMethod("pixel")} label="Meta Pixel only" description="Add a piece of code to your website. Browser events can be lost to ad blockers and browser privacy settings." />
            <MRadio name="m" checked={method === "conversions_api_gateway"} onChange={() => setMethod("conversions_api_gateway")} label="Conversions API Gateway" description="A cloud-hosted way to set up the Conversions API without code." />
            <MRadio name="m" checked={method === "partner_integration"} onChange={() => setMethod("partner_integration")} label="Partner integration" description="Connect through a platform you already use." />
            {method === "partner_integration" && <MSelect className="ml-6 max-w-xs" value={partner} onChange={(e) => setPartner(e.target.value)} options={PARTNER_INTEGRATIONS.map((p) => ({ value: p, label: p }))} />}
          </div>
          {(method === "pixel" || method === "capi_and_pixel") && ds && (
            <div className="rounded-md bg-(--m-card-2) p-3">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Code2 className="size-3.5" /> Base code (simulated)</p>
              <pre className="mt-1 overflow-x-auto font-mono text-[11px] text-(--m-ink-2)">{`<script>\n  !function(f,b,e,v,n,t,s){/* Meta Pixel (simulated) */}\n  fbq('init', '${ds.id}');\n  fbq('track', 'PageView');\n</script>`}</pre>
            </div>
          )}
          {method !== "pixel" && <p className="flex items-center gap-1.5 text-[12px] text-(--m-ink-3)"><Server className="size-3.5" /> Server events include customer information like email and phone (hashed), which improves event match quality.</p>}
          <div className="flex justify-end">
            <MButton variant="primary" onClick={() => void connect()}>Continue</MButton>
          </div>
        </div>
      )}
      {step === "events" && (
        <div className="space-y-4">
          <h2 className="text-[17px] font-bold">Set up events</h2>
          <p className="text-[13px] text-(--m-ink-2)">Choose the actions people take on your website that you want to measure. You can change these later in Settings.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {META_STANDARD_EVENTS.map((e) => (
              <MCheckbox key={e} checked={events.includes(e)} onChange={(v) => setEvents(v ? [...events, e] : events.filter((x) => x !== e))} label={`${STANDARD_EVENTS[e as MetaStandardEvent].label}`} description={e} />
            ))}
          </div>
          <div className="flex justify-end">
            <MButton variant="primary" disabled={events.length === 0} onClick={() => void saveEvents()}>Finish setup</MButton>
          </div>
        </div>
      )}
      {step === "done" && (
        <div className="space-y-3 text-center">
          <Activity className="mx-auto size-10 text-(--m-green)" />
          <h2 className="text-[17px] font-bold">Your dataset is set up</h2>
          <p className="text-[13px] text-(--m-ink-2)">Events start arriving once people visit your site. Use Test events to check your setup.</p>
          <div className="flex justify-center gap-2">
            {datasetId && <MButton variant="primary" onClick={() => router.push(metaHref(accountId, `/meta/events_manager/datasets/${datasetId}/test_events`))}>Test events</MButton>}
            {datasetId && <MButton onClick={() => router.push(metaHref(accountId, `/meta/events_manager/datasets/${datasetId}/overview`))}>Go to overview</MButton>}
          </div>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ Custom conversions

export function CustomConversionsPage() {
  return (
    <MetaToolPage tool="Events Manager" title="Custom conversions" subtitle="Create conversions from URL rules or event parameters, to optimize and report on specific actions.">
      <AccountGate>{(accountId) => <CustomConversions accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

const OP_LABEL: Record<string, string> = { url_contains: "URL contains", url_equals: "URL equals", url_not_contains: "URL doesn't contain", event_param_equals: "Event parameter equals", event_param_contains: "Event parameter contains", event_param_greater_than: "Event parameter is greater than" };

function CustomConversions({ accountId }: { accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [baseEvent, setBaseEvent] = useState<string>("all_url_traffic");
  const [rules, setRules] = useState<{ operator: string; field: string; value: string }[]>([{ operator: "url_contains", field: "url", value: "/thank-you" }]);
  const [category, setCategory] = useState<string>("Purchase");
  const [value, setValue] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = Object.values(state?.meta.customConversions ?? {}).filter((c) => c.accountId === accountId && c.status !== "archived");
  const ds = datasetId || data?.datasets[0]?.id || "";
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <MButton variant="success" icon={<Plus className="size-4" />} onClick={() => setOpen(true)} disabled={list.length >= CUSTOM_CONVERSION_LIMITS.perAdAccount}>
          Create custom conversion
        </MButton>
        <span className="text-[12px] text-(--m-ink-3)">
          {list.length} of {CUSTOM_CONVERSION_LIMITS.perAdAccount} custom conversions
        </span>
      </div>
      <Card>
        {list.length === 0 ? (
          <MEmpty title="No custom conversions" body="Custom conversions let you track specific actions, like visits to a thank-you page or purchases over a certain value, without changing your website code." />
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  {["Name", "Dataset", "Rule", "Category", "Status", "Last received", ""].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <p className="font-semibold">{c.name}</p>
                      <p className="text-[11px] text-(--m-ink-3)">ID {c.id}</p>
                    </td>
                    <td className={TABLE.td}>{state?.meta.datasets[c.datasetId]?.name ?? c.datasetId}</td>
                    <td className={TABLE.td}>
                      <p>{c.baseEvent === "all_url_traffic" ? "All URL traffic" : c.baseEvent}</p>
                      {c.rules.map((r, i) => (
                        <p key={i} className="text-[11px] text-(--m-ink-3)">
                          {OP_LABEL[r.operator] ?? r.operator} {r.field !== "url" ? `${r.field} ` : ""}&quot;{r.value}&quot;
                        </p>
                      ))}
                    </td>
                    <td className={TABLE.td}>{c.category}</td>
                    <td className={TABLE.td}>
                      <MBadge tone={c.lastFiredAt ? "green" : "gray"}>{c.lastFiredAt ? "Active" : "No activity"}</MBadge>
                    </td>
                    <td className={TABLE.td}>{ago(c.lastFiredAt, state?.now ?? "")}</td>
                    <td className={TABLE.td}>
                      <MButton size="xs" variant="ghost" onClick={() => void run({ type: "meta.customConversion.delete", payload: { customConversionId: c.id, id: c.id } }, { success: "Custom conversion deleted" })}>
                        Delete
                      </MButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <MDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Create a custom conversion"
        width="max-w-xl"
        footer={
          <>
            <MButton onClick={() => setOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              disabled={!name.trim() || !ds}
              onClick={async () => {
                setError(null);
                const r = await run({ type: "meta.customConversion.create", payload: { accountId, datasetId: ds, name: name.trim(), description, baseEvent, rules, category, defaultValue: value } }, { quiet: true, success: "Custom conversion created" });
                if (r.ok) {
                  setOpen(false);
                  setName("");
                } else setError(r.error?.message ?? "Couldn't create custom conversion.");
              }}
            >
              Create
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          {error && <MBanner tone="error">{error}</MBanner>}
          <MField label="Name">
            <MTextInput value={name} debounceMs={0} maxLength={100} placeholder="Example: Purchases over $100" onCommit={setName} />
          </MField>
          <MField label="Description" optional>
            <MTextInput value={description} debounceMs={0} onCommit={setDescription} />
          </MField>
          <MField label="Data source">
            <MSelect value={ds} placeholder="Select a dataset" onChange={(e) => setDatasetId(e.target.value)} options={(data?.datasets ?? []).map((d) => ({ value: d.id, label: d.name }))} />
          </MField>
          <MField label="Conversion event" hint="All URL traffic uses page visits; a standard event lets you add parameter rules.">
            <MSelect value={baseEvent} onChange={(e) => setBaseEvent(e.target.value)} options={[{ value: "all_url_traffic", label: "All URL traffic" }, ...META_STANDARD_EVENTS.map((e) => ({ value: e, label: e }))]} />
          </MField>
          <MField label="Rules" hint="All rules must match.">
            <div className="space-y-2">
              {rules.map((r, i) => (
                <div key={i} className="flex gap-2">
                  <MSelect className="w-52" value={r.operator} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, operator: e.target.value, field: e.target.value.startsWith("url") ? "url" : x.field === "url" ? "value" : x.field } : x)))} options={CUSTOM_CONVERSION_RULE_OPERATORS.filter((o) => baseEvent !== "all_url_traffic" || o.startsWith("url")).map((o) => ({ value: o, label: OP_LABEL[o] ?? o }))} />
                  {!r.operator.startsWith("url") && <MInput className="w-28" value={r.field} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))} placeholder="value" />}
                  <MInput className="flex-1" value={r.value} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                  {rules.length > 1 && (
                    <button type="button" aria-label="Remove rule" onClick={() => setRules(rules.filter((_, j) => j !== i))} className="text-(--m-ink-3) hover:text-(--m-red)">
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))}
              <MButton size="sm" variant="link" icon={<Plus className="size-4" />} onClick={() => setRules([...rules, { operator: "url_contains", field: "url", value: "" }])}>
                Add rule
              </MButton>
            </div>
          </MField>
          <div className="grid grid-cols-2 gap-3">
            <MField label="Category" hint="Standard event the conversion optimizes as.">
              <MSelect value={category} onChange={(e) => setCategory(e.target.value)} options={META_STANDARD_EVENTS.map((e) => ({ value: e, label: e }))} />
            </MField>
            <MField label="Conversion value" optional>
              <MNumberInput value={value} prefix="$" min={0} onCommit={setValue} />
            </MField>
          </div>
        </div>
      </MDialog>
      <p className="text-[12px] text-(--m-ink-3)">Custom conversions can be used for optimization and reporting in this ad account. They take effect on events received after they&apos;re created.</p>
    </div>
  );
}
