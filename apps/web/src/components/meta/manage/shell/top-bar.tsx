"use client";
// Ads Manager top bar: surface label, ad account switcher, search, notifications, help.
// OWNER: meta ui-manage. The label "Meta Ads (simulated)" is required on every Meta page.

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { Bell, Check, ChevronDown, Search } from "lucide-react";
import type { SimState } from "@paperbid/engine";
import { useSim, useSimSelector } from "@/lib/sim/provider";
import { metaHref, useMetaAccountIds } from "@/lib/meta/manage/account";
import { actParam } from "@/lib/meta/manage/engine";
import { cn } from "@/components/ui/cn";
import { PaperbidGlyph } from "@/components/shell/mark";
import { MMenu, MMenuItem, MMenuLabel, MMenuSep, MStatusDot } from "../ui";
import { fmtSimAgo } from "@/components/shell/format";

const STATUS_LABEL: Record<string, { label: string; tone: "green" | "red" | "yellow" | "gray" }> = {
  active: { label: "Active", tone: "green" },
  unsettled: { label: "Unsettled", tone: "red" },
  disabled: { label: "Disabled", tone: "red" },
  pending_review: { label: "Pending review", tone: "yellow" },
  closed: { label: "Closed", tone: "gray" },
};

function AccountSwitcher({ accountId }: { accountId: string | null }) {
  const ids = useMetaAccountIds();
  const accounts = useSimSelector((s) => ids.map((id) => s.accounts[id]!).filter(Boolean)) ?? [];
  const router = useRouter();
  const pathname = usePathname() ?? "/meta/adsmanager/manage/campaigns";
  const current = accounts.find((a) => a.id === accountId);
  const [q, setQ] = useState("");
  if (!current) return null;
  const list = accounts.filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()) || a.id.includes(q));
  return (
    <MMenu
      className="min-w-0"
      label="Ad accounts"
      width={320}
      trigger={(p) => (
        <button
          type="button"
          aria-expanded={p["aria-expanded"]}
          aria-haspopup="menu"
          onClick={p.toggle}
          className="m-focus flex max-w-[260px] min-w-0 items-center gap-2 rounded-md border border-(--m-rule) bg-(--m-card) px-2 py-1 text-left hover:bg-(--m-hover)"
        >
          <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded bg-(--m-blue-soft) text-[11px] font-bold text-(--m-blue)">
            {current.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold leading-tight">{current.name}</span>
            <span className="block truncate text-[11px] leading-tight text-(--m-ink-3)">({actParam(current.id)})</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-(--m-ink-3)" aria-hidden="true" />
        </button>
      )}
    >
      {(close) => (
        <div>
          <div className="px-3 pt-1 pb-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search ad accounts"
              aria-label="Search ad accounts"
              className="m-focus h-8 w-full rounded-md border border-(--m-rule) bg-(--m-card) px-2 text-[13px]"
            />
          </div>
          <MMenuLabel>Ad accounts</MMenuLabel>
          {list.map((a) => {
            const st = STATUS_LABEL[a.status] ?? STATUS_LABEL.active!;
            return (
              <MMenuItem
                key={a.id}
                selected={a.id === accountId}
                icon={a.id === accountId ? <Check className="size-4" /> : <span className="inline-block size-4" />}
                hint={
                  <span className="inline-flex items-center gap-1.5">
                    Ad account ID: {actParam(a.id)} · <MStatusDot tone={st.tone} /> {st.label}
                  </span>
                }
                onSelect={() => {
                  close();
                  const base = pathname.startsWith("/meta/adsmanager/manage") ? "/meta/adsmanager/manage/campaigns" : pathname;
                  router.push(metaHref(base, a.id));
                }}
              >
                {a.name}
              </MMenuItem>
            );
          })}
          <MMenuSep />
          <Link href="/onboarding" onClick={close} className="m-focus block px-3 py-2 text-[13px] font-semibold text-(--m-blue) hover:bg-(--m-hover)">
            Create an ad account
          </Link>
        </div>
      )}
    </MMenu>
  );
}

interface Hit {
  level: "campaign" | "adset" | "ad";
  id: string;
  name: string;
}

