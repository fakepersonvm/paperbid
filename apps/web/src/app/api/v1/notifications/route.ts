// GET /api/v1/notifications?unread=true&limit=50&platform=meta|google|system
// (Mark read with the notifications.markRead command.)
import { getNotifications } from "@paperbid/store";
import { flag, intParam, json, preflight, route, workspaceOf } from "../_lib/local";

export const GET = route((req) => {
  const sp = new URL(req.url).searchParams;
  const notifications = getNotifications({
    ...workspaceOf(req),
    unreadOnly: flag(req, "unread", false),
    limit: intParam(req, "limit", 50, 300),
    platform: sp.get("platform") ?? undefined,
  });
  return json({ notifications, unread: notifications.filter((n) => !n.read).length });
});
export const OPTIONS = preflight;
