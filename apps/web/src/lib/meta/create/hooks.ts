"use client";
// OWNER: meta ui-create. Hooks shared by the simulated Meta creation/setup surfaces.
//   useMetaAct()          -> { accountId, accounts }  (reads ?act=, falls back to the first Meta account)
//   useMetaHref()         -> (path, extra?) => "/meta/...?act=<digits>&..."
//   safeQuery(...)        -> engine query that returns null instead of throwing (other teams' queries
//                            may not exist yet; every caller has a local fallback)
//   useMetaRun()          -> dispatch helper that toasts platform-shaped errors and honors ui_toast_error
//   useMetaAccountData()  -> account + Meta settings + business + brand + assets for one ad account
// NOTE: ui-manage owns `useMetaAccountId` in lib/meta/manage/account.ts; until it lands, useMetaAct is the
// ui-create equivalent with the same behavior (see docs/platforms/meta.md 6.2).

import { useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { AdAccount, Command, CommandResult, SimError, SimState } from "@paperbid/engine";
import { useSim, useSimState } from "@/lib/sim/provider";
import { toast } from "@/components/ui/toast";
import { glitchToast, simulatedGlitchNote } from "@/components/glitch";
import { accountFromAct, actParam, type MetaBusiness, type MetaAdAccountSettings, type MetaPage, type MetaInstagramAccount, type MetaDataset, type MetaApp } from "./engine";
import type { Brand } from "@paperbid/engine";
import { safeQuery } from "./query";

export function metaAccounts(state: SimState | null): AdAccount[] {
  if (!state) return [];
  return Object.values(state.accounts)
    .filter((a) => a.platform === "meta")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Ad account from `?act=` (digits, like Ads Manager), else the first Meta account. */
export function useMetaAct(): { accountId: string | null; accounts: AdAccount[]; ready: boolean } {
  const params = useSearchParams();
  const state = useSimState();
  const act = params.get("act");
  return useMemo(() => {
    const accounts = metaAccounts(state);
    if (act) {
      const id = accountFromAct(act);
      if (accounts.some((a) => a.id === id)) return { accountId: id, accounts, ready: state !== null };
    }
    return { accountId: accounts[0]?.id ?? null, accounts, ready: state !== null };
  }, [state, act]);
}

/** Build a /meta link that keeps the selected ad account. */
export function metaHref(accountId: string | null, path: string, extra?: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  if (accountId) q.set("act", actParam(accountId));
  for (const [k, v] of Object.entries(extra ?? {})) if (v !== null && v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return `${path}${s ? `?${s}` : ""}`;
}

export function useMetaHref(): (path: string, extra?: Record<string, string | number | null | undefined>) => string {
  const { accountId } = useMetaAct();
  return useCallback((path, extra) => metaHref(accountId, path, extra), [accountId]);
}

export { safeQuery };

/** Memoized safeQuery against the live state. */
export function useSafeQuery<T>(name: string, params: unknown, enabled = true): T | null {
  const state = useSimState();
  const key = JSON.stringify(params ?? null);
  return useMemo(() => (enabled ? safeQuery<T>(state, name, JSON.parse(key)) : null), [state, name, key, enabled]);
}

export interface RunOptions {
  /** Success toast title (ui_toast_error may replace it with a generic error, like the real thing). */
  success?: string;
  successDescription?: string;
  /** Glitch surface for ui_toast_error, default "meta.<area>.save". */
  surface?: string;
  /** Don't toast errors (caller renders them inline). */
  quiet?: boolean;
}

export function errorText(e: SimError | undefined): string {
  if (!e) return "Something went wrong. Please try again.";
  return e.message;
}

/** dispatch() with Ads Manager-style feedback. */
export function useMetaRun() {
  const { dispatch } = useSim();
  const state = useSimState();
  return useCallback(
    async <T = unknown,>(cmd: Command, opts: RunOptions = {}): Promise<CommandResult<T>> => {
      let r: CommandResult<T>;
      try {
        r = await dispatch<T>(cmd);
      } catch (e) {
        const error: SimError = { code: "internal", message: (e as Error).message || "Network error", title: "Something went wrong" };
        if (!opts.quiet) toast({ title: error.title!, description: error.message, variant: "error" });
        return { ok: false, state: state as SimState, error };
      }
      if (!r.ok) {
        if (!opts.quiet) {
          const unknown = r.error?.code === "unknown_command";
          toast({
            title: unknown ? "Not available yet" : r.error?.title ?? "Something went wrong",
            description: unknown ? `This simulated action (${cmd.type}) isn't available in this build yet.` : `${errorText(r.error)}${r.error?.transient ? simulatedGlitchNote(state) : ""}`,
            variant: "error",
          });
        }
      } else if (opts.success) {
        glitchToast(r.state, opts.surface ?? "meta.action.save", { title: opts.success, description: opts.successDescription, variant: "success" });
      }
      return r;
    },
    [dispatch, state],
  );
}

export interface MetaAccountData {
  account: AdAccount;
  settings: MetaAdAccountSettings | null;
  business: MetaBusiness | null;
  brand: Brand | null;
  pages: MetaPage[];
  instagramAccounts: MetaInstagramAccount[];
  datasets: MetaDataset[];
  apps: MetaApp[];
}

export function accountData(state: SimState | null, accountId: string | null): MetaAccountData | null {
  if (!state || !accountId) return null;
  const account = state.accounts[accountId];
  if (!account) return null;
  const meta = state.meta;
  const settings = meta?.accounts?.[accountId] ?? null;
  const business = settings ? meta.businesses[settings.businessId] ?? null : Object.values(meta?.businesses ?? {}).find((b) => b.adAccountIds.includes(accountId)) ?? null;
  const brand = state.brands[account.brandId] ?? null;
  const pages = business ? business.pageIds.map((id) => meta.pages[id]).filter((p): p is MetaPage => !!p) : [];
  const instagramAccounts = business ? business.instagramAccountIds.map((id) => meta.instagramAccounts[id]).filter((p): p is MetaInstagramAccount => !!p) : [];
  const datasets = Object.values(meta?.datasets ?? {}).filter((d) => d.accountIds.includes(accountId) || (business && d.businessId === business.id));
  const apps = business ? business.appIds.map((id) => meta.apps[id]).filter((a): a is MetaApp => !!a) : [];
  return { account, settings, business, brand, pages, instagramAccounts, datasets, apps };
}

export function useMetaAccountData(accountId: string | null): MetaAccountData | null {
  const state = useSimState();
  return useMemo(() => accountData(state, accountId), [state, accountId]);
}