function searchEntities(state: SimState, accountId: string, q: string): Hit[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const out: Hit[] = [];
  const push = (level: Hit["level"], e: { id: string; name: string; accountId: string; status: string; draft: { changes: { name?: string } } | null }) => {
    const name = e.draft?.changes.name ?? e.name;
    if (e.accountId === accountId && e.status !== "DELETED" && (name.toLowerCase().includes(s) || e.id === s)) out.push({ level, id: e.id, name });
  };
  for (const c of Object.values(state.meta.campaigns)) push("campaign", c);
  for (const a of Object.values(state.meta.adSets)) push("adset", a);
  for (const a of Object.values(state.meta.ads)) push("ad", a);
  return out.slice(0, 12);
}

const TAB = { campaign: "campaigns", adset: "adsets", ad: "ads" } as const;
const PARAM = { campaign: "selected_campaign_ids", adset: "selected_adset_ids", ad: "selected_ad_ids" } as const;
const LEVEL_LABEL = { campaign: "Campaign", adset: "Ad set", ad: "Ad" } as const;

function GlobalSearch({ accountId }: { accountId: string | null }) {
  const { state } = useSim();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => (state && accountId ? searchEntities(state, accountId, q) : []), [state, accountId, q]);
  return (
    <div className="relative hidden w-72 lg:block">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-(--m-ink-3)" aria-hidden="true" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search campaigns, ad sets and ads"
        aria-label="Search campaigns, ad sets and ads"
        className="m-focus h-8 w-full rounded-full border border-transparent bg-(--m-hover) pr-3 pl-8 text-[13px] placeholder:text-(--m-ink-3) focus:border-(--m-blue) focus:bg-(--m-card)"
      />
      {open && q && (
        <div className="absolute top-full left-0 z-[700] mt-1 w-full overflow-hidden rounded-lg border border-(--m-rule) bg-(--m-card) py-1 shadow-(--m-shadow)">
          {hits.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-(--m-ink-3)">No results for &ldquo;{q}&rdquo;</p>
          ) : (
            hits.map((h) => (
              <button
                key={h.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  setQ("");
                  router.push(metaHref(`/meta/adsmanager/manage/${TAB[h.level]}`, accountId, { [PARAM[h.level]]: h.id }));
                }}
                className="m-focus flex w-full flex-col items-start px-3 py-1.5 text-left hover:bg-(--m-hover)"
              >
                <span className="truncate text-[13px] font-semibold">{h.name}</span>
                <span className="text-[11px] text-(--m-ink-3)">
                  {LEVEL_LABEL[h.level]} · ID {h.id}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function BellMenu({ accountId }: { accountId: string | null }) {
  const { state, dispatch } = useSim();
  if (!state) return null;
  const items = state.notifications.filter((n) => n.platform === "meta" && (!n.accountId || n.accountId === accountId)).slice(0, 8);
  const unread = items.filter((n) => !n.read).length;
  return (
    <MMenu
      label="Notifications"
      align="end"
      width={360}
      trigger={(p) => (
        <button
          type="button"
          aria-expanded={p["aria-expanded"]}
          aria-haspopup="menu"
          onClick={p.toggle}
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          className="m-focus relative grid size-8 place-items-center rounded-full bg-(--m-hover) text-(--m-ink-2) hover:text-(--m-ink)"
        >
          <Bell className="size-4" aria-hidden="true" />
          {unread > 0 && <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-(--m-red) px-1 text-center text-[10px] leading-4 font-bold text-white">{unread}</span>}
        </button>
      )}
    >
      {(close) => (
        <div>
          <div className="flex items-center justify-between px-3 py-1.5">
            <span className="text-[15px] font-bold">Notifications</span>
            {unread > 0 && (
              <button type="button" onClick={() => void dispatch({ type: "notifications.markRead", payload: { ids: items.map((n) => n.id) } })} className="m-focus rounded text-[12px] font-semibold text-(--m-blue) hover:underline">
                Mark all as read
              </button>
            )}
          </div>
          {items.length === 0 && <p className="px-3 py-4 text-[13px] text-(--m-ink-3)">No notifications yet. You&apos;ll be notified about ad reviews, learning, budgets and billing.</p>}
          {items.map((n) => (
            <Link
              key={n.id}
              href={notificationLink(n, accountId)}
              onClick={() => {
                close();
                if (!n.read) void dispatch({ type: "notifications.markRead", payload: { ids: [n.id] } });
              }}
              className={cn("m-focus flex gap-2 px-3 py-2 hover:bg-(--m-hover)", !n.read && "bg-(--m-blue-soft)/40")}
            >
              <MStatusDot tone={n.severity === "error" ? "red" : n.severity === "warning" ? "yellow" : n.severity === "success" ? "green" : "blue"} className="mt-1.5" />
              <span className="min-w-0">
                <span className={cn("block text-[13px]", !n.read && "font-semibold")}>{n.title}</span>
                {n.body && <span className="line-clamp-2 block text-[12px] text-(--m-ink-2)">{n.body}</span>}
                <span className="block text-[11px] text-(--m-ink-3)">{fmtSimAgo(n.at, state.now)}</span>
              </span>
            </Link>
          ))}
          <MMenuSep />
          <Link href={metaHref("/meta/notifications", accountId)} onClick={close} className="m-focus block px-3 py-1.5 text-center text-[13px] font-semibold text-(--m-blue) hover:bg-(--m-hover)">
            See all
          </Link>
        </div>
      )}
    </MMenu>
  );
}

/** Deep link for a Meta notification inside the simulated Ads Manager. */
export function notificationLink(n: { ref?: { kind: string; id: string }; accountId?: string }, fallbackAccount: string | null): string {
  const acct = n.accountId ?? fallbackAccount;
  const kind = n.ref?.kind;
  if (kind === "campaign") return metaHref("/meta/adsmanager/manage/campaigns", acct, { selected_campaign_ids: n.ref!.id });
  if (kind === "adset" || kind === "ad_set") return metaHref("/meta/adsmanager/manage/adsets", acct, { selected_adset_ids: n.ref!.id });
  if (kind === "ad") return metaHref("/meta/adsmanager/manage/ads", acct, { selected_ad_ids: n.ref!.id });
  if (kind === "account" || kind === "billing" || kind === "payment") return metaHref("/meta/billing_hub/payment_activity", acct);
  if (kind === "audience") return metaHref("/meta/adsmanager/audiences", acct);
  if (kind === "dataset") return metaHref(`/meta/events_manager/datasets/${n.ref!.id}/overview`, acct);
  if (kind === "experiment") return metaHref(`/meta/experiments/${n.ref!.id}`, acct);
  if (kind === "rule") return metaHref("/meta/adsmanager/rules", acct);
  if (kind === "recommendation") return metaHref("/meta/adsmanager/opportunities", acct);
  return metaHref("/meta/notifications", acct);
}

export function TopBar({ accountId }: { accountId: string | null }) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b sm:gap-3 border-(--m-rule) bg-(--m-card) px-3">
      <Link href={metaHref("/meta/adsmanager/manage/campaigns", accountId)} className="m-focus flex shrink-0 items-center gap-2 rounded">
        {/* Paperbid's own mark; the product title is "Meta Ads (simulated)", Ads Manager is the section. */}
        <PaperbidGlyph size={24} className="shrink-0" />
        <span className="hidden leading-tight sm:block">
          <span className="block text-[14px] font-semibold">Meta Ads (simulated)</span>
          <span className="block text-[11px] text-(--m-ink-3)">Ads Manager</span>
        </span>
        <span className="max-w-[72px] text-[11px] font-semibold leading-tight text-(--m-ink-2) sm:hidden">Meta Ads (simulated)</span>
      </Link>
      <span aria-hidden="true" className="hidden h-6 w-px bg-(--m-rule) sm:block" />
      <AccountSwitcher accountId={accountId} />
      <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
        <GlobalSearch accountId={accountId} />
        <BellMenu accountId={accountId} />
        <span aria-label="You" title="You (simulated user, full control)" className="grid size-8 place-items-center rounded-full bg-(--m-blue-soft) text-[12px] font-bold text-(--m-blue)">
          You
        </span>
      </div>
    </header>
  );
}
