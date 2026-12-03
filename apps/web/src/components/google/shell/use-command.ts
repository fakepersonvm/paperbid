"use client";
// Dispatch Google Ads commands from the UI with platform-shaped feedback. OWNER: google ui-manage.
//  - transient errors (chaos) -> "An error occurred" toast with Try again (re-dispatches the same command)
//  - validation errors -> toast with Google's message + error enum (callers may also show it inline via the result)
//  - success -> success toast, unless a ui_toast_error glitch is active (then the generic error toast shows although it saved)
//  - ui_spinner_hang -> the shell's useHangingAction wait/retry before dispatching (never double-applies)

import { useCallback } from "react";
import type { Command, CommandResult } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { toast } from "@/components/ui/toast";
import { useGlitchToast, useHangingAction, type HangingActionState } from "@/components/glitch";

export interface RunOptions {
  /** Success toast title. Omit for silent success. */
  success?: string;
  successDescription?: string;
}

export function errorToast(r: CommandResult, retry?: () => void) {
  const e = r.error;
  if (!e) return;
  if (e.transient) {
    toast({ title: "An error occurred", description: e.message || "Something went wrong. Please try again later.", variant: "error", action: retry ? { label: "Try again", onClick: retry } : undefined });
    return;
  }
  if (e.code === "unknown_command") {
    toast({ title: "This action isn't available yet", description: `${e.message}. The simulator hasn't implemented it yet.`, variant: "warning" });
    return;
  }
  toast({ title: e.title ?? "Your change wasn't saved", description: `${e.message}${e.platformCode ? ` (${e.platformCode})` : ""}`, variant: "error" });
}

/** run(cmd | cmd[]) -> results. Multiple commands run in order and stop at the first failure (like a bulk edit). */
export function useGoogleCommand(surface: string): { run: (cmds: Command | Command[], opts?: RunOptions) => Promise<CommandResult[] | undefined>; hang: HangingActionState } {
  const { dispatch } = useSim();
  const showToast = useGlitchToast(surface);
  const hang = useHangingAction(surface);
  const { run: hangRun } = hang;

  const run = useCallback(
    async (cmds: Command | Command[], opts: RunOptions = {}) => {
      const list = (Array.isArray(cmds) ? cmds : [cmds]).map((c) => ({ ...c, actor: c.actor ?? ("user" as const) }));
      const exec = async (): Promise<CommandResult[]> => {
        const results: CommandResult[] = [];
        for (const c of list) {
          const r = await dispatch(c);
          results.push(r);
          if (!r.ok) {
            errorToast(r, () => void exec());
            return results;
          }
        }
        if (opts.success) showToast({ title: opts.success, description: opts.successDescription, variant: "success" });
        return results;
      };
      return hangRun(exec);
    },
    [dispatch, showToast, hangRun],
  );

  return { run, hang };
}
