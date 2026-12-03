"use client";
// Notifications (state.notifications): the emails/alerts the real platforms would send.

import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import type { Notification } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/components/ui/cn";
import { notificationHref } from "./deep-link";
import { fmtSimAgo } from "./format";

const SEVERITY_DOT: Record<Notification["severity"], string> = {
  info: "bg-ps-focus",
  success: "bg-ps-money",
  warning: "bg-ps-warn",
  error: "bg-ps-alert",
};
const SOURCE: Record<Notification["platform"], string> = { meta: "Meta Ads", google: "Google Ads", system: "Paperbid" };

export function NotificationList({
  items,
  now,
  onOpen,
  empty = "You're all caught up. Alerts about rejected ads, learning status, budgets and billing show up here.",
}: {
  items: Notification[];
  now: string;
  onOpen?: (n: Notification) => void;
  empty?: string;
}) {
  if (!items.length) return <p className="px-4 py-6 text-center text-sm text-ps-ink-2">{empty}</p>;
  return (
    <ul className="divide-y divide-ps-rule">
      {items.map((n) => (
        <li key={n.id}>
          <Link
            href={notificationHref(n)}
            onClick={() => onOpen?.(n)}
            className={cn("ps-focus flex gap-3 px-4 py-3 hover:bg-ps-paper-2", !n.read && "bg-ps-paper-2/60")}
          >
            <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", SEVERITY_DOT[n.severity], n.read && "opacity-30")} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className={cn("text-sm leading-snug", n.read ? "font-medium text-ps-ink-2" : "font-semibold text-ps-ink")}>{n.title}</span>
              </span>
              {n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-ps-ink-2">{n.body}</span>}
              <span className="mt-1 block text-xs text-ps-ink-3">
                {SOURCE[n.platform]} · {fmtSimAgo(n.at, now)}
                {!n.read && <span className="sr-only"> (unread)</span>}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function NotificationBell() {
  const { state, dispatch } = useSim();
  if (!state) return null;
  const unread = state.notifications.filter((n) => !n.read).length;
  const markRead = (ids?: string[]) => void dispatch({ type: "notifications.markRead", payload: ids ? { ids } : {}, actor: "user" });

  return (
    <Popover
      label="Notifications"
      align="end"
      panelClassName="w-96"
      trigger={(p) => (
        <button
          type="button"
          {...p}
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          className="ps-focus relative inline-flex size-8 items-center justify-center rounded-md text-ps-bar-ink hover:bg-ps-bar-2"
        >
          <Bell className="size-4" aria-hidden="true" />
          {unread > 0 && (
            <span className="ps-tnum absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-ps-alert px-1 text-center text-[10px] font-bold leading-4 text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <div className="flex max-h-[70vh] flex-col">
          <div className="flex items-center justify-between border-b border-ps-rule px-4 py-3">
            <p className="font-semibold">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={() => markRead()} className="ps-focus inline-flex items-center gap-1 rounded text-sm font-medium text-ps-focus hover:underline">
                <CheckCheck className="size-4" aria-hidden="true" /> Mark all as read
              </button>
            )}
          </div>
          <div className="overflow-y-auto">
            <NotificationList
              items={state.notifications.slice(0, 50)}
              now={state.now}
              onOpen={(n) => {
                if (!n.read) markRead([n.id]);
                close();
              }}
            />
          </div>
          <div className="border-t border-ps-rule px-4 py-2 text-right">
            <Link href="/home#notifications" onClick={close} className="ps-focus rounded text-sm font-medium text-ps-ink-2 hover:text-ps-ink">
              See all on Home
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}
