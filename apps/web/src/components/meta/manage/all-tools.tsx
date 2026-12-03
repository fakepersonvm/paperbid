"use client";
// "All tools" menu page, grouped like Meta's tools flyout (Advertise, Analyze and report,
// Engage audience, Manage business). OWNER: meta ui-manage.

import Link from "next/link";
import { useState } from "react";
import { useMetaAccountId, metaHref } from "@/lib/meta/manage/account";

const SECTIONS: { title: string; items: { label: string; href: string; desc: string }[] }[] = [
  {
    title: "Advertise",
    items: [
      { label: "Ads Manager", href: "/meta/adsmanager/manage/campaigns", desc: "Create and manage campaigns, ad sets and ads" },
      { label: "Account overview", href: "/meta/adsmanager/account_overview", desc: "See how your ad account is performing" },
      { label: "Audiences", href: "/meta/adsmanager/audiences", desc: "Custom, lookalike and saved audiences" },
      { label: "Media library", href: "/meta/media_library", desc: "Images and videos for your ads" },
      { label: "Instant forms", href: "/meta/instant_forms", desc: "Lead forms for lead ads" },
      { label: "Ad Library", href: "/meta/ads_library", desc: "Search ads running across Meta technologies" },
    ],
  },
  {
    title: "Analyze and report",
    items: [
      { label: "Ads Reporting", href: "/meta/adsmanager/reporting", desc: "Custom reports, pivot tables and trends" },
      { label: "Experiments", href: "/meta/experiments", desc: "A/B tests and lift studies" },
      { label: "Events Manager", href: "/meta/events_manager", desc: "Datasets, Meta Pixel and Conversions API" },
      { label: "Activity history", href: "/meta/adsmanager/history", desc: "Changes made to your ad account" },
      { label: "Opportunity score", href: "/meta/adsmanager/opportunities", desc: "Recommendations to improve performance" },
    ],
  },
  {
    title: "Engage audience",
    items: [
      { label: "Leads Center", href: "/meta/leads_center", desc: "Manage leads from your forms" },
      { label: "Commerce Manager", href: "/meta/commerce", desc: "Catalogs and product sets" },
    ],
  },
  {
    title: "Manage business",
    items: [
      { label: "Business settings", href: "/meta/business_settings/info", desc: "People, assets, domains and brand safety" },
      { label: "Billing & payments", href: "/meta/billing_hub/payment_activity", desc: "Payment activity, methods and spending limits" },
      { label: "Advertising settings", href: "/meta/adsmanager/settings", desc: "Ad account defaults, attribution and placements" },
      { label: "Automated rules", href: "/meta/adsmanager/rules", desc: "Automate turning ads on or off and budget changes" },
      { label: "Account quality", href: "/meta/account_quality", desc: "Restrictions, rejected ads and requests for review" },
      { label: "Notifications", href: "/meta/notifications", desc: "Alerts about your ads and account" },
    ],
  },
];

export function AllTools() {
  const accountId = useMetaAccountId();
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4 px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[20px] font-bold">All tools</h1>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tools" aria-label="Search tools" className="m-focus ml-auto h-8 w-64 rounded-full border border-(--m-rule) bg-(--m-card) px-3 text-[13px]" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {SECTIONS.map((sec) => {
          const items = sec.items.filter((i) => !s || i.label.toLowerCase().includes(s) || i.desc.toLowerCase().includes(s));
          if (!items.length) return null;
          return (
            <section key={sec.title} className="rounded-xl border border-(--m-rule) bg-(--m-card) p-3">
              <h2 className="px-2 pb-1 text-[12px] font-bold tracking-wide text-(--m-ink-3) uppercase">{sec.title}</h2>
              <ul>
                {items.map((i) => (
                  <li key={i.label}>
                    <Link href={metaHref(i.href, accountId)} className="m-focus block rounded-lg px-2 py-2 hover:bg-(--m-hover)">
                      <span className="block text-[14px] font-semibold">{i.label}</span>
                      <span className="block text-[12px] text-(--m-ink-2)">{i.desc}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
