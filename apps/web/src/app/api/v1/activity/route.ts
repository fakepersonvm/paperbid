// GET /api/v1/activity?limit=100&platform=meta|google&actor=&failedOnly=true
import type { LogEntry } from "@paperbid/engine";
import { runQuery } from "@paperbid/store";
import { flag, intParam, json, preflight, route, workspaceOf } from "../_lib/local";

export const GET = route((req) => {
  const sp = new URL(req.url).searchParams;
  const limit = intParam(req, "limit", 100, 1000);
  const platform = sp.get("platform");
  const actor = sp.get("actor");
  const failedOnly = flag(req, "failedOnly", false);
  const filtering = !!actor || failedOnly;
  let entries = runQuery<LogEntry[]>(
    "workspace.activity",
    { limit: filtering ? 1000 : limit, ...(platform === "meta" || platform === "google" ? { platform } : {}) },
    workspaceOf(req),
  );
  if (actor) entries = entries.filter((e) => e.actor === actor);
  if (failedOnly) entries = entries.filter((e) => !e.ok);
  return json({ entries: entries.slice(0, limit) });
});
export const OPTIONS = preflight;
