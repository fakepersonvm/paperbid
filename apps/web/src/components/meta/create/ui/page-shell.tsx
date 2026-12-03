"use client";
// OWNER: meta ui-create. Page frame for the Meta tools ui-create owns (Audiences, Events Manager,
// Commerce Manager, Instant forms, Leads Center, Experiments, Automated rules, Billing, Settings,
// Business settings, Media library, Ad Library). ui-manage's meta/layout.tsx provides the nav rail and
// top bar; this adds the page header, an ad account switcher and the no-account state.

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { Building2 } from "lucide-react";
import { useMetaAct } from "@/lib/meta/create/hooks";
import { actParam } from "@/lib/meta/create/engine";
import { MSelect, MSpinner, MEmpty } from "./primitives";
import { cn } from "@/components/ui/cn";

export function AccountSwitcher({ compact }: { compact?: boolean }) {
  const { accountId, accounts } = useMetaAct();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  if (accounts.length <= 1 && compact) return null;
  return (
    <MSelect
      aria-label="Ad account"
      className={compact ? "w-56" : "w-72"}
      value={accountId ?? ""}
      options={accounts.map((a) => ({ value: a.id, label: `${a.name} (${actParam(a.id)})` }))}
      onChange={(e) => {
        const q = new URLSearchParams(params.toString());
        q.set("act", actParam(e.target.value));
        router.replace(`${pathname}?${q.toString()}`);
      }}
    />
  );
}

export function MetaToolPage({
  title,
  subtitle,
  actions,
  tool,
  children,
  wide,
  tabs,
  noAccountSwitcher,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Breadcrumb tool name, e.g. "Events Manager". */
  tool?: string;
  children: ReactNode;
  wide?: boolean;
  tabs?: ReactNode;
  noAccountSwitcher?: boolean;
}) {
  return (
    <div className="min-h-full flex-1 bg-(--m-bg) text-(--m-ink)">
      <div className={cn("mx-auto px-4 py-5 sm:px-6", wide ? "max-w-[1400px]" : "max-w-[1180px]")}>
        <div className="mb-1 flex items-center gap-1.5 text-[12px] text-(--m-ink-3)">
          {tool && <span>{tool}</span>}
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[22px] leading-7 font-bold">{title}</h1>
            {subtitle && <p className="mt-1 max-w-3xl text-[13px] leading-5 text-(--m-ink-2)">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!noAccountSwitcher && <AccountSwitcher compact />}
            {actions}
          </div>
        </div>
        {tabs && <div className="mt-4">{tabs}</div>}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

/** Renders children only when the sim is ready and a Meta ad account exists. */
export function AccountGate({ children }: { children: (accountId: string) => ReactNode }) {
  const { accountId, ready } = useMetaAct();
  if (!ready) return <MSpinner label="Loading your ad account" />;
  if (!accountId)
    return (
      <div className="rounded-lg border border-(--m-rule) bg-(--m-card)">
        <MEmpty
          icon={<Building2 className="size-6" />}
          title="Create a Meta ad account to get started"
          body="Paperbid simulates Meta Ads with paper money. Pick a business (or bring your own) and create an ad account first."
          action={
            <Link href="/onboarding" className="inline-flex h-9 items-center rounded-md bg-(--m-blue) px-4 text-sm font-semibold text-white hover:bg-(--m-blue-hover)">
              Create an ad account
            </Link>
          }
        />
      </div>
    );
  return <>{children(accountId)}</>;
}

export function Card({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return <div id={id} className={cn("rounded-lg border border-(--m-rule) bg-(--m-card)", className)}>{children}</div>;
}

/** Tabs that are links (route segments like /meta/billing_hub/<tab>), keeping ?act=. */
export function LinkTabs({ tabs, value }: { tabs: { id: string; label: ReactNode; href: string; count?: number }[]; value: string }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-(--m-rule)">
      {tabs.map((t) => (
        <Link
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          href={t.href}
          scroll={false}
          className={cn("-mb-px border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors", value === t.id ? "border-(--m-blue) text-(--m-blue)" : "border-transparent text-(--m-ink-2) hover:text-(--m-ink)")}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded-full bg-(--m-rule-2) px-1.5 text-[11px] text-(--m-ink-2)">{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}
