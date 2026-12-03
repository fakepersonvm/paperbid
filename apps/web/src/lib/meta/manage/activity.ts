// Activity history rows built from state.log, worded like Ads Manager's Activity history
// ("Ad set budget updated", "Campaign status updated: Active → Inactive").
// OWNER: meta ui-manage. Prefers the commands team's `meta.activity` query when it exists; this is
// the local fallback and the formatter for raw log entries.
// Source (verified 2026-11): Meta Business Help Center, "View activity history in Ads Manager"
// https://www.facebook.com/business/help/1660893217540418 (columns: Activity, Activity details,
// Item changed, Changed by, Date and time)

import { meta, type LogEntry, type SimState } from "@paperbid/engine";

const { formatMoney } = meta;

export interface ActivityRow {
  seq: number;
  at: string;
  activity: string;
  details: string;
  item: string;
  itemId: string | null;
  level: "campaign" | "adset" | "ad" | "account" | null;
  changedBy: string;
  ok: boolean;
  error?: string;
}

const LEVEL_NAME = { campaign: "Campaign", adset: "Ad set", ad: "Ad" } as const;
type Lvl = keyof typeof LEVEL_NAME;

const ACTOR_LABEL: Record<string, string> = {
  user: "You",
  api: "You (Marketing API)",
  mcp: "You (MCP / AI assistant)",
  cli: "You (Paperbid CLI)",
  system: "Meta",
  scenario: "Paperbid scenario",
};

type P = Record<string, unknown>;
const obj = (v: unknown): P => (v && typeof v === "object" ? (v as P) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");

function entityName(state: SimState, level: Lvl | null, id: string): string {
  const e = level === "campaign" ? state.meta.campaigns[id] : level === "adset" ? state.meta.adSets[id] : level === "ad" ? state.meta.ads[id] : (state.meta.campaigns[id] ?? state.meta.adSets[id] ?? state.meta.ads[id]);
  return e?.name ?? id;
}

function levelOfId(state: SimState, id: string): Lvl | null {
  if (state.meta.campaigns[id]) return "campaign";
  if (state.meta.adSets[id]) return "adset";
  if (state.meta.ads[id]) return "ad";
  return null;
}

function accountOfEntry(state: SimState, e: LogEntry): string | null {
  const p = obj(e.payload);
  if (typeof p.accountId === "string") return p.accountId;
  const ids = [p.campaignId, p.adSetId, p.adId, p.id, ...(Array.isArray(p.ids) ? p.ids : []), ...(e.refs ?? [])].filter((x): x is string => typeof x === "string");
  for (const id of ids) {
    const ent = state.meta.campaigns[id] ?? state.meta.adSets[id] ?? state.meta.ads[id];
    if (ent) return ent.accountId;
  }
  return null;
}

function describeChanges(changes: P): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(changes)) {
    if (k === "budget" && v && typeof v === "object") {
      const b = v as { type?: string; amount?: number };
      parts.push(`${b.type === "LIFETIME" ? "Lifetime" : "Daily"} budget: ${typeof b.amount === "number" ? formatMoney(b.amount) : "updated"}`);
    } else if (k === "name") parts.push(`Name: ${str(v)}`);
    else if (k === "status") parts.push(`Status: ${v === "ACTIVE" ? "Active" : "Inactive"}`);
    else if (k === "bidAmount" && typeof v === "number") parts.push(`Bid amount: ${formatMoney(v)}`);
    else parts.push(k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).trim());
  }
  return parts.join(", ");
}

