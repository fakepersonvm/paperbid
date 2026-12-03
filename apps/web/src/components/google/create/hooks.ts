"use client";
// Shared hooks for Google ui-create surfaces: current account (?ocid=), its Google customer record
// (virtual defaults until the commands team's ensureCustomer() runs), brand, dispatch with
// Google-style error toasts and chaos UI glitches, and URL helpers that keep the account scope.
// OWNER: google ui-create.

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { query as engineQuery, type AdAccount, type CommandResult, type SimError, type SimState } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { toast } from "@/components/ui/toast";
import { uiGlitchFor } from "@/components/shell/engine-compat";
import { simulatedGlitchNote } from "@/components/glitch";
import { emptyGoogleState, ensureCustomer, dateOf, type Brand, type GoogleCustomer, type GoogleState } from "./lib/engine";
import { accountDate } from "@paperbid/engine";

export interface GoogleContext {
  state: SimState | null;
  ready: boolean;
  g: GoogleState;
  accountId: string | null;
  account: AdAccount | null;
  /** Real customer record or Google's defaults for an account that hasn't been touched by a Google command yet. */
  customer: GoogleCustomer | null;
  customerIsVirtual: boolean;
  brand: Brand | null;
  googleAccounts: AdAccount[];
  today: string;
  now: string;
}

/** Google slice with all collections present (older workspaces are upgraded on the next tick). */
export function safeGoogle(state: SimState | null): GoogleState {
  const g = state?.google as Partial<GoogleState> | undefined;
  if (g && (g as { version?: number }).version === 1) return g as GoogleState;
  return { ...emptyGoogleState(), ...(g ?? {}) } as GoogleState;
}

export function virtualCustomer(state: SimState, accountId: string): GoogleCustomer | null {
  const acct = state.accounts[accountId];
  if (!acct || acct.platform !== "google") return null;
  try {
    const fake = { accounts: state.accounts, google: { customers: {} } } as unknown as SimState;
    return ensureCustomer(fake, accountId);
  } catch {
    return null;
  }
}

export function useGoogle(): GoogleContext {
  const { state, ready } = useSim();
  const params = useSearchParams();
  const ocid = params.get("ocid");
  return useMemo(() => {
    const g = safeGoogle(state);
    const googleAccounts = state
      ? Object.values(state.accounts)
          .filter((a) => a.platform === "google")
          .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id)))
      : [];
    // ?ocid is the customer id digits (ui-manage convention); dashed ids are accepted too.
    const account = googleAccounts.find((a) => a.id.replace(/-/g, "") === ocid || a.id === ocid) ?? googleAccounts[0] ?? null;
    const real = account ? g.customers[account.id] : undefined;
    const customer = real ?? (state && account ? virtualCustomer(state, account.id) : null);
    const brand = account && state ? (state.brands[account.brandId] ?? null) : null;
    const now = state?.now ?? "2026-11-30T09:00:00.000Z";
    return { state, ready, g, accountId: account?.id ?? null, account, customer, customerIsVirtual: !real, brand, googleAccounts, today: state && account ? accountDate(state, account.id, now) : dateOf(now), now };
  }, [state, ready, ocid]);
}

/** Build a /google/... href that keeps ?ocid and adds params. */
export function useGHref() {
  const params = useSearchParams();
  const ocid = params.get("ocid")?.replace(/-/g, "") ?? null;
  return useCallback(
    (path: string, extra: Record<string, string | number | null | undefined> = {}) => {
      const sp = new URLSearchParams();
      if (ocid) sp.set("ocid", ocid);
      for (const [k, v] of Object.entries(extra)) if (v !== null && v !== undefined && v !== "") sp.set(k, String(v));
      const q = sp.toString();
      return q ? `${path}?${q}` : path;
    },
    [ocid],
  );
}

export function useGNavigate() {
  const router = useRouter();
  const href = useGHref();
  return useCallback((path: string, extra?: Record<string, string | number | null | undefined>) => router.push(href(path, extra)), [router, href]);
}

/** Read a query param (campaignId, adGroupId, ...). */
export function useParam(name: string): string | null {
  return useSearchParams().get(name);
}

export function useCurrentPath(): string {
  return usePathname();
}

export interface RunOptions {
  /** Success toast title (omit for none). */
  success?: string;
  successDescription?: string;
  /** Surface for chaos UI glitches ("google.save" / "google.publish"). */
  surface?: "save" | "publish" | "action";
  /** Don't toast errors (caller shows them inline). */
  quietErrors?: boolean;
}

/** Friendly message for commands the parallel teams haven't shipped yet. */
function describeError(e: SimError, type: string): { title: string; description: string } {
  if (e.code === "unknown_command") return { title: "Not available yet", description: `The simulator doesn't support "${type}" yet. Your change wasn't saved.` };
  const code = e.platformCode ? ` (${e.platformCode})` : "";
  return { title: e.title ?? (e.transient ? "Something went wrong" : "Couldn't save your changes"), description: `${e.message}${code}` };
}

/** Dispatch a Google command and surface errors the way Google Ads does (toast or inline via returned error). */
export function useGRun() {
  const { dispatch, state } = useSim();
  return useCallback(
    async <T = unknown,>(type: string, payload: unknown, opts: RunOptions = {}): Promise<CommandResult<T>> => {
      const r = await dispatch<T>({ type, payload });
      if (!r.ok && r.error) {
        if (!opts.quietErrors || r.error.code === "unknown_command" || r.error.transient) {
          const d = describeError(r.error, type);
          toast({ title: d.title, description: `${d.description}${r.error.transient ? simulatedGlitchNote(state) : ""}`, variant: "error" });
        }
        return r;
      }
      const glitch = opts.surface ? uiGlitchFor(state, `google.${opts.surface}`, `${type}:${r.state.log.length}`) : null;
      if (glitch && glitch.kind === "ui_toast_error") {
        toast({ title: "An error occurred", description: `An error occurred and your changes couldn't be saved. Please try again.${simulatedGlitchNote(state)}`, variant: "error" });
        return r;
      }
      if (opts.success) toast({ title: opts.success, description: opts.successDescription, variant: "success" });
      return r;
    },
    [dispatch, state],
  );
}

/** Run an engine query; returns null when the query isn't registered yet or rejects. */
export function safeQuery<T>(state: SimState | null, name: string, params: unknown): T | null {
  if (!state) return null;
  try {
    return engineQuery<T>(state, name, params);
  } catch {
    return null;
  }
}

/** Map a command error to an inline field error when its `field` matches a prefix. */
export function fieldError(err: SimError | null | undefined, field: string): string | null {
  if (!err?.field) return null;
  return err.field === field || err.field.startsWith(field + ".") ? err.message : null;
}
