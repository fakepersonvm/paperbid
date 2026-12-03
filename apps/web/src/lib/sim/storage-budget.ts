// Browser storage budget: how much space the workspaces take, and when to warn.
// Pure (node --test covers it). Inputs come from the "paperbid:meta:*" records and
// navigator.storage.estimate() (usage / quota; not available in every browser).
//
// Why warn at all: hosted mode keeps every workspace in this browser's IndexedDB. Browsers cap an
// origin's storage (Chrome and Firefox: a share of free disk; Safari asks or evicts after about
// 1 GB, and evicts script-written data of sites not visited for 7 days unless the site is
// installed or storage is persistent). A busy 90-day workspace is about 3 MB packed (6 MB as
// UTF-16 in IndexedDB), so a learner with many long workspaces can get close on small devices.
// Sources: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
//          https://webkit.org/blog/14403/updates-to-storage-policy/  (checked 2026-11-30)
// OWNER: shell team.

import type { WorkspaceMeta } from "./persist.ts";

export const STORAGE_LIMITS = {
  /** One workspace above this (stored bytes) is unusually large: suggest exporting / deleting. */
  workspaceWarnBytes: 16 * 1024 * 1024,
  /** All workspaces together above this get a warning even when the quota is unknown. */
  totalWarnBytes: 150 * 1024 * 1024,
  /** Share of the browser quota (usage / quota) that triggers a warning, and an urgent one. */
  quotaWarnRatio: 0.5,
  quotaCriticalRatio: 0.8,
} as const;

export type StorageLevel = "ok" | "warn" | "critical";

export interface StorageAssessment {
  level: StorageLevel;
  totalBytes: number;
  usageBytes: number | null;
  quotaBytes: number | null;
  /** Workspaces sorted largest first. */
  workspaces: WorkspaceMeta[];
  /** Workspaces over workspaceWarnBytes. */
  oversized: WorkspaceMeta[];
  /** Plain-language reasons (empty when ok). */
  messages: string[];
}

export function formatStorageBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

export function assessStorage(input: { workspaces: WorkspaceMeta[]; usage?: number | null; quota?: number | null; saveFailed?: boolean }): StorageAssessment {
  const workspaces = [...input.workspaces].sort((a, b) => b.bytes - a.bytes);
  const totalBytes = workspaces.reduce((a, w) => a + w.bytes, 0);
  const usage = input.usage ?? null;
  const quota = input.quota && input.quota > 0 ? input.quota : null;
  const oversized = workspaces.filter((w) => w.bytes > STORAGE_LIMITS.workspaceWarnBytes);
  const messages: string[] = [];
  let level: StorageLevel = "ok";
  const bump = (l: StorageLevel) => {
    if (l === "critical" || (l === "warn" && level === "ok")) level = l;
  };
  if (input.saveFailed) {
    bump("critical");
    messages.push("The browser refused to save your latest changes because storage is full. Export, then delete workspaces you no longer need.");
  }
  const used = Math.max(usage ?? 0, totalBytes);
  if (quota) {
    const ratio = used / quota;
    if (ratio >= STORAGE_LIMITS.quotaCriticalRatio) {
      bump("critical");
      messages.push(`Paperbid is using ${Math.round(ratio * 100)}% of the storage this browser allows (${formatStorageBytes(used)} of ${formatStorageBytes(quota)}). New saves may fail.`);
    } else if (ratio >= STORAGE_LIMITS.quotaWarnRatio) {
      bump("warn");
      messages.push(`Paperbid is using ${Math.round(ratio * 100)}% of the storage this browser allows (${formatStorageBytes(used)} of ${formatStorageBytes(quota)}).`);
    }
  }
  if (totalBytes > STORAGE_LIMITS.totalWarnBytes) {
    bump("warn");
    messages.push(`Your ${workspaces.length} workspaces take ${formatStorageBytes(totalBytes)} in this browser.`);
  }
  if (oversized.length) {
    bump("warn");
    messages.push(`${oversized.map((w) => `"${w.name}"`).join(", ")} ${oversized.length === 1 ? "is" : "are"} unusually large (over ${formatStorageBytes(STORAGE_LIMITS.workspaceWarnBytes)}).`);
  }
  return { level, totalBytes, usageBytes: usage, quotaBytes: quota, workspaces, oversized, messages };
}

/** Workspaces to suggest removing to get back under the warning line: the largest non-current
 * ones first, until the remaining total is under the limit (and under half the quota if known). */
export function pruneSuggestions(a: StorageAssessment, currentId: string): WorkspaceMeta[] {
  if (a.level === "ok") return [];
  const target = Math.min(STORAGE_LIMITS.totalWarnBytes, a.quotaBytes ? a.quotaBytes * STORAGE_LIMITS.quotaWarnRatio : Infinity);
  let total = Math.max(a.totalBytes, a.usageBytes ?? 0);
  const out: WorkspaceMeta[] = [];
  for (const w of a.workspaces) {
    if (total <= target && !a.oversized.includes(w)) continue;
    if (w.id === currentId) continue;
    out.push(w);
    total -= w.bytes;
  }
  return out;
}

/** True for the DOMException a full IndexedDB / storage quota throws. */
export function isQuotaError(e: unknown): boolean {
  const name = (e as { name?: unknown } | null)?.name;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}
