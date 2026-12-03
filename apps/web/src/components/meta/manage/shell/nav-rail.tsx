"use client";
// Ads Manager left navigation rail (collapsed icon rail; hover/focus shows labels, like the real
// rail that expands on hover). OWNER: meta ui-manage.
// Order mirrors Ads Manager's rail (verified 2026-11 against the live product's information
// architecture: All tools menu, Account overview, Campaigns, Audiences, Ads Reporting, Advertising
// settings, Billing & payments, Events Manager, then Notifications / Help at the bottom).

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  Bell,
  Building2,
  CreditCard,
  FileBarChart2,
  Gauge,
  HelpCircle,
  History,
  LayoutGrid,
  Settings2,
  ShieldCheck,
  Table2,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimSelector } from "@/lib/sim/provider";
import { metaHref } from "@/lib/meta/manage/account";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Paths that light this item up. */
  match: string[];
}

const TOP: NavItem[] = [
  { label: "All tools", href: "/meta/all_tools", icon: LayoutGrid, match: ["/meta/all_tools"] },
  { label: "Account overview", href: "/meta/adsmanager/account_overview", icon: Gauge, match: ["/meta/adsmanager/account_overview"] },
  { label: "Campaigns", href: "/meta/adsmanager/manage/campaigns", icon: Table2, match: ["/meta/adsmanager/manage"] },
  { label: "Opportunity score", href: "/meta/adsmanager/opportunities", icon: Target, match: ["/meta/adsmanager/opportunities"] },
  { label: "Audiences", href: "/meta/adsmanager/audiences", icon: Users, match: ["/meta/adsmanager/audiences"] },
  { label: "Ads Reporting", href: "/meta/adsmanager/reporting", icon: FileBarChart2, match: ["/meta/adsmanager/reporting"] },
  { label: "Activity history", href: "/meta/adsmanager/history", icon: History, match: ["/meta/adsmanager/history"] },
  { label: "Advertising settings", href: "/meta/adsmanager/settings", icon: Settings2, match: ["/meta/adsmanager/settings"] },
  { label: "Billing & payments", href: "/meta/billing_hub/payment_activity", icon: CreditCard, match: ["/meta/billing_hub", "/meta/billing"] },
  { label: "Events Manager", href: "/meta/events_manager", icon: Activity, match: ["/meta/events_manager"] },
  { label: "Account quality", href: "/meta/account_quality", icon: ShieldCheck, match: ["/meta/account_quality"] },
  { label: "Business settings", href: "/meta/business_settings/info", icon: Building2, match: ["/meta/business_settings"] },
];

export function NavRail({ accountId }: { accountId: string | null }) {
  const pathname = usePathname() ?? "";
  const [expanded, setExpanded] = useState(false);
  const unread = useSimSelector((s) => s.notifications.filter((n) => !n.read && n.platform === "meta").length) ?? 0;
  const item = (it: NavItem) => {
    const active = it.match.some((m) => pathname.startsWith(m));
    const Icon = it.icon;
    return (
      <li key={it.label}>
        <Link
          href={metaHref(it.href, accountId)}
          aria-current={active ? "page" : undefined}
          title={expanded ? undefined : it.label}
          className={cn(
            "m-focus group flex h-10 items-center gap-3 rounded-lg px-2.5 text-[13px] font-semibold whitespace-nowrap",
            active ? "bg-(--m-sel) text-(--m-sel-ink)" : "text-(--m-ink-2) hover:bg-(--m-hover) hover:text-(--m-ink)",
          )}
        >
          <Icon className="size-5 shrink-0" aria-hidden="true" />
          <span className={cn("overflow-hidden transition-opacity", expanded ? "opacity-100" : "w-0 opacity-0")}>{it.label}</span>
        </Link>
      </li>
    );
  };
  return (
    <nav
      aria-label="Ads Manager"
      onPointerEnter={() => setExpanded(true)}
      onPointerLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setExpanded(false);
      }}
      className={cn(
        "absolute inset-y-0 left-0 z-[600] hidden flex-col border-r border-(--m-rule) bg-(--m-rail) px-2 py-2 transition-[width] duration-150 md:flex",
        expanded ? "w-60 shadow-(--m-shadow)" : "w-[60px]",
      )}
    >
      <ul className="flex flex-col gap-0.5">{TOP.map(item)}</ul>
      <ul className="mt-auto flex flex-col gap-0.5 border-t border-(--m-rule-2) pt-2">
        <li>
          <Link
            href={metaHref("/meta/notifications", accountId)}
            title={expanded ? undefined : "Notifications"}
            aria-current={pathname.startsWith("/meta/notifications") ? "page" : undefined}
            className={cn(
              "m-focus relative flex h-10 items-center gap-3 rounded-lg px-2.5 text-[13px] font-semibold whitespace-nowrap",
              pathname.startsWith("/meta/notifications") ? "bg-(--m-sel) text-(--m-sel-ink)" : "text-(--m-ink-2) hover:bg-(--m-hover)",
            )}
          >
            <Bell className="size-5 shrink-0" aria-hidden="true" />
            {unread > 0 && <span className="absolute top-1.5 left-6 min-w-4 rounded-full bg-(--m-red) px-1 text-center text-[10px] leading-4 font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
            <span className={cn("overflow-hidden", expanded ? "opacity-100" : "w-0 opacity-0")}>Notifications{unread ? ` (${unread})` : ""}</span>
          </Link>
        </li>
        <li>
          <a
            href="https://www.facebook.com/business/help"
            target="_blank"
            rel="noreferrer"
            title={expanded ? undefined : "Help (opens the real Meta Business Help Center)"}
            className="m-focus flex h-10 items-center gap-3 rounded-lg px-2.5 text-[13px] font-semibold whitespace-nowrap text-(--m-ink-2) hover:bg-(--m-hover)"
          >
            <HelpCircle className="size-5 shrink-0" aria-hidden="true" />
            <span className={cn("overflow-hidden", expanded ? "opacity-100" : "w-0 opacity-0")}>Help</span>
          </a>
        </li>
      </ul>
    </nav>
  );
}

/** Mobile: horizontal scroller with the same destinations. */
export function NavStrip({ accountId }: { accountId: string | null }) {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Ads Manager" className="m-scroll flex gap-1 overflow-x-auto border-b border-(--m-rule) bg-(--m-rail) px-2 py-1.5 md:hidden">
      {[...TOP, { label: "Notifications", href: "/meta/notifications", icon: Bell, match: ["/meta/notifications"] }].map((it) => {
        const active = it.match.some((m) => pathname.startsWith(m));
        return (
          <Link
            key={it.label}
            href={metaHref(it.href, accountId)}
            className={cn("m-focus shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold", active ? "bg-(--m-sel) text-(--m-sel-ink)" : "text-(--m-ink-2) hover:bg-(--m-hover)")}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
