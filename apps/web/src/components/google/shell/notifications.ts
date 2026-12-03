// Google Ads notifications: account alerts (customer.alerts, written by delivery) merged with Google
// notifications from the shell's notification feed (state.notifications, platform "google"). OWNER: google ui-manage.

import type { SimState } from "@paperbid/engine";

export interface GoogleNotificationItem {
  id: string;
  at: string;
  tone: "green" | "yellow" | "red" | "grey";
  severityLabel: "Critical" | "Warning" | "Info" | "Success";
  title: string;
  body: string;
  /** Path (without sticky params) to open. */
  href: string;
  read: boolean;
  /** state.notifications id, for notifications.markRead. */
  notificationId?: string;
  /** customer.alerts id. */
  alertId?: string;
  kind: string;
}

const PAGE_FOR: Record<string, { page: string; param?: string }> = {
  campaign: { page: "campaigns", param: "campaignId" },
  adgroup: { page: "adgroups", param: "adGroupId" },
  ad_group: { page: "adgroups", param: "adGroupId" },
  adGroup: { page: "adgroups", param: "adGroupId" },
  ad: { page: "ads", param: "adId" },
  keyword: { page: "keywords", param: "keywordId" },
  asset_group: { page: "assetgroups", param: "assetGroupId" },
  assetGroup: { page: "assetgroups", param: "assetGroupId" },
  asset: { page: "assets" },
  billing: { page: "billing/summary" },
  account: { page: "billing/summary" },
  recommendation: { page: "recommendations" },
  conversionAction: { page: "conversions" },
  merchant: { page: "../merchant/overview" },
};

export function refPath(ref?: { kind: string; id: string }): string {
  if (!ref) return "/google/aw/overview";
  const p = PAGE_FOR[ref.kind];
  if (!p) return "/google/aw/overview";
  if (p.page.startsWith("../")) return `/google/${p.page.slice(3)}`;
  const q = p.param ? `?${p.param}=${encodeURIComponent(ref.id)}` : "";
  return `/google/aw/${p.page}${q}`;
}

/** `seenAlertIds`: alerts the viewer marked as read (alerts have no read flag in the engine model). */
export function googleNotifications(state: SimState, customerId: string, seenAlertIds: readonly string[] = []): GoogleNotificationItem[] {
  const out: GoogleNotificationItem[] = [];
  const c = state.google?.customers?.[customerId];
  for (const a of c?.alerts ?? []) {
    if (a.dismissed) continue;
    out.push({
      id: `alert:${a.id}`,
      at: a.at,
      tone: a.severity === "CRITICAL" ? "red" : a.severity === "WARNING" ? "yellow" : "grey",
      severityLabel: a.severity === "CRITICAL" ? "Critical" : a.severity === "WARNING" ? "Warning" : "Info",
      title: a.title,
      body: a.body,
      href: refPath(a.ref),
      read: seenAlertIds.includes(a.id),
      alertId: a.id,
      kind: a.kind,
    });
  }
  for (const n of state.notifications) {
    if (n.platform !== "google" || (n.accountId && n.accountId !== customerId)) continue;
    out.push({
      id: `ntf:${n.id}`,
      at: n.at,
      tone: n.severity === "error" ? "red" : n.severity === "warning" ? "yellow" : n.severity === "success" ? "green" : "grey",
      severityLabel: n.severity === "error" ? "Critical" : n.severity === "warning" ? "Warning" : n.severity === "success" ? "Success" : "Info",
      title: n.title,
      body: n.body ?? "",
      href: refPath(n.ref),
      read: n.read,
      notificationId: n.id,
      kind: n.ref?.kind ?? "general",
    });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
