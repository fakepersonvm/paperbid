"use client";
// Storage health for browser mode: a slim banner under the sim bar when this browser's storage is
// close to full or a save failed, and the hook Settings > Storage uses for its meter.
// OWNER: shell team.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useClientStatus, useSim } from "@/lib/sim/provider";
import { assessStorage, type StorageAssessment } from "@/lib/sim/storage-budget";

/** Measures workspaces + browser quota. Re-measures when the workspace changes and on refresh(). */
export function useStorageAssessment(): { assessment: StorageAssessment | null; refresh: () => void } {
  const { client, state } = useSim();
  const { saveError } = useClientStatus();
  const [assessment, setAssessment] = useState<StorageAssessment | null>(null);
  const [tick, setTick] = useState(0);
  const id = state?.id;
  const quotaFailed = !!saveError?.quota;
  useEffect(() => {
    let live = true;
    client.storageInfo().then(
      (info) => {
        if (live && info) setAssessment(assessStorage({ ...info, saveFailed: quotaFailed }));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [client, id, tick, quotaFailed]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { assessment, refresh };
}

export function StorageWarning() {
  const { saveError } = useClientStatus();
  const { assessment } = useStorageAssessment();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const message = saveError?.message ?? (assessment && assessment.level !== "ok" ? assessment.messages[0] : null);
  if (!message || dismissed === message) return null;
  const urgent = !!saveError || assessment?.level === "critical";
  return (
    <div
      role={urgent ? "alert" : "status"}
      className={`ps-surface flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-3 py-1.5 text-[13px] ${
        urgent ? "border-ps-alert/40 bg-ps-alert text-white" : "border-ps-rule bg-ps-marker text-ps-marker-ink"
      }`}
    >
      <p className="min-w-0">
        <span className="font-semibold">{urgent ? "Storage problem: " : "Storage is filling up: "}</span>
        {message}
      </p>
      <span className="flex shrink-0 items-center gap-3">
        <Link href="/settings#storage" className="ps-focus rounded font-semibold underline underline-offset-2">
          Manage storage
        </Link>
        {!urgent && (
          <button type="button" className="ps-focus rounded underline underline-offset-2" onClick={() => setDismissed(message)}>
            Dismiss
          </button>
        )}
      </span>
    </div>
  );
}
