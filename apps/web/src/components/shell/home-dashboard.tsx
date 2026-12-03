"use client";
// /home: the business overview across both simulated platforms, laid out like an ad platform's own
// business home: a side navigation, the ad accounts as a table, results as a table, then activity.

import { useMemo, useState } from "react";
import Link from "next/link";
import { GraduationCap, Info, LayoutGrid, Megaphone, Plus, Search, Settings } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { dateRange, derive, type AdAccount, type LogEntry, type Platform, type SimState } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/components/ui/cn";
import { AddFundsDialog } from "./add-funds";
import { platformTotals, reportableRows } from "./platform-totals";
import { accountStatusLabel, accountStatusTone, PLATFORM_LABEL } from "./balances";
import { collapseActivity, platformOf } from "./activity";
import { NotificationList } from "./notification-bell";
import { PLATFORM_HOME } from "./deep-link";
import { RANGES, rangeCaption, rangeDates, type Range } from "./ranges";
import { fmtCompact, fmtInt, fmtMoney, fmtMoney0, fmtPct, fmtRatio, fmtSimAgo, fmtSimDate, simDayNumber } from "./format";

export function campaignCount(state: SimState, platform: Platform): number {
  const c = (state[platform] as { campaigns?: Record<string, unknown> } | undefined)?.campaigns;
  return c && typeof c === "object" ? Object.keys(c).length : 0;
}

