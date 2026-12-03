"use client";
// Google Ads (simulated) navigation shell: top bar (menu, product label, account picker, search, refresh, appearance,
// help, notifications, profile), the left page menu (Create + Campaigns / Goals / Tools / Billing / Admin icon rail with
// the section's page list) and account-level banners. Mirrors the current Google Ads design
// (https://support.google.com/google-ads/answer/14846754, https://support.google.com/google-ads/answer/13359357; verified 2026-11).
// Visual identity is Paperbid's own: no Google logos or marks. OWNER: google ui-manage.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CreditCard,
  Megaphone,
  Menu as MenuIcon,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Trophy,
  Wrench,
} from "lucide-react";
import { cn } from "@/components/ui/cn";
import { PaperbidGlyph } from "@/components/shell/mark";
import { Popover } from "@/components/ui/popover";
import { fmtSimAgo } from "@/components/shell/format";
import { useSim } from "@/lib/sim/provider";
import { useDisplayZone } from "@/lib/sim/display-zone-hook";
import { wallDate } from "@/lib/sim/display-zone.ts";
import { activeBanners, spec } from "./engine";
import { GoogleTheme, useAppearance, type Appearance } from "./theme";
import { digits, useGoogleScope, type GoogleScope } from "./scope";
import { Menu, Notice, StatusDot, gFocus, GLinkButton } from "./ui";
import { triggerRefresh } from "./refresh";
import { usePref } from "./prefs";
import { googleNotifications } from "./notifications";

const SECTION_ICON: Record<string, typeof Megaphone> = { campaigns: Megaphone, goals: Trophy, tools: Wrench, billing: CreditCard, admin: Settings };
const SECTION_LABEL: Record<string, string> = { campaigns: "Campaigns", goals: "Goals", tools: "Tools", billing: "Billing", admin: "Admin" };

/** Which left-nav section a path belongs to. */
export function sectionOf(pathname: string): string {
  const exact = spec.GOOGLE_ROUTES.find((r) => r.path === pathname);
  const sec = exact?.nav[0] ?? spec.GOOGLE_ROUTES.filter((r) => pathname.startsWith(r.path + "/") && r.nav.length).sort((a, b) => b.path.length - a.path.length)[0]?.nav[0];
  const map: Record<string, string> = { Campaigns: "campaigns", Goals: "goals", Tools: "tools", Billing: "billing", Admin: "admin" };
  return (sec && map[sec]) || "campaigns";
}

/**
 * Construction flows (new campaign / ad group / asset group) are focused full-page flows in Google Ads:
 * only the wizard's own step list and an exit (X) are shown, not the page menu.
 */
export const FOCUSED_FLOW = /^\/google\/aw\/(campaigns|adgroups|assetgroups)\/new(\/|$)/;

export function GoogleAdsShell({ children }: { children: ReactNode }) {
  const scope = useGoogleScope();
  useDisplayZone(scope.customerId); // timestamps render in the account time zone
  const [navOpen, setNavOpen] = usePref<boolean>("navOpen", true);
  const focused = FOCUSED_FLOW.test(usePathname() ?? "");
  return (
    <GoogleTheme>
      <TopBar scope={scope} onToggleNav={() => setNavOpen(!navOpen)} />
      <div className="flex min-h-0 flex-1">
        {!focused && <LeftNav scope={scope} expanded={navOpen} />}
        <main id="google-main" className="min-w-0 flex-1 overflow-x-hidden">
          <AccountBanners scope={scope} />
          {scope.state && scope.accounts.length === 0 ? <NoAccount /> : children}
        </main>
      </div>
    </GoogleTheme>
  );
}

// ---------------------------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------------------------

