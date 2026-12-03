"use client";
// Add paper money to an ad account (account.addFunds). Shared by the sim bar, /home and /settings.

import { useState } from "react";
import type { AdAccount } from "@paperbid/engine";
import { useSim } from "@/lib/sim/provider";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { fmtMoney } from "./format";

const PRESETS = [500, 1_000, 5_000, 10_000];

export function AddFundsDialog({ account, open, onClose }: { account: AdAccount | null; open: boolean; onClose: () => void }) {
  const { dispatch } = useSim();
  const [amount, setAmount] = useState("1000");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const value = Number(amount.replace(/[$,\s]/g, ""));

  const submit = async () => {
    if (!account) return;
    if (!Number.isFinite(value) || value <= 0) return setError("Enter an amount greater than $0.");
    if (value > 10_000_000) return setError("You can add up to $10,000,000 at a time.");
    setSaving(true);
    const r = await dispatch<{ balance: number }>({ type: "account.addFunds", payload: { accountId: account.id, amount: value } });
    setSaving(false);
    if (!r.ok) return setError(r.error?.message ?? "Couldn't add funds.");
    toast({ title: "Funds added", description: `${fmtMoney(value)} of paper money added to ${account.name}. New balance ${fmtMoney(r.data?.balance)}.`, variant: "success" });
    setError(null);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Add paper money"
      description={account ? `${account.name} · ${account.platform === "meta" ? "Meta Ads" : "Google Ads"} (simulated)` : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="money" loading={saving} onClick={() => void submit()}>
            Add {Number.isFinite(value) && value > 0 ? fmtMoney(value) : "funds"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {account && (
          <p className="ps-tnum text-sm text-ps-ink-2">
            Current balance <span className="font-semibold text-ps-ink">{fmtMoney(account.balance)}</span>
            {account.status === "unsettled" && <span className="text-ps-alert"> · Delivery is stopped until you add funds.</span>}
          </p>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Preset amounts">
          {PRESETS.map((p) => (
            <Button key={p} size="sm" variant={value === p ? "primary" : "secondary"} onClick={() => setAmount(String(p))} aria-pressed={value === p}>
              {fmtMoney(p).replace(".00", "")}
            </Button>
          ))}
        </div>
        <Field label="Amount" error={error} hint="Paper money is pretend. It never touches a real card or bank.">
          {(p) => <Input {...p} prefix="$" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}
        </Field>
      </form>
    </Dialog>
  );
}
