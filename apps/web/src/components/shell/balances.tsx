"use client";
// Paper money balances per ad account, with add-funds. Compact in the sim bar.

import { useState } from "react";
import { Plus, Wallet } from "lucide-react";
import type { AdAccount } from "@paperbid/engine";
import { useSimSelector } from "@/lib/sim/provider";
import { Popover } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { AddFundsDialog } from "./add-funds";
import { fmtMoney, fmtMoney0 } from "./format";

export const PLATFORM_LABEL = { meta: "Meta Ads", google: "Google Ads" } as const;

export function accountStatusTone(a: AdAccount) {
  if (a.status === "active") return a.balance < 50 ? "warn" : "money";
  if (a.status === "unsettled" || a.status === "disabled" || a.status === "closed") return "alert";
  return "neutral";
}

const STATUS_LABEL: Record<AdAccount["status"], string> = {
  active: "Active",
  unsettled: "Unsettled: add funds",
  disabled: "Disabled",
  pending_review: "Pending review",
  closed: "Closed",
};
export const accountStatusLabel = (a: AdAccount) => (a.status === "active" && a.balance < 50 ? "Low balance" : STATUS_LABEL[a.status]);

export function Balances() {
  const accounts = useSimSelector((s) => Object.values(s.accounts));
  const [funding, setFunding] = useState<AdAccount | null>(null);
  if (!accounts) return null;
  const total = accounts.reduce((a, x) => a + x.balance, 0);
  const trouble = accounts.some((a) => a.status !== "active" || a.balance < 50);

  return (
    <>
      <Popover
        label="Paper money balances"
        align="end"
        trigger={(p) => (
          <button
            type="button"
            {...p}
            className="ps-focus ps-tnum inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-ps-bar-ink hover:bg-ps-bar-2"
          >
            <Wallet className={cn("size-3.5", trouble ? "text-ps-alert" : "text-ps-money")} aria-hidden="true" />
            <span className="sr-only">Paper money: {accounts.length ? fmtMoney0(total) : "no accounts"}</span>
            <span aria-hidden="true" className="hidden min-[420px]:inline">{accounts.length ? fmtMoney0(total) : "No accounts"}</span>
            {trouble && <span className="size-1.5 rounded-full bg-ps-alert" aria-label="An account needs attention" />}
          </button>
        )}
      >
        {(close) => (
          <div className="flex flex-col">
            <div className="border-b border-ps-rule px-4 py-3">
              <p className="font-semibold">Paper money</p>
              <p className="text-sm text-ps-ink-2">Pretend funds your simulated ads spend. When an account hits $0, its ads stop delivering, just like a failed payment.</p>
            </div>
            {accounts.length === 0 ? (
              <div className="p-4">
                <ButtonLink href="/onboarding" variant="primary" size="sm" onClick={close}>
                  Set up ad accounts
                </ButtonLink>
              </div>
            ) : (
              <ul className="divide-y divide-ps-rule">
                {accounts.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a.name}</p>
                      <p className="truncate text-xs text-ps-ink-3">
                        {PLATFORM_LABEL[a.platform]} · {a.id}
                      </p>
                      <Badge tone={accountStatusTone(a)} className="mt-1">
                        {accountStatusLabel(a)}
                      </Badge>
                    </div>
                    <div className="text-right">
                      <p className="ps-tnum text-sm font-semibold">{fmtMoney(a.balance)}</p>
                      <button
                        type="button"
                        className="ps-focus mt-0.5 inline-flex items-center gap-0.5 rounded text-xs font-semibold text-ps-money hover:underline"
                        onClick={() => {
                          close();
                          setFunding(a);
                        }}
                      >
                        <Plus className="size-3" aria-hidden="true" /> Add funds
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Popover>
      <AddFundsDialog account={funding} open={!!funding} onClose={() => setFunding(null)} />
    </>
  );
}
