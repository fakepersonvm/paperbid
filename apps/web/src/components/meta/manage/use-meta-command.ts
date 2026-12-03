"use client";
// Dispatch Meta engine commands from Ads Manager surfaces and show results the way Ads Manager
// does. OWNER: meta ui-manage.
// - Errors are shown exactly as the engine returns them (title + message), as an error toast.
// - Transient errors (chaos) get a "Try again" button that re-dispatches the same command
//   (docs/policy-and-chaos.md 2.2).
// - Success goes through the shell's glitch toast, so ui_toast_error incidents show
//   "Something went wrong" even though the change applied (like the real thing).

import { useCallback, useEffect, useRef } from "react";
import type { Command, CommandResult, SimError } from "@paperbid/engine";
import { useSim, useSimState } from "@/lib/sim/provider";
import { toast, type ToastInput } from "@/components/ui/toast";
import { glitchToast } from "@/components/glitch";

export interface RunOptions {
  /** Success toast (omit for silent success, e.g. inline edits). */
  success?: ToastInput | ((data: unknown) => ToastInput | undefined);
  /** Glitch surface for ui_toast_error (default "meta.<area>.action"). */
  surface?: string;
  /** Don't toast errors (caller renders them inline). */
  silentError?: boolean;
}

export function errorToast(error: SimError, retry?: () => void) {
  toast({
    title: error.title ?? "Something went wrong",
    description: error.message,
    variant: "error",
    durationMs: error.transient ? 12000 : 8000,
    action: error.transient && retry ? { label: "Try again", onClick: retry } : undefined,
  });
}

export function useMetaCommand() {
  const { dispatch } = useSim();
  const state = useSimState();
  const self = useRef<((cmd: Command, opts?: RunOptions) => Promise<unknown>) | null>(null);
  const run = useCallback(
    async <T = unknown>(cmd: Command, opts: RunOptions = {}): Promise<CommandResult<T>> => {
      const res = await dispatch<T>(cmd);
      if (!res.ok) {
        if (res.error && !opts.silentError) errorToast(res.error, () => void self.current?.(cmd, opts));
        return res;
      }
      const success = typeof opts.success === "function" ? opts.success(res.data) : opts.success;
      glitchToast(res.state ?? state, opts.surface ?? `meta.${cmd.type.split(".")[1] ?? "ads"}.action`, success, String(res.state?.log.at(-1)?.seq ?? ""));
      return res;
    },
    [dispatch, state],
  );
  useEffect(() => {
    self.current = run;
  }, [run]);
  return run;
}
