"use client";
// Merchant Center (simulated) shell: own top bar + left nav (Merchant Center Next IA: Overview, Products, Marketing,
// Performance, Settings), "Merchant Center (simulated)" label, account picker. Uses the ui-manage GoogleTheme tokens.
// Source: https://support.google.com/merchants/answer/12159157 (Merchant Center Next navigation). Verified 2026-11.
// OWNER: google ui-create.

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { BarChart3, Boxes, ChevronDown, Home, Megaphone, Settings, ShoppingBag } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { GoogleTheme } from "@/components/google/shell/theme";
import { SimulatedTag } from "@/components/google/create/ui";
import { useGoogle } from "@/components/google/create/hooks";
import type { MerchantAccount } from "@/components/google/create/lib/engine";

const NAV: Array<{ label: string; icon: ReactNode; path?: string; children?: Array<{ label: string; path: string }> }> = [
  { label: "Overview", icon: <Home className="size-5" />, path: "/google/merchant/overview" },
  { label: "Products", icon: <Boxes className="size-5" />, children: [{ label: "All products", path: "/google/merchant/products" }, { label: "Needs attention", path: "/google/merchant/products/needs-attention" }] },
  { label: "Marketing", icon: <Megaphone className="size-5" />, children: [{ label: "Promotions", path: "/google/merchant/marketing/promotions" }] },
  { label: "Performance", icon: <BarChart3 className="size-5" />, path: "/google/merchant/performance" },
  {
    label: "Settings",
    icon: <Settings className="size-5" />,
    children: [
      { label: "Data sources", path: "/google/merchant/settings/data-sources" },
      { label: "Business info", path: "/google/merchant/settings/business-info" },
      { label: "Shipping and returns", path: "/google/merchant/settings/shipping-returns" },
      { label: "Apps and services", path: "/google/merchant/settings/apps-services" },
    ],
  },
];

/** Current Merchant Center account: ?mcid, else one linked to the current Google Ads account, else the first. */
export function useMerchant(): ReturnType<typeof useGoogle> & { merchant: MerchantAccount | null; merchants: MerchantAccount[] } {
  const ctx = useGoogle();
  const mcid = useSearchParams().get("mcid");
  const merchants = Object.values(ctx.g.merchant.accounts).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const merchant =
    (mcid ? ctx.g.merchant.accounts[mcid] : undefined) ??
    merchants.find((m) => ctx.accountId && (m.linkedCustomerIds.includes(ctx.accountId) || m.pendingLinkCustomerIds.includes(ctx.accountId))) ??
    merchants.find((m) => ctx.brand && m.website === ctx.brand.website) ??
    merchants[0] ??
    null;
  return { ...ctx, merchant, merchants };
}

export function useMcHref() {
  const sp = useSearchParams();
  return (path: string, extra: Record<string, string | null | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const k of ["ocid", "mcid"]) {
      const v = sp.get(k);
      if (v) q.set(k, v);
    }
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
}

export function MerchantShell({ children }: { children: ReactNode }) {
  return (
    <GoogleTheme>
      <MerchantChrome>{children}</MerchantChrome>
    </GoogleTheme>
  );
}

function MerchantChrome({ children }: { children: ReactNode }) {
  const path = usePathname();
  const href = useMcHref();
  const { merchant } = useMerchant();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-(--g-border) bg-(--g-surface) px-4 py-2">
        <ShoppingBag className="size-6 text-(--g-primary)" aria-hidden="true" />
        <span className="text-lg">Merchant Center</span>
        <SimulatedTag product="Merchant Center" />
        {merchant && (
          <span className="ml-4 inline-flex items-center gap-1 rounded-full border border-(--g-border) px-3 py-1 text-sm">
            {merchant.name} <span className="text-(--g-text-2)">· {merchant.id}</span>
            <ChevronDown className="size-4 text-(--g-text-2)" aria-hidden="true" />
          </span>
        )}
        <Link href={href("/google/aw/overview")} className="ml-auto text-sm font-medium text-(--g-primary) hover:underline">
          Go to Google Ads
        </Link>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Merchant Center" className="w-60 shrink-0 border-r border-(--g-border) bg-(--g-surface) py-3 max-md:hidden">
          {NAV.map((n) => (
            <div key={n.label} className="mb-1">
              {n.path ? (
                <Link href={href(n.path)} className={cn("mx-2 flex items-center gap-3 rounded-full px-4 py-2 text-sm", path === n.path ? "bg-(--g-nav-active) font-medium text-(--g-nav-active-text)" : "hover:bg-(--g-hover)")}>
                  {n.icon}
                  {n.label}
                </Link>
              ) : (
                <>
                  <p className="mx-2 flex items-center gap-3 px-4 py-2 text-sm font-medium text-(--g-text)">
                    {n.icon}
                    {n.label}
                  </p>
                  {n.children!.map((c) => (
                    <Link key={c.path} href={href(c.path)} className={cn("mx-2 block rounded-full py-1.5 pl-12 pr-4 text-sm", path === c.path ? "bg-(--g-nav-active) font-medium text-(--g-nav-active-text)" : "text-(--g-text-2) hover:bg-(--g-hover)")}>
                      {c.label}
                    </Link>
                  ))}
                </>
              )}
            </div>
          ))}
        </nav>
        <main className="min-w-0 flex-1 overflow-x-hidden">{children}</main>
      </div>
    </div>
  );
}