export function HomeDashboard() {
  const { state, query } = useSim();
  const [range, setRange] = useState<Range>("all");
  const [funding, setFunding] = useState<AdAccount | null>(null);

  const data = useMemo(() => {
    if (!state) return null;
    const { from, to } = rangeDates(state, range);
    const caption = rangeCaption(from, to);
    const per = (p: Platform) => {
      const m = platformTotals(state, p, from, to);
      return { m, d: derive(m) };
    };
    const byDay = new Map<string, { meta: number; google: number }>();
    for (const r of [...reportableRows(state, "meta", from, to), ...reportableRows(state, "google", from, to)]) {
      const b = byDay.get(r.date) ?? { meta: 0, google: 0 };
      b[r.platform] += r.metrics.spend ?? 0;
      byDay.set(r.date, b);
    }
    const days = dateRange(from, to).map((date) => ({ date, ...(byDay.get(date) ?? { meta: 0, google: 0 }) }));
    return { meta: per("meta"), google: per("google"), days, caption };
  }, [state, range]);

  if (!state || !data) {
    return (
      <div className="ps-surface flex flex-1 items-center justify-center py-24">
        <Spinner label="Loading workspace" />
      </div>
    );
  }

  const accounts = Object.values(state.accounts);
  const activity = collapseActivity(
    (query<LogEntry[]>("workspace.activity", { limit: 30 }) ?? []).filter((l) => l.type !== "notifications.markRead" && l.type !== "notifications.markAllRead"),
    state,
  ).slice(0, 12);
  const totalSpend = (data.meta.m.spend ?? 0) + (data.google.m.spend ?? 0);

  return (
    <main className="ps-surface flex-1">
      <div className="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-6 px-4 pb-16 pt-6 sm:px-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <BusinessNav />
        <div className="min-w-0">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="ps-display text-2xl">{state.name}</h1>
              <p className="ps-tnum mt-0.5 text-sm text-ps-ink-3">
                Business overview · Day {simDayNumber(state.startedAt, state.now)} · {fmtSimDate(state.now, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 lg:hidden">
              <ButtonLink href={PLATFORM_HOME.meta} size="sm" icon={<Megaphone className="size-4" aria-hidden="true" />}>
                Meta Ads
              </ButtonLink>
              <ButtonLink href={PLATFORM_HOME.google} size="sm" icon={<Search className="size-4" aria-hidden="true" />}>
                Google Ads
              </ButtonLink>
            </div>
          </header>

          {accounts.length === 0 ? (
            <EmptyState
              className="mt-6 bg-ps-card"
              title="No ad accounts yet"
              description="Pick a brand and some paper money. It takes under a minute."
              action={
                <ButtonLink href="/onboarding" variant="primary">
                  Set up workspace
                </ButtonLink>
              }
            />
          ) : (
            <div className="mt-5 grid gap-5">
              {state.settings.coaching && <NextStep state={state} totalSpend={totalSpend} />}

              <Panel id="h-accounts" title="Ad accounts" aside={<span className="ps-tnum text-sm text-ps-ink-3">{accounts.length}</span>}>
                <div className="overflow-x-auto">
                  <table className="ps-tnum w-full min-w-[40rem] text-sm">
                    <thead>
                      <tr className="border-b border-ps-rule text-left text-xs text-ps-ink-3">
                        <th scope="col" className="px-4 py-2 font-medium">Account</th>
                        <th scope="col" className="px-4 py-2 font-medium">Status</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Paper money</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Amount spent</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Spending limit</th>
                        <th scope="col" className="px-4 py-2"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ps-rule">
                      {accounts.map((a) => (
                        <tr key={a.id} className="hover:bg-ps-paper/60">
                          <td className="px-4 py-3">
                            <Link href={PLATFORM_HOME[a.platform]} className="ps-focus rounded font-semibold text-ps-ink hover:text-ps-primary hover:underline">
                              {a.name}
                            </Link>
                            <span className="block text-xs text-ps-ink-3">
                              {PLATFORM_LABEL[a.platform]} · {a.id}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={accountStatusTone(a)} dot>
                              {accountStatusLabel(a)}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold">{fmtMoney(a.balance)}</td>
                          <td className="px-4 py-3 text-right text-ps-ink-2">{fmtMoney(a.amountSpent)}</td>
                          <td className="px-4 py-3 text-right text-ps-ink-2">{a.spendCap !== null ? fmtMoney0(a.spendCap) : "None"}</td>
                          <td className="px-4 py-3 text-right">
                            <Button size="xs" variant="secondary" icon={<Plus className="size-3.5" aria-hidden="true" />} onClick={() => setFunding(a)}>
                              Add funds
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>

              <Panel
                id="h-perf"
                title="Results"
                aside={
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="ps-tnum text-sm text-ps-ink-3" aria-live="polite">
                      {data.caption}
                    </span>
                    <div role="radiogroup" aria-label="Date range" className="inline-flex flex-wrap rounded-md border border-ps-rule-strong bg-ps-card">
                      {RANGES.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          role="radio"
                          aria-checked={range === r.id}
                          onClick={() => setRange(r.id)}
                          className={cn(
                            "ps-focus border-r border-ps-rule px-2.5 py-1 text-[13px] font-medium last:border-r-0",
                            range === r.id ? "bg-ps-paper-2 text-ps-ink" : "text-ps-ink-2 hover:bg-ps-paper hover:text-ps-ink",
                          )}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>
                }
              >
                <ResultsTable rows={[{ platform: "meta" as const, r: data.meta, campaigns: campaignCount(state, "meta") }, { platform: "google" as const, r: data.google, campaigns: campaignCount(state, "google") }]} />
                <div className="border-t border-ps-rule p-4">
                  <SpendChart days={data.days} empty={totalSpend === 0} reportingDelay={state.settings.reportingDelay} />
                  {range !== "all" && range !== "today" && (
                    <p className="mt-2 text-xs text-ps-ink-3">Like Ads Manager and Google Ads, &quot;Last 7 days&quot; and &quot;Last 30 days&quot; end yesterday and don&apos;t include today.</p>
                  )}
                </div>
              </Panel>

              <div className="grid gap-5 xl:grid-cols-2 [&>*]:min-w-0">
                <Panel id="h-act" title="Recent activity">
                  {activity.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-ps-ink-2">Changes you make in either platform, and from the API, CLI or MCP, are listed here.</p>
                  ) : (
                    <ul className="divide-y divide-ps-rule">
                      {activity.map(({ entry: l, label, count }) => {
                        const plat = platformOf(l.type);
                        return (
                          <li key={l.seq} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                            <div className="min-w-0 flex-1">
                              <p className={cn("truncate", !l.ok && "text-ps-ink-2")}>
                                {label}
                                {count > 1 && <span className="text-ps-ink-3"> (×{count})</span>}
                                {!l.ok && <span className="text-ps-alert"> · failed</span>}
                              </p>
                              {!l.ok && l.error && <p className="truncate text-xs text-ps-ink-3">{l.error.message}</p>}
                            </div>
                            <span className="shrink-0 text-xs text-ps-ink-3">
                              {plat === "system" ? "" : `${PLATFORM_LABEL[plat]} · `}
                              {l.actor !== "user" ? `${l.actor.toUpperCase()} · ` : ""}
                              {fmtSimAgo(l.at, state.now)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Panel>
                <Panel id="h-ntf" title="Notifications" sectionId="notifications">
                  <NotificationList items={state.notifications.slice(0, 20)} now={state.now} />
                </Panel>
              </div>
            </div>
          )}
        </div>
      </div>
      <AddFundsDialog account={funding} open={!!funding} onClose={() => setFunding(null)} />
    </main>
  );
}

/** Business Suite-style left navigation for Paperbid's own pages. */
export function BusinessNav({ active = "/home" }: { active?: string }) {
  const items = [
    { href: "/home", label: "Overview", icon: LayoutGrid },
    { href: PLATFORM_HOME.meta, label: "Meta Ads Manager", icon: Megaphone },
    { href: PLATFORM_HOME.google, label: "Google Ads", icon: Search },
    { href: "/learn", label: "Scenarios", icon: GraduationCap },
    { href: "/settings", label: "Settings", icon: Settings },
  ];
  return (
    <nav aria-label="Business" className="hidden lg:block">
      <ul className="sticky top-14 grid gap-0.5">
        {items.map(({ href, label, icon: Icon }) => {
          const current = href === active;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "ps-focus flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm",
                  current ? "bg-ps-paper-2 font-semibold text-ps-ink" : "text-ps-ink-2 hover:bg-ps-paper-2 hover:text-ps-ink",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Panel({ id, title, aside, sectionId, children }: { id: string; title: string; aside?: React.ReactNode; sectionId?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} id={sectionId} className="relative scroll-mt-16 overflow-hidden rounded-lg border border-ps-rule bg-ps-card shadow-[0_1px_2px_rgb(29_33_41/0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ps-rule px-4 py-3">
        <h2 id={id} className="text-[15px] font-semibold">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function ResultsTable({ rows }: { rows: { platform: Platform; r: { m: Record<string, number>; d: ReturnType<typeof derive> }; campaigns: number }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="ps-tnum w-full min-w-[46rem] text-sm">
        <thead>
          <tr className="border-b border-ps-rule text-right text-xs text-ps-ink-3">
            <th scope="col" className="px-4 py-2 text-left font-medium">Platform</th>
            <th scope="col" className="px-3 py-2 font-medium">Amount spent</th>
            <th scope="col" className="px-3 py-2 font-medium">Impressions</th>
            <th scope="col" className="px-3 py-2 font-medium">Clicks</th>
            <th scope="col" className="px-3 py-2 font-medium">CTR</th>
            <th scope="col" className="px-3 py-2 font-medium">CPC</th>
            <th scope="col" className="px-3 py-2 font-medium">Results</th>
            <th scope="col" className="px-3 py-2 font-medium">Cost per result</th>
            <th scope="col" className="px-4 py-2 font-medium">ROAS</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ps-rule text-right">
          {rows.map(({ platform, r: { m, d }, campaigns }) => (
            <tr key={platform}>
              <th scope="row" className="px-4 py-3 text-left font-normal">
                <Link href={PLATFORM_HOME[platform]} className="ps-focus rounded font-semibold text-ps-ink hover:text-ps-primary hover:underline">
                  {PLATFORM_LABEL[platform]} (simulated)
                </Link>
                <span className="block text-xs text-ps-ink-3">
                  {campaigns} campaign{campaigns === 1 ? "" : "s"}
                </span>
              </th>
              <td className="px-3 py-3 font-semibold">{fmtMoney(m.spend ?? 0)}</td>
              <td className="px-3 py-3">{fmtCompact(m.impressions ?? 0)}</td>
              <td className="px-3 py-3">{fmtInt(m.clicks ?? 0)}</td>
              <td className="px-3 py-3">{fmtPct(d.ctr)}</td>
              <td className="px-3 py-3">{fmtMoney(d.cpc)}</td>
              <td className="px-3 py-3">{fmtInt(m.conversions ?? 0)}</td>
              <td className="px-3 py-3">{fmtMoney(d.cpa)}</td>
              <td className="px-4 py-3">{fmtRatio(d.roas)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SpendChart({ days, empty, reportingDelay }: { days: Array<{ date: string; meta: number; google: number }>; empty: boolean; reportingDelay: boolean }) {
  if (empty)
    return (
      <p className="text-sm text-ps-ink-2">
        No spend in this range yet. Launch a campaign, then fast-forward from the clock in the top bar.
        {reportingDelay && " Results can take a few hours to show up, like on the real platforms."}
      </p>
    );
  return (
    <figure>
      <figcaption className="mb-2 flex flex-wrap items-center gap-4 text-sm">
        <span className="font-semibold">Daily spend</span>
        <span className="inline-flex items-center gap-1.5 text-ps-ink-2">
          <span aria-hidden="true" className="size-2.5 rounded-sm bg-[var(--ps-focus)]" /> Meta Ads
        </span>
        <span className="inline-flex items-center gap-1.5 text-ps-ink-2">
          <span aria-hidden="true" className="size-2.5 rounded-sm bg-[var(--ps-money)]" /> Google Ads
        </span>
      </figcaption>
      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={days} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--ps-rule)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(d: string) => fmtSimDate(`${d}T00:00:00.000Z`, { month: "short", day: "numeric" })}
              tick={{ fill: "var(--ps-ink-3)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis tickFormatter={(v: number) => fmtMoney0(v)} tick={{ fill: "var(--ps-ink-3)", fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
            <ChartTooltip
              contentStyle={{ background: "var(--ps-card)", border: "1px solid var(--ps-rule)", borderRadius: 8, color: "var(--ps-ink)", fontSize: 13 }}
              labelFormatter={(d) => fmtSimDate(`${String(d)}T00:00:00.000Z`, { weekday: "short", month: "short", day: "numeric" })}
              formatter={(v, name) => [fmtMoney(Number(v)), name === "meta" ? "Meta Ads" : "Google Ads"]}
            />
            <Area type="monotone" dataKey="meta" stackId="1" stroke="var(--ps-focus)" fill="var(--ps-focus)" fillOpacity={0.18} strokeWidth={2} />
            <Area type="monotone" dataKey="google" stackId="1" stroke="var(--ps-money)" fill="var(--ps-money)" fillOpacity={0.18} strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** "What to try next": one concrete suggestion based on where the learner is. */
function NextStep({ state, totalSpend }: { state: SimState; totalSpend: number }) {
  const meta = campaignCount(state, "meta");
  const google = campaignCount(state, "google");
  const accounts = Object.values(state.accounts);
  const broke = accounts.find((a) => a.status === "unsettled" || a.balance < 50);
  const days = simDayNumber(state.startedAt, state.now);

  let tip: { title: string; body: string; href?: string; cta?: string };
  if (broke)
    tip = {
      title: `${broke.name} is almost out of paper money`,
      body: "At $0 the platform stops delivering and the account becomes unsettled. Add funds from the top bar to keep campaigns running.",
    };
  else if (meta === 0 && google === 0)
    tip = {
      title: "Launch your first campaign",
      body: "Start in Meta Ads with a Sales or Leads campaign: one ad set, broad targeting, two or three ads. Keep the budget modest so the learning phase has room to work.",
      href: PLATFORM_HOME.meta,
      cta: "Open Meta Ads",
    };
  else if (google === 0)
    tip = {
      title: "Now try search intent",
      body: "Google Search reaches people already looking for what you sell. Build a Search campaign with a tight set of phrase and exact match keywords.",
      href: PLATFORM_HOME.google,
      cta: "Open Google Ads",
    };
  else if (meta === 0)
    tip = {
      title: "Add a Meta campaign to compare",
      body: "Meta finds demand rather than capturing it. Running both shows how prospecting and search behave differently on the same budget.",
      href: PLATFORM_HOME.meta,
      cta: "Open Meta Ads",
    };
  else if (totalSpend === 0)
    tip = {
      title: "Let time pass",
      body: "New ads go through review before they deliver. Fast-forward a day from the clock in the top bar, then check whether your ads were approved.",
    };
  else if (days < 8)
    tip = {
      title: "Resist the urge to tweak",
      body: "Campaigns need about 50 conversions in a week to exit the learning phase. Big edits restart it. Fast-forward a week before judging results.",
    };
  else if (state.settings.chaosLevel === 0)
    tip = {
      title: "Turn realism back on",
      body: "Chaos is off, so nothing ever goes wrong. Real platforms have review backlogs, delayed reporting and flaky saves. Set chaos to Realistic in Settings.",
      href: "/settings#simulation",
      cta: "Open Settings",
    };
  else
    tip = {
      title: "Test yourself with a scenario",
      body: "Scenarios give you a brief, a budget and a goal, then grade your decisions. A good next step once you're comfortable in both platforms.",
      href: "/learn",
      cta: "Browse scenarios",
    };

  return (
    <aside aria-label="Suggested next step" className="flex flex-col gap-3 rounded-lg border border-ps-rule bg-ps-card px-4 py-3 shadow-[0_1px_2px_rgb(29_33_41/0.06)] sm:flex-row sm:items-center">
      <Info className="size-5 shrink-0 text-ps-primary" aria-hidden="true" />
      <div className="flex-1">
        <p className="text-sm font-semibold">{tip.title}</p>
        <p className="text-sm text-ps-ink-2">{tip.body}</p>
      </div>
      {tip.href && tip.cta && (
        <ButtonLink href={tip.href} variant="secondary" size="sm">
          {tip.cta}
        </ButtonLink>
      )}
    </aside>
  );
}
