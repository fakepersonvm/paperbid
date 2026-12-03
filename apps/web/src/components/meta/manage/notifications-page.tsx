"use client";
// Notifications (Meta only): ad review results, learning limited, budgets, spending limit, billing,
// audiences ready, tests complete, rules. All / Unread tabs, Mark all as read, deep links.
// OWNER: meta ui-manage.

import Link from "next/link";
import { useState } from "react";
import { useSim } from "@/lib/sim/provider";
import { useMetaAccountId } from "@/lib/meta/manage/account";
import { fmtDateTime } from "@/lib/meta/manage/format";
import { fmtSimAgo } from "@/components/shell/format";
import { cn } from "@/components/ui/cn";
import { MButton, MStatusDot, MTabs } from "./ui";
import { notificationLink } from "./shell/top-bar";

export function NotificationsPage() {
  const { state, dispatch } = useSim();
  const accountId = useMetaAccountId();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [sev, setSev] = useState("all");
  if (!state) return null;
  const all = state.notifications.filter((n) => n.platform === "meta" && (!n.accountId || n.accountId === accountId));
  const list = all.filter((n) => (tab === "all" || !n.read) && (sev === "all" || n.severity === sev));
  const unread = all.filter((n) => !n.read);
  return (
    <div className="mx-auto w-full max-w-[860px] space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[20px] font-bold">Notifications</h1>
        <MButton className="ml-auto" disabled={!unread.length} onClick={() => void dispatch({ type: "notifications.markRead", payload: { ids: unread.map((n) => n.id) } })}>
          Mark all as read
        </MButton>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <MTabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "all", label: `All (${all.length})` },
            { id: "unread", label: `Unread (${unread.length})` },
          ]}
        />
        <select value={sev} onChange={(e) => setSev(e.target.value)} aria-label="Type" className="m-focus mb-1 ml-auto h-8 rounded-md border border-(--m-rule) bg-(--m-card) px-2 text-[13px]">
          <option value="all">All types</option>
          <option value="error">Errors</option>
          <option value="warning">Warnings</option>
          <option value="success">Updates</option>
          <option value="info">Info</option>
        </select>
      </div>
      <ul className="overflow-hidden rounded-lg border border-(--m-rule) bg-(--m-card)">
        {list.length === 0 && <li className="px-4 py-10 text-center text-[13px] text-(--m-ink-3)">You&apos;re all caught up. We&apos;ll notify you about ad reviews, learning, budgets and billing.</li>}
        {list.map((n) => (
          <li key={n.id} className="border-t border-(--m-rule-2) first:border-t-0">
            <Link
              href={notificationLink(n, accountId)}
              onClick={() => !n.read && void dispatch({ type: "notifications.markRead", payload: { ids: [n.id] } })}
              className={cn("m-focus flex gap-3 px-4 py-3 hover:bg-(--m-hover)", !n.read && "bg-(--m-blue-soft)/50")}
            >
              <MStatusDot tone={n.severity === "error" ? "red" : n.severity === "warning" ? "yellow" : n.severity === "success" ? "green" : "blue"} className="mt-1.5" />
              <span className="min-w-0 flex-1">
                <span className={cn("block text-[14px]", !n.read && "font-semibold")}>{n.title}</span>
                {n.body && <span className="block text-[13px] text-(--m-ink-2)">{n.body}</span>}
                <span className="block text-[12px] text-(--m-ink-3)" title={fmtDateTime(n.at)}>
                  {fmtSimAgo(n.at, state.now)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