function TopBar({ scope, onToggleNav }: { scope: GoogleScope; onToggleNav: () => void }) {
  return (
    <header className="relative z-[600] flex h-14 items-center gap-1 border-b border-(--g-border) bg-(--g-surface) px-2 sm:gap-2 sm:px-3">
      <button type="button" aria-label="Main menu" onClick={onToggleNav} className={cn("inline-flex size-10 items-center justify-center rounded-full text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
        <MenuIcon className="size-5" aria-hidden="true" />
      </button>
      <Link href={scope.href("/google/aw/overview", { campaignId: null, adGroupId: null })} className={cn("flex items-center gap-2 rounded pr-2", gFocus)}>
        {/* Paperbid's own mark, then the product name as plain text (no logo-style wordmark). */}
        <PaperbidGlyph size={24} className="shrink-0" />
        <span className="hidden text-sm leading-tight font-medium text-(--g-text) md:block">
          Google Ads <span className="font-normal text-(--g-text-2)">(simulated)</span>
        </span>
        {/* Phones: keep the required "(simulated)" label visible in compact form. */}
        <span className="text-[13px] leading-tight whitespace-nowrap text-(--g-text-2) md:hidden">
          Ads <span className="text-[11px] text-(--g-text-3)">(simulated)</span>
        </span>
      </Link>
      <span aria-hidden="true" className="mx-1 hidden h-7 w-px bg-(--g-border) md:block" />
      {/* min-w-0 lets the account name truncate instead of pushing the icons off a 375px screen. */}
      <div className="min-w-0 shrink">
        <AccountPicker scope={scope} />
      </div>
      <div className="mx-auto hidden min-w-0 max-w-xl flex-1 lg:block">
        <GlobalSearch scope={scope} />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-0.5 lg:ml-0">
        <button type="button" aria-label="Refresh" title="Refresh" onClick={triggerRefresh} className={cn("inline-flex size-10 items-center justify-center rounded-full text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
          <RefreshCw className="size-[18px]" aria-hidden="true" />
        </button>
        {/* Hidden on phones so the bar fits at 375px. */}
        <span className="hidden sm:contents">
          <AppearanceMenu />
          <HelpMenu />
        </span>
        <GoogleBell scope={scope} />
        <ProfileMenu />
      </div>
    </header>
  );
}

function AccountPicker({ scope }: { scope: GoogleScope }) {
  const router = useRouter();
  const pathname = usePathname() ?? "/google/aw/overview";
  const a = scope.account;
  if (!a) return null;
  return (
    <Menu
      label="Accounts"
      width="w-80"
      header={<p className="px-4 pb-1 pt-2 text-xs font-medium text-(--g-text-2)">Google Ads accounts</p>}
      items={scope.accounts.map((acc) => ({
        label: (
          <span className="flex items-center justify-between gap-3">
            <span className="truncate">{acc.name}</span>
            <span className="shrink-0 tabular-nums text-xs text-(--g-text-2)">{acc.id}</span>
          </span>
        ),
        checked: acc.id === a.id,
        hint: acc.status !== "active" ? (acc.status === "unsettled" ? "Account not active: billing problem" : `Status: ${acc.status}`) : undefined,
        onSelect: () => router.push(`${pathname}?ocid=${digits(acc.id)}`),
      }))}
      trigger={(p) => (
        <button type="button" {...p} className={cn("flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-(--g-hover)", gFocus)}>
          <span className="min-w-0">
            <span className="block max-w-[7.5rem] truncate text-sm sm:max-w-[11rem] font-medium leading-tight text-(--g-text)">{a.name}</span>
            <span className="block text-xs tabular-nums leading-tight text-(--g-text-2)">{a.id}</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-(--g-text-2)" aria-hidden="true" />
        </button>
      )}
    />
  );
}

interface SearchHit {
  label: string;
  hint: string;
  href: string;
}

function GlobalSearch({ scope }: { scope: GoogleScope }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const hits = useMemo<SearchHit[]>(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const out: SearchHit[] = [];
    for (const r of spec.GOOGLE_ROUTES) {
      if (!r.nav.length || r.path.endsWith("/new") || r.path.includes("/merchant")) continue;
      if (r.title.toLowerCase().includes(t) || r.nav.join(" ").toLowerCase().includes(t)) out.push({ label: r.title, hint: r.nav.join(" › "), href: scope.href(r.path) });
    }
    const s = scope.state;
    if (s && scope.customerId) {
      for (const c of Object.values(s.google.campaigns))
        if (c.customerId === scope.customerId && c.status !== "REMOVED" && c.name.toLowerCase().includes(t))
          out.push({ label: c.name, hint: `Campaign · ${spec.CAMPAIGN_TYPE_LABEL[c.type]}`, href: scope.href("/google/aw/adgroups", { campaignId: c.id, adGroupId: null }) });
      for (const g of Object.values(s.google.adGroups))
        if (g.customerId === scope.customerId && g.status !== "REMOVED" && g.name.toLowerCase().includes(t))
          out.push({ label: g.name, hint: `Ad group · ${s.google.campaigns[g.campaignId]?.name ?? ""}`, href: scope.href("/google/aw/ads", { campaignId: g.campaignId, adGroupId: g.id }) });
    }
    return out.slice(0, 12);
  }, [q, scope]);
  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-(--g-text-2)" aria-hidden="true" />
      <input
        type="search"
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls="g-search-results"
        aria-label="Search for a page or campaign"
        placeholder="Search for a page or campaign"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) {
            router.push(hits[0].href);
            setOpen(false);
            setQ("");
          }
          if (e.key === "Escape") setOpen(false);
        }}
        className="h-10 w-full rounded-lg bg-(--g-surface-2) pl-10 pr-3 text-sm text-(--g-text) placeholder:text-(--g-text-2) focus:bg-(--g-surface) focus:outline-none focus:ring-2 focus:ring-(--g-primary)"
      />
      {open && hits.length > 0 && (
        <ul id="g-search-results" role="listbox" className="absolute inset-x-0 top-full z-[800] mt-1 max-h-96 overflow-y-auto rounded-lg border border-(--g-border) bg-(--g-surface) py-1 shadow-(--g-shadow)">
          {hits.map((h) => (
            <li key={h.href + h.label} role="option" aria-selected={false}>
              <Link
                href={h.href}
                onClick={() => {
                  setOpen(false);
                  setQ("");
                }}
                className={cn("block px-4 py-2 hover:bg-(--g-hover)", gFocus)}
              >
                <span className="block text-sm text-(--g-text)">{h.label}</span>
                <span className="block text-xs text-(--g-text-2)">{h.hint}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AppearanceMenu() {
  const [appearance, setAppearance, dark] = useAppearance();
  const opts: Array<{ id: Appearance; label: string; icon: ReactNode }> = [
    { id: "LIGHT", label: "Light", icon: <Sun className="size-4" /> },
    { id: "DARK", label: "Dark", icon: <Moon className="size-4" /> },
    { id: "DEVICE", label: "Device default", icon: <Monitor className="size-4" /> },
  ];
  return (
    <Menu
      label="Appearance"
      align="end"
      width="w-56"
      header={<p className="px-4 pb-1 pt-2 text-xs font-medium text-(--g-text-2)">Appearance</p>}
      items={opts.map((o) => ({ label: o.label, icon: o.icon, hint: appearance === o.id ? "Selected" : undefined, onSelect: () => setAppearance(o.id) }))}
      trigger={(p) => (
        <button type="button" {...p} aria-label="Appearance" title="Appearance" className={cn("inline-flex size-10 items-center justify-center rounded-full text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
          {dark ? <Moon className="size-[18px]" aria-hidden="true" /> : <Sun className="size-[18px]" aria-hidden="true" />}
        </button>
      )}
    />
  );
}

const HELP_LINKS = [
  { label: "Navigate your Google Ads account", href: "https://support.google.com/google-ads/answer/13359357" },
  { label: "About campaign status", href: "https://support.google.com/google-ads/answer/2404248" },
  { label: "About the search terms report", href: "https://support.google.com/google-ads/answer/2472708" },
  { label: "About optimization score", href: "https://support.google.com/google-ads/answer/9061546" },
  { label: "About data freshness", href: "https://support.google.com/google-ads/answer/2544985" },
];

function HelpMenu() {
  return (
    <Menu
      label="Help"
      align="end"
      width="w-80"
      header={<p className="px-4 pb-1 pt-2 text-xs text-(--g-text-2)">Opens the real Google Ads Help Center. Paperbid is a simulator and isn&apos;t affiliated with Google.</p>}
      items={HELP_LINKS.map((l) => ({ label: l.label, onSelect: () => window.open(l.href, "_blank", "noopener,noreferrer") }))}
      trigger={(p) => (
        <button type="button" {...p} aria-label="Help" title="Help" className={cn("inline-flex size-10 items-center justify-center rounded-full text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
          <CircleHelp className="size-[18px]" aria-hidden="true" />
        </button>
      )}
    />
  );
}

function GoogleBell({ scope }: { scope: GoogleScope }) {
  const { dispatch } = useSim();
  const s = scope.state;
  const [seen, setSeen] = usePref<string[]>("seenAlerts", []);
  const items = s && scope.customerId ? googleNotifications(s, scope.customerId, seen) : [];
  const unread = items.filter((i) => !i.read).length;
  return (
    <Popover
      label="Notifications"
      align="end"
      panelClassName="w-96 !rounded-lg !border-(--g-border) !bg-(--g-surface) !text-(--g-text)"
      trigger={(p) => (
        <button type="button" {...p} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={cn("relative inline-flex size-10 items-center justify-center rounded-full text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
          <Bell className="size-[18px]" aria-hidden="true" />
          {unread > 0 && <span className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-(--g-red) px-1 text-center text-[10px] font-bold leading-4 text-white">{unread > 9 ? "9+" : unread}</span>}
        </button>
      )}
    >
      {(close) => (
        <div className="flex max-h-[70vh] flex-col">
          <div className="flex items-center justify-between border-b border-(--g-border) px-4 py-3">
            <p className="font-medium">Notifications</p>
            {unread > 0 && (
              <button type="button" className={cn("rounded text-sm font-medium text-(--g-primary) hover:underline", gFocus)} onClick={() => {
                  setSeen([...new Set([...seen, ...items.flatMap((i) => (i.alertId ? [i.alertId] : []))])]);
                  void dispatch({ type: "notifications.markRead", payload: { ids: items.flatMap((i) => (i.notificationId && !i.read ? [i.notificationId] : [])) }, actor: "user" });
                }}
              >
                Mark all as read
              </button>
            )}
          </div>
          <ul className="divide-y divide-(--g-border) overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-(--g-text-2)">You have no notifications.</li>}
            {items.slice(0, 8).map((n) => (
              <li key={n.id}>
                <Link href={scope.href(n.href)} onClick={close} className={cn("flex gap-3 px-4 py-3 hover:bg-(--g-hover)", gFocus)}>
                  <StatusDot tone={n.tone} className={cn("mt-1.5", n.read && "opacity-40")} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", n.read ? "text-(--g-text-2)" : "font-medium")}>{n.title}</span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-[13px] text-(--g-text-2)">{n.body}</span>}
                    <span className="mt-1 block text-xs text-(--g-text-3)">{s ? fmtSimAgo(n.at, s.now) : ""}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-t border-(--g-border) px-4 py-2 text-right">
            <Link href={scope.href("/google/aw/notifications")} onClick={close} className={cn("rounded text-sm font-medium text-(--g-primary) hover:underline", gFocus)}>
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}

function ProfileMenu() {
  return (
    <Menu
      label="Account menu"
      align="end"
      width="w-64"
      header={
        <div className="border-b border-(--g-border) px-4 pb-3 pt-2">
          <p className="text-sm font-medium">You</p>
          <p className="text-xs text-(--g-text-2)">{spec.SIM_USER.email}</p>
        </div>
      }
      items={[
        { label: "Paperbid settings", href: "/settings" },
        { label: "Paperbid home", href: "/home" },
      ]}
      trigger={(p) => (
        <button type="button" {...p} aria-label="Account menu" className={cn("ml-1 inline-flex size-8 items-center justify-center rounded-full bg-(--g-green) text-sm font-medium text-white", gFocus)}>
          Y
        </button>
      )}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// Left page menu
// ---------------------------------------------------------------------------------------------

function LeftNav({ scope, expanded }: { scope: GoogleScope; expanded: boolean }) {
  const pathname = usePathname() ?? "";
  const active = sectionOf(pathname);
  const [section, setSection] = useState<string | null>(null);
  const shown = section ?? active;
  const tree = useMemo(() => spec.navTree(SECTION_LABEL[shown] ?? "Campaigns"), [shown]);
  const [collapsed, setCollapsed] = usePref<string[]>("navCollapsed", []);

  return (
    <nav aria-label="Google Ads page menu" className="sticky top-10 hidden h-[calc(100dvh-2.5rem)] shrink-0 self-start border-r border-(--g-border) bg-(--g-surface) md:flex">
      <div className="flex w-[72px] flex-col items-center gap-1 py-3">
        <Menu
          label="Create"
          width="w-56"
          items={spec.CREATE_MENU.map((m) => ({ label: m.label, href: scope.href(m.path) }))}
          trigger={(p) => (
            <button type="button" {...p} className={cn("mb-2 flex flex-col items-center gap-1 rounded-2xl px-1 py-1 text-[11px] font-medium text-(--g-text)", gFocus)}>
              <span className="flex size-12 items-center justify-center rounded-2xl bg-(--g-primary-soft) text-(--g-nav-active-text) shadow-sm">
                <Plus className="size-6" aria-hidden="true" />
              </span>
              Create
            </button>
          )}
        />
        {spec.NAV_SECTIONS.filter((s) => s.id !== "create").map((s) => {
          const Icon = SECTION_ICON[s.id] ?? Megaphone;
          const isActive = active === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={shown === s.id}
              onClick={() => setSection(s.id)}
              className={cn("flex w-16 flex-col items-center gap-1 rounded-lg py-1 text-[11px] font-medium", isActive ? "text-(--g-nav-active-text)" : "text-(--g-text-2)", gFocus)}
            >
              <span className={cn("flex h-8 w-14 items-center justify-center rounded-full", shown === s.id ? "bg-(--g-nav-active)" : "hover:bg-(--g-hover)")}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              {s.label}
            </button>
          );
        })}
      </div>
      {expanded && (
        <div className="w-60 overflow-y-auto border-l border-(--g-border) py-2">
          <p className="px-5 pb-2 pt-1 text-[13px] font-medium text-(--g-text)">{SECTION_LABEL[shown]}</p>
          {tree.map(({ group, items }) => {
            if (!group)
              return items.map((r) => <NavLink key={r.path} href={scope.href(r.path)} label={r.nav.at(-1) ?? r.title} active={pathname === r.path} />);
            const isCollapsed = collapsed.includes(`${shown}:${group}`);
            const hasActive = items.some((r) => r.path === pathname);
            return (
              <div key={group} className="py-0.5">
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() => setCollapsed(isCollapsed ? collapsed.filter((c) => c !== `${shown}:${group}`) : [...collapsed, `${shown}:${group}`])}
                  className={cn("flex w-full items-center gap-1 px-3 py-1.5 text-left text-[13px] font-medium", hasActive ? "text-(--g-text)" : "text-(--g-text-2)", "hover:bg-(--g-hover)", gFocus)}
                >
                  {isCollapsed ? <ChevronRight className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
                  {group}
                </button>
                {!isCollapsed && items.map((r) => <NavLink key={r.path} href={scope.href(r.path)} label={r.nav.at(-1) ?? r.title} active={pathname === r.path} indent />)}
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

function NavLink({ href, label, active, indent }: { href: string; label: string; active: boolean; indent?: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "mx-2 flex items-center rounded-full py-1.5 pr-3 text-[13px]",
        indent ? "pl-9" : "pl-4",
        active ? "bg-(--g-nav-active) font-medium text-(--g-nav-active-text)" : "text-(--g-text) hover:bg-(--g-hover)",
        gFocus,
      )}
    >
      {label}
    </Link>
  );
}

// ---------------------------------------------------------------------------------------------
// Banners
// ---------------------------------------------------------------------------------------------

function AccountBanners({ scope }: { scope: GoogleScope }) {
  const s = scope.state;
  const [dismissed, setDismissed] = usePref<string[]>("dismissedBanners", []);
  if (!s || !scope.account) return null;
  const out: Array<{ id: string; tone: "info" | "warning" | "error"; body: ReactNode; action?: ReactNode }> = [];
  for (const b of activeBanners(s, "google")) out.push({ id: `incident:${b.incidentId}`, tone: b.severity === "major" ? "error" : "warning", body: b.text });
  const c = scope.customerId ? s.google.customers[scope.customerId] : undefined;
  const acct = scope.account;
  if (acct.status === "unsettled" || acct.balance <= 0)
    out.push({
      id: `unsettled:${acct.id}`,
      tone: "error",
      body: (
        <>
          <span className="font-medium">Your account isn&apos;t active.</span> Your ads stopped running because your paper-money balance is $0.00. Add funds to start running ads again.
        </>
      ),
      action: <GLinkButton href="/home" variant="text">Add funds</GLinkButton>,
    });
  const issue = c?.billing.issue;
  if (issue) {
    const text = {
      PAYMENT_DECLINED: "Your payment was declined. Update your payment information to keep your ads running.",
      PAYMENT_METHOD_MISSING: "Add a payment method to start running ads.",
      PREPAY_BALANCE_DEPLETED: "Your prepaid balance has run out. Make a payment to start running ads again.",
      VERIFICATION_REQUIRED: "Complete advertiser verification to keep your ads running.",
    }[issue.kind];
    out.push({ id: `billing:${issue.kind}:${issue.since}`, tone: "error", body: text, action: <GLinkButton href={scope.href("/google/aw/billing/summary")} variant="text">Fix it</GLinkButton> });
  }
  const av = c?.advertiserVerification;
  if (av?.status === "PENDING_USER_ACTION" && av.dueAt)
    out.push({
      id: `verify:${av.dueAt}`,
      tone: "warning",
      body: `Complete advertiser verification by ${wallDate(av.dueAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} to keep your ads running.`,
      action: <GLinkButton href={scope.href("/google/aw/billing/verification")} variant="text">Start verification</GLinkButton>,
    });
  if (scope.customerId && Object.values(s.google.campaigns).some((x) => x.customerId === scope.customerId && x.type === "DISPLAY" && x.status !== "REMOVED"))
    out.push({ id: "display-to-demand-gen", tone: "info", body: "Display campaigns are moving to Demand Gen. Upgrade your Display campaigns to keep reaching people across YouTube, Discover, Gmail and the Display Network." });
  const visible = out.filter((b) => !dismissed.includes(b.id));
  if (!visible.length) return null;
  return (
    <div className="space-y-2 px-4 pt-3 sm:px-6">
      {visible.map((b) => (
        <Notice key={b.id} tone={b.tone} action={b.action} onDismiss={b.tone === "error" && !b.id.startsWith("incident") ? undefined : () => setDismissed([...dismissed, b.id])}>
          {b.body}
        </Notice>
      ))}
    </div>
  );
}

function NoAccount() {
  return (
    <div className="mx-auto max-w-lg px-6 py-20 text-center">
      <h1 className="text-[22px] text-(--g-text)">You don&apos;t have a Google Ads account yet</h1>
      <p className="mt-2 text-sm text-(--g-text-2)">Create a simulated Google Ads account with paper money to start building campaigns. Nothing you do here spends real money.</p>
      <div className="mt-6 flex justify-center gap-2">
        <GLinkButton href="/onboarding" variant="primary">
          Set up a Google Ads account
        </GLinkButton>
      </div>
    </div>
  );
}
