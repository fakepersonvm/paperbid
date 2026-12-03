// Human labels for command-log entries ("meta.campaign.create" -> "Created campaign").
import type { LogEntry, SimState } from "@paperbid/engine";

const VERBS: Record<string, string> = {
  create: "Created",
  add: "Added",
  addFictional: "Added brand",
  update: "Edited",
  edit: "Edited",
  delete: "Deleted",
  remove: "Removed",
  pause: "Paused",
  resume: "Resumed",
  enable: "Enabled",
  publish: "Published",
  duplicate: "Duplicated",
  rename: "Renamed",
  markRead: "Marked read",
  start: "Started",
  submit: "Submitted",
  archive: "Archived",
  setStatus: "Changed status of",
  upload: "Uploaded",
  link: "Linked",
};

const NOUNS: Record<string, string> = {
  adset: "ad set",
  adSet: "ad set",
  adgroup: "ad group",
  adGroup: "ad group",
  assetGroup: "asset group",
  customAudience: "custom audience",
  negativeKeyword: "negative keyword",
};

export function platformOf(type: string): "meta" | "google" | "system" {
  if (type.startsWith("meta.")) return "meta";
  if (type.startsWith("google.")) return "google";
  return "system";
}

const words = (s: string) => NOUNS[s] ?? s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

const CONNECTION_LABEL: Record<string, string> = {
  pixel: "Meta Pixel",
  conversions_api: "Conversions API",
  conversions_api_gateway: "Conversions API Gateway",
  partner_integration: "a partner integration",
  offline_upload: "offline event upload",
  app_sdk: "the app SDK",
};

const nameOf = (v: unknown): string | null => (v && typeof v === "object" && typeof (v as { name?: unknown }).name === "string" ? (v as { name: string }).name : null);

/** Hand-written labels for commands whose generic "verb noun" wording reads like a command name. */
function explicitLabel(type: string, p: Record<string, unknown>, state?: Pick<SimState, "meta">): string | null {
  const datasetName = () => {
    const id = typeof p.datasetId === "string" ? p.datasetId : "";
    const ds = (state?.meta as { datasets?: Record<string, { name?: string }> } | undefined)?.datasets?.[id];
    return ds?.name ? ` "${ds.name}"` : "";
  };
  switch (type) {
    case "meta.campaign.createWithChildren": {
      const n = nameOf(p.campaign);
      return `Created campaign${n ? ` "${n}"` : ""} with ad set and ad`;
    }
    case "meta.dataset.setupConnection": {
      const m = typeof p.method === "string" ? (CONNECTION_LABEL[p.method] ?? p.method.replace(/_/g, " ")) : "data";
      return `Connected ${m} to dataset${datasetName()}`;
    }
    case "meta.dataset.removeConnection":
      return `Turned off a connection on dataset${datasetName()}`;
    case "meta.dataset.setTrackedEvents": {
      const n = Array.isArray(p.events) ? p.events.length : 0;
      return `Updated tracked events${n ? ` (${n} event${n === 1 ? "" : "s"})` : ""} on dataset${datasetName()}`;
    }
    case "meta.media.uploadImage":
      return `Uploaded image${typeof p.name === "string" ? ` "${p.name}"` : ""}`;
    case "meta.media.uploadVideo":
      return `Uploaded video${typeof p.title === "string" ? ` "${p.title}"` : ""}`;
    default:
      return null;
  }
}

export function activityLabel(e: Pick<LogEntry, "type" | "payload">, state?: Pick<SimState, "meta">): string {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  const explicit = explicitLabel(e.type, p, state);
  if (explicit) return explicit;
  const quoted = typeof p.name === "string" ? ` "${p.name}"` : "";
  if (e.type === "account.addFunds" && typeof p.amount === "number") return `Added $${p.amount.toLocaleString("en-US")} in paper money`;
  if (e.type === "account.create") return `Created ad account${quoted}`;
  if (e.type === "settings.update") return "Changed simulator settings";
  if (e.type === "workspace.rename") return `Renamed workspace${quoted}`;
  if (e.type === "brand.addFictional" || e.type === "brand.add") return "Added a brand";
  const parts = e.type.split(".");
  const rest = platformOf(e.type) === "system" ? parts : parts.slice(1);
  const verbKey = rest.at(-1) ?? "";
  const verb = VERBS[verbKey];
  const noun = (verb ? rest.slice(0, -1) : rest).map(words).join(" ");
  if (verb) return `${verb}${noun ? ` ${noun}` : ""}${quoted}`;
  const label = noun || words(verbKey);
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}${quoted}`;
}

export interface ActivityItem<T extends Pick<LogEntry, "type" | "payload" | "ok"> = LogEntry> {
  entry: T;
  label: string;
  /** How many identical consecutive entries this item stands for. */
  count: number;
}

/** Labels entries and collapses identical consecutive ones ("Connected Meta Pixel ... (x2)"). */
export function collapseActivity<T extends Pick<LogEntry, "type" | "payload" | "ok">>(entries: T[], state?: Pick<SimState, "meta">): ActivityItem<T>[] {
  const out: ActivityItem<T>[] = [];
  for (const entry of entries) {
    const label = activityLabel(entry, state);
    const last = out.at(-1);
    if (last && last.label === label && last.entry.ok === entry.ok) last.count++;
    else out.push({ entry, label, count: 1 });
  }
  return out;
}