/** One log entry -> one Activity history row (null if it isn't a Meta account activity). */
export function describeEntry(state: SimState, e: LogEntry): ActivityRow | null {
  if (!e.type.startsWith("meta.")) return null;
  const p = obj(e.payload);
  const changedBy = ACTOR_LABEL[e.actor] ?? e.actor;
  const base = { seq: e.seq, at: e.at, changedBy, ok: e.ok, error: e.error?.message };
  const one = (level: Lvl | null, id: string | undefined, activity: string, details = ""): ActivityRow => ({
    ...base,
    activity,
    details,
    item: id ? entityName(state, level, id) : "",
    itemId: id ?? null,
    level,
  });
  const ref0 = e.refs?.[0];
  const parts = e.type.split(".");
  switch (e.type) {
    case "meta.campaign.create":
    case "meta.campaign.createWithChildren":
      return one("campaign", str(obj(e.payload).campaignId) || ref0, "Campaign created", str(p.name) || str(obj(p.campaign).name));
    case "meta.adset.create":
      return one("adset", ref0, "Ad set created", str(p.name));
    case "meta.ad.create":
      return one("ad", ref0, "Ad created", str(p.name));
    case "meta.campaign.update":
    case "meta.adset.update":
    case "meta.ad.update": {
      const level = (parts[1] === "campaign" ? "campaign" : parts[1] === "adset" ? "adset" : "ad") as Lvl;
      const id = str(p.campaignId) || str(p.adSetId) || str(p.adId);
      const changes = obj(p.changes);
      const draft = p.asDraft !== false && e.actor === "user";
      const key = Object.keys(changes)[0];
      const what = key === "budget" ? "budget" : key === "name" ? "name" : key === "audience" ? "targeting" : key === "creative" ? "creative" : key === "schedule" ? "schedule" : "settings";
      return one(level, id, `${LEVEL_NAME[level]} ${what} ${draft ? "edited (draft)" : "updated"}`, describeChanges(changes));
    }
    case "meta.entities.setStatus": {
      const level = str(p.level) as Lvl;
      const ids = (Array.isArray(p.ids) ? p.ids : []) as string[];
      const on = p.status === "ACTIVE";
      const row = one(level, ids[0], `${LEVEL_NAME[level] ?? "Item"} status updated`, on ? "Inactive → Active" : "Active → Inactive");
      if (ids.length > 1) row.item = `${ids.length} ${LEVEL_NAME[level]?.toLowerCase() ?? "item"}s`;
      return row;
    }
    case "meta.entities.duplicate":
      return one(str(p.level) as Lvl, str(p.id), `${LEVEL_NAME[str(p.level) as Lvl] ?? "Item"} duplicated`, `${Number(p.copies ?? 1)} cop${Number(p.copies ?? 1) === 1 ? "y" : "ies"}`);
    case "meta.entities.archive":
    case "meta.entities.delete": {
      const level = str(p.level) as Lvl;
      const ids = (Array.isArray(p.ids) ? p.ids : []) as string[];
      return one(level, ids[0], `${LEVEL_NAME[level] ?? "Item"} ${e.type.endsWith("archive") ? "archived" : "deleted"}`, ids.length > 1 ? `${ids.length} items` : "");
    }
    case "meta.entities.rename":
      return one(str(p.level) as Lvl, str(p.id), `${LEVEL_NAME[str(p.level) as Lvl] ?? "Item"} name updated`, str(p.name));
    case "meta.drafts.publish": {
      const n = e.refs?.length ?? 0;
      return { ...base, activity: "Changes published", details: n ? `${n} item${n === 1 ? "" : "s"} published` : "Review and publish", item: "", itemId: null, level: null };
    }
    case "meta.drafts.discard":
      return { ...base, activity: "Drafts discarded", details: "", item: "", itemId: null, level: null };
    case "meta.ad.requestReview":
      return one("ad", str(p.adId), "Ad review requested", str(p.reason));
    case "meta.adAccount.setSpendingLimit":
      return { ...base, activity: "Account spending limit updated", details: p.action === "remove" ? "Removed" : p.action === "reset" ? "Reset" : typeof p.amount === "number" ? formatMoney(p.amount) : "", item: "", itemId: null, level: "account" };
    case "meta.budgetSchedule.set":
      return one(str(p.level) as Lvl, str(p.id), "Budget schedule updated");
    default: {
      const id = ref0 ?? (str(p.id) || undefined);
      const level = id ? levelOfId(state, id) : null;
      const noun = parts.slice(1).join(" ").replace(/([A-Z])/g, " $1").toLowerCase();
      return { ...base, activity: noun.charAt(0).toUpperCase() + noun.slice(1), details: "", item: id && level ? entityName(state, level, id) : "", itemId: level ? id ?? null : null, level };
    }
  }
}

export function activityFor(state: SimState, accountId: string, opts: { entityId?: string; includeFailed?: boolean; limit?: number } = {}): ActivityRow[] {
  const out: ActivityRow[] = [];
  for (let i = state.log.length - 1; i >= 0 && out.length < (opts.limit ?? 500); i--) {
    const e = state.log[i]!;
    if (!e.type.startsWith("meta.")) continue;
    if (!opts.includeFailed && !e.ok) continue;
    if (accountOfEntry(state, e) !== accountId) continue;
    const row = describeEntry(state, e);
    if (!row) continue;
    if (opts.entityId) {
      const p = obj(e.payload);
      const touched = [row.itemId, p.campaignId, p.adSetId, p.adId, p.id, ...(Array.isArray(p.ids) ? p.ids : []), ...(e.refs ?? [])];
      if (!touched.includes(opts.entityId)) continue;
    }
    out.push(row);
  }
  return out;
}
