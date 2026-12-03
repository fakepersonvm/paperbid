// Meta billing helpers shared by the Billing hub and Account overview.
//
// The engine bills a Meta ad account in one of two ways (packages/engine/src/meta/delivery/billing.ts):
// - Prepaid funds / manual payments: spend is deducted from available funds as ads run. No billing
//   threshold, no monthly bill. This is the default for paper money, so the UI must not describe
//   threshold charges for these accounts.
// - Automatic payments with a card / PayPal / bank account: charged at the billing threshold and on
//   the monthly billing date.
// Source (verified 2026-11): https://www.facebook.com/business/help/716180208457684 (billing
// thresholds; prepaid funds / manual payment accounts have no threshold and spend from added funds).

import { filterStats, meta, type SimState } from "@paperbid/engine";

type MetaAdAccountSettings = meta.MetaAdAccountSettings;
type MetaBillingTransaction = meta.MetaBillingTransaction;

/**
 * True when the account pays from prepaid funds / ad credit (no threshold charges). Delegates to the
 * engine's meta.isPrepaid(); an account whose Meta settings aren't set up yet counts as prepaid,
 * because paper money starts as prepaid funds.
 */
export function isPrepaidAccount(s: MetaAdAccountSettings | null | undefined): boolean {
  return !s || meta.isPrepaid(s);
}

/** Ledger label for an engine prepaid_funding row: "Funds added", plus its description if any. */
export function fundingLabel(t: Pick<MetaBillingTransaction, "description">): string {
  return t.description ? `Funds added (${t.description.toLowerCase()})` : "Funds added";
}

export interface PrepaidLedgerRow {
  id: string;
  /** ISO date-time (funds) or the spend day at 23:59 (spend). */
  at: string;
  kind: "funds_added" | "ad_spend" | "refund" | "credit";
  label: string;
  /** Positive for funds in, negative for spend. */
  amount: number;
  /** Available funds after this row. */
  balanceAfter: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Prepaid ledger: funds added (opening paper money, Add funds), daily ad spend, refunds and credits,
 * oldest first, with a running "Available funds" balance that ends at the account's balance.
 *
 * Funding comes from engine `prepaid_funding` transactions when present; otherwise it is rebuilt from
 * the command log (`account.create` startingFunds, `account.addFunds`). Anything the log no longer
 * holds (it is bounded) is folded into the opening funds row, so the ledger always reconciles:
 * sum(amounts) == account.balance.
 */
export function prepaidLedger(state: SimState, accountId: string): PrepaidLedgerRow[] {
  const acct = state.accounts[accountId];
  if (!acct) return [];
  const settings = (state.meta?.accounts as Record<string, MetaAdAccountSettings | undefined> | undefined)?.[accountId];
  const engineTx: MetaBillingTransaction[] = settings?.billing.transactions ?? [];
  const rows: Array<Omit<PrepaidLedgerRow, "balanceAfter">> = [];

  const fundingTx = engineTx.filter((t) => t.kind === "prepaid_funding" && t.status === "paid");
  if (fundingTx.length > 0) {
    // The engine prepends transactions (newest first); walk oldest first so same-time rows keep their order.
    for (const t of [...fundingTx].reverse()) rows.push({ id: t.id, at: t.at, kind: "funds_added", label: fundingLabel(t), amount: t.amount });
  } else {
    for (const l of state.log) {
      if (!l.ok) continue;
      const p = (l.payload ?? {}) as Record<string, unknown>;
      if (l.type === "account.create" && l.refs?.[0] === accountId && typeof p.startingFunds === "number")
        rows.push({ id: `log-${l.seq}`, at: l.at, kind: "funds_added", label: "Funds added (opening paper money)", amount: p.startingFunds });
      else if (l.type === "account.addFunds" && p.accountId === accountId && typeof p.amount === "number")
        rows.push({ id: `log-${l.seq}`, at: l.at, kind: "funds_added", label: "Funds added", amount: p.amount });
    }
  }
  for (const t of engineTx) {
    if (t.status !== "paid") continue;
    if (t.kind === "refund") rows.push({ id: t.id, at: t.at, kind: "refund", label: "Refund", amount: t.amount });
    if (t.kind === "credit") rows.push({ id: t.id, at: t.at, kind: "credit", label: "Ad credit", amount: t.amount });
  }

  // Daily spend from delivery rows (truth, not delayed: funds are deducted as ads run).
  const byDay = new Map<string, number>();
  for (const r of filterStats(state, { platform: "meta", accountId, respectDelay: false })) byDay.set(r.date, (byDay.get(r.date) ?? 0) + (r.metrics.spend ?? 0));
  const spendRows = [...byDay.entries()].filter(([, v]) => v > 0.004).map(([date, v]) => ({ date, v: r2(v) }));
  // Rounding per day can drift a few cents from the account's lifetime total: put the remainder on the last day.
  const spendSum = r2(spendRows.reduce((a, x) => a + x.v, 0));
  const drift = r2(acct.amountSpent - spendSum);
  if (spendRows.length > 0 && Math.abs(drift) < 1) spendRows.sort((a, b) => a.date.localeCompare(b.date)).at(-1)!.v = r2(spendRows.at(-1)!.v + drift);
  for (const s of spendRows) rows.push({ id: `spend-${s.date}`, at: `${s.date}T23:59:59.000Z`, kind: "ad_spend", label: "Ad spend", amount: -s.v });

  // Reconcile: whatever funding the log no longer shows goes into the opening row.
  const sum = r2(rows.reduce((a, x) => a + x.amount, 0));
  const missing = r2(acct.balance - sum);
  if (Math.abs(missing) >= 0.01) {
    const opening = rows.find((x) => x.kind === "funds_added");
    if (opening && missing > 0 && opening.label.startsWith("Funds added (opening")) opening.amount = r2(opening.amount + missing);
    else rows.push({ id: "opening", at: acct.createdAt, kind: missing > 0 ? "funds_added" : "ad_spend", label: missing > 0 ? "Funds added (opening paper money)" : "Adjustment", amount: missing });
  }

  // Stable sort: same-time rows keep log order, with funds before spend.
  const rank = (k: PrepaidLedgerRow["kind"]) => (k === "ad_spend" ? 1 : 0);
  rows.sort((a, b) => a.at.localeCompare(b.at) || rank(a.kind) - rank(b.kind));
  let bal = 0;
  return rows.map((x) => {
    bal = r2(bal + x.amount);
    return { ...x, balanceAfter: bal };
  });
}
