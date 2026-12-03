"use client";
// Account selection for the simulated Ads Manager. OWNER: meta ui-manage.
// Contract (docs/platforms/meta.md 6.3): useMetaAccountId() reads ?act=<digits> like Ads Manager and
// falls back to the first Meta ad account in the workspace. ui-create may import this read-only.

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSimSelector } from "@/lib/sim/provider";
import { accountFromAct, actParam } from "./engine";

/** Meta ad account ids in the workspace, in creation order. */
export function useMetaAccountIds(): string[] {
  const ids = useSimSelector((s) =>
    Object.values(s.accounts)
      .filter((a) => a.platform === "meta")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((a) => a.id)
      .join("|"),
  );
  return ids ? ids.split("|") : [];
}

/** The selected Meta ad account ("act_...") or null when the workspace has none. */
export function useMetaAccountId(): string | null {
  const params = useSearchParams();
  const ids = useMetaAccountIds();
  const act = params.get("act");
  if (act) {
    const id = accountFromAct(act);
    if (ids.includes(id)) return id;
  }
  return ids[0] ?? null;
}

/** Build an in-app Meta href that keeps ?act= (and optional extra params). */
export function metaHref(path: string, accountId: string | null, extra: Record<string, string | null | undefined> = {}): string {
  const qs = new URLSearchParams();
  if (accountId) qs.set("act", actParam(accountId));
  for (const [k, v] of Object.entries(extra)) if (v) qs.set(k, v);
  const q = qs.toString();
  return q ? `${path}?${q}` : path;
}

/** Update query params on the current route without scrolling (shallow, like Ads Manager). */
export function useSetParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return useCallback(
    (changes: Record<string, string | null | undefined>, opts: { path?: string; replace?: boolean } = {}) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (v === null || v === undefined || v === "") next.delete(k);
        else next.set(k, v);
      }
      const q = next.toString();
      const href = `${opts.path ?? pathname}${q ? `?${q}` : ""}`;
      if (opts.replace) router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    },
    [router, pathname, params],
  );
}
