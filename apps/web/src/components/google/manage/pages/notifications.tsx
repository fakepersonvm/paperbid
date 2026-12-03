"use client";
// Notifications (bell > View all): account alerts (disapproved ads, budget limited, payment declined, conversion
// tracking inactive, Merchant Center issues) and the Google notification feed, filterable by severity, with
// mark-as-read. OWNER: google ui-manage.

import { useState } from "react";
import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { useSim } from "@/lib/sim/provider";
import { fmtSimAgo } from "@/components/shell/format";
import { googleNotifications } from "@/components/google/shell/notifications";
import { usePref } from "@/components/google/shell/prefs";
import { GButton, Notice, StatusDot, UnderlineTabs, gFocus } from "@/components/google/shell/ui";
import { ManageFrame, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { fmtDateTime } from "../lib/format";

export function NotificationsPage() {
  return <ManageFrame>{(s) => <NotificationsView s={s} />}</ManageFrame>;
}

type Tab = "ALL" | "Critical" | "Warning" | "Info";

function NotificationsView({ s }: { s: ReadyScope }) {
  const { dispatch } = useSim();
  const [seen, setSeen] = usePref<string[]>("seenAlerts", []);
  const [tab, setTab] = useState<Tab>("ALL");
  const all = googleNotifications(s.state, s.customerId, seen);
  const items = all.filter((n) => tab === "ALL" || n.severityLabel === tab || (tab === "Info" && n.severityLabel === "Success"));
  const markRead = (ids: string[]) => {
    const alerts = all.filter((n) => ids.includes(n.id) && n.alertId).map((n) => n.alertId!);
    const ntfs = all.filter((n) => ids.includes(n.id) && n.notificationId && !n.read).map((n) => n.notificationId!);
    if (alerts.length) setSeen([...new Set([...seen, ...alerts])]);
    if (ntfs.length) void dispatch({ type: "notifications.markRead", payload: { ids: ntfs }, actor: "user" });
  };
  // Account alerts can be dismissed (google.alert.dismiss); dismissed alerts leave the list and the bell.
  const dismiss = (alertIds?: string[]) => void dispatch({ type: "google.alert.dismiss", payload: { customerId: s.customerId, ...(alertIds ? { ids: alertIds } : {}) }, actor: "user" });
  const alertCount = all.filter((n) => n.alertId).length;
  const unread = all.filter((n) => !n.read);
  const count = (t: Tab) => all.filter((n) => n.severityLabel === t || (t === "Info" && n.severityLabel === "Success")).length;
  return (
    <>
      <PageHeader
        scope={s}
        title="Notifications"
        showScope={false}
        showDate={false}
        actions={
          (unread.length > 0 || alertCount > 0) && (
            <div className="flex gap-2">
              {alertCount > 0 && (
                <GButton variant="text" onClick={() => dismiss()}>
                  Dismiss all alerts
                </GButton>
              )}
              {unread.length > 0 && (
                <GButton variant="outline" onClick={() => markRead(unread.map((n) => n.id))}>
                  Mark all as read
                </GButton>
              )}
            </div>
          )
        }
      />
      <UnderlineTabs
        className="mx-4 mb-3 sm:mx-6"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "ALL", label: `All (${all.length})` },
          { id: "Critical", label: `Critical (${count("Critical")})` },
          { id: "Warning", label: `Warnings (${count("Warning")})` },
          { id: "Info", label: `Info (${count("Info")})` },
        ]}
      />
      <div className="px-4 pb-8 sm:px-6">
        {items.length === 0 ? (
          <Notice>You have no notifications. Google Ads lets you know here when ads are disapproved, budgets limit delivery, payments fail or conversion tracking stops working.</Notice>
        ) : (
          <ul className="divide-y divide-(--g-border) overflow-hidden rounded-lg border border-(--g-border) bg-(--g-surface)">
            {items.map((n) => (
              <li key={n.id} className={cn("flex gap-3 px-4 py-3", !n.read && "bg-(--g-primary-soft)/30")}>
                <StatusDot tone={n.tone} className="mt-1.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className={cn("text-sm", !n.read && "font-medium")}>{n.title}</p>
                    <time dateTime={n.at} title={fmtDateTime(n.at)} className="text-xs text-(--g-text-3)">
                      {fmtSimAgo(n.at, s.state.now)}
                    </time>
                  </div>
                  {n.body && <p className="mt-0.5 text-[13px] text-(--g-text-2)">{n.body}</p>}
                  <div className="mt-1.5 flex gap-3 text-[13px]">
                    <Link href={s.href(n.href)} onClick={() => markRead([n.id])} className={cn("rounded font-medium text-(--g-primary) hover:underline", gFocus)}>
                      View
                    </Link>
                    {!n.read && (
                      <button type="button" onClick={() => markRead([n.id])} className={cn("rounded text-(--g-text-2) hover:underline", gFocus)}>
                        Mark as read
                      </button>
                    )}
                    {n.alertId && (
                      <button type="button" onClick={() => dismiss([n.alertId!])} className={cn("rounded text-(--g-text-2) hover:underline", gFocus)}>
                        Dismiss
                      </button>
                    )}
                    <span className="text-xs text-(--g-text-3)">{n.severityLabel}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
