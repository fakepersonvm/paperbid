"use client";
// OWNER: meta ui-create. Billing and payments (Billing hub): Payment activity (transactions,
// unbilled spend, next bill, threshold), Payment methods (paper money prepaid funds, simulated cards
// that can be set to fail), Payment settings (automatic vs manual payments, account spending limit:
// change / reset / remove, minimum $100).
// Sources (verified 2026-11): https://www.facebook.com/business/help/716180208457684 (billing
// thresholds), https://www.facebook.com/business/help/1149577085163683 (account spending limit).

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CreditCard, Landmark, PiggyBank, Plus, Wallet } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData, useMetaRun, metaHref } from "@/lib/meta/create/hooks";
import { fmtDate, fmtDateTime, money } from "@/lib/meta/create/format";
import { ACCOUNT_SPENDING_LIMIT, BILLING, PAYMENT_METHOD_LABELS, PAYMENT_METHOD_TYPES, type MetaPaymentMethodType } from "@/lib/meta/create/engine";
import { isPrepaidAccount, prepaidLedger } from "@/lib/meta/billing";
import { AccountGate, Card, LinkTabs, MetaToolPage } from "../ui/page-shell";
import { KV, MBadge, MBanner, MButton, MCheckbox, MDialog, MField, MInput, MNumberInput, MRadio, MSelect, TABLE } from "../ui/primitives";
import { accountZoneLabel, toZonedDate } from "@/lib/sim/display-zone.ts";

type Tab = "payment_activity" | "payment_methods" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "payment_activity", label: "Payment activity" },
  { id: "payment_methods", label: "Payment methods" },
  { id: "settings", label: "Payment settings" },
];

const KIND_LABEL: Record<string, string> = {
  threshold_charge: "Threshold charge",
  monthly_charge: "Monthly charge",
  manual_payment: "Manual payment",
  prepaid_funding: "Funds added",
  refund: "Refund",
  credit: "Ad credit",
};

export function BillingHubRoute() {
  const params = useParams<{ tab?: string }>();
  return <BillingHub tab={params.tab ?? "payment_activity"} />;
}

export function BillingHub({ tab }: { tab: string }) {
  const current = (TABS.some((t) => t.id === tab) ? tab : "payment_activity") as Tab;
  return (
    <MetaToolPage tool="Billing and payments" title="Billing and payments" subtitle="Manage how you pay for ads. Paperbid uses paper money: nothing here charges a real payment method.">
      <AccountGate>{(accountId) => <BillingBody accountId={accountId} tab={current} />}</AccountGate>
    </MetaToolPage>
  );
}

function BillingBody({ accountId, tab }: { accountId: string; tab: Tab }) {
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const state = useSimState();
  const [funds, setFunds] = useState<number | null>(250);
  const [fundsOpen, setFundsOpen] = useState(false);
  if (!data) return null;
  const { account, settings } = data;
  const billing = settings?.billing;
  const failed = billing?.failedPayment;
  // Paper money is prepaid funds by default: spend comes straight out of available funds, so there is
  // no billing threshold or monthly bill to describe (the real Billing hub's prepaid layout).
  const prepaid = isPrepaidAccount(settings);
  return (
    <div className="space-y-4">
      <LinkTabs value={tab} tabs={TABS.map((t) => ({ ...t, href: metaHref(accountId, `/meta/billing_hub/${t.id}`) }))} />
      {(account.status === "unsettled" || failed) && (
        <MBanner tone="error" title="Your ad account is unsettled" action={<MButton size="sm" variant="primary" onClick={() => void run({ type: "meta.billing.payNow", payload: { accountId } }, { success: "Payment successful", surface: "meta.billing.save" })}>Pay now</MButton>}>
          {failed ? `A payment of ${money(failed.amount)} failed on ${fmtDateTime(failed.at)}.` : "Your balance ran out."} Your ads stopped running. Pay your balance to keep running ads.
        </MBanner>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <p className="flex items-center gap-1.5 text-[13px] text-(--m-ink-3)">
            <PiggyBank className="size-4" /> {prepaid ? "Available funds" : "Paper money balance"}
          </p>
          <p className="mt-1 text-[22px] font-bold">{money(account.balance)}</p>
          {prepaid && <p className="mt-1 text-[12px] text-(--m-ink-3)">Your ads stop running when your available funds run out.</p>}
          <MButton className="mt-2" size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => setFundsOpen(true)}>
            Add funds
          </MButton>
        </Card>
        {prepaid ? (
          <Card className="p-4">
            <p className="flex items-center gap-1.5 text-[13px] text-(--m-ink-3)">
              <Wallet className="size-4" /> Payment method
            </p>
            <p className="mt-1 text-[15px] font-bold">Prepaid funds (paper money)</p>
            <p className="mt-1 text-[12px] text-(--m-ink-3)">
              Ad costs are deducted from your funds as your ads run. There&apos;s no billing threshold or monthly bill. To practice automatic threshold billing, add a simulated card in Payment methods and make it primary.
            </p>
          </Card>
        ) : (
          <Card className="p-4">
            <p className="text-[13px] text-(--m-ink-3)">Current balance (unbilled)</p>
            <p className="mt-1 text-[22px] font-bold">{money(billing?.unbilledSpend ?? 0)}</p>
            <p className="mt-1 text-[12px] text-(--m-ink-3)">
              You&apos;ll be charged when you reach your {money(billing?.threshold ?? BILLING.thresholdLadderUSD[0])} payment threshold or on {fmtDate(billing?.nextBillDate)}, whichever comes first.
            </p>
          </Card>
        )}
        <Card className="p-4">
          <p className="text-[13px] text-(--m-ink-3)">Amount spent</p>
          <p className="mt-1 text-[22px] font-bold">{money(account.amountSpent)}</p>
          {settings?.spendingLimit !== null && settings?.spendingLimit !== undefined && (
            <p className="mt-1 text-[12px] text-(--m-ink-3)">
              {money(account.amountSpent - settings.spendingLimitBaseline)} of {money(settings.spendingLimit)} account spending limit
            </p>
          )}
        </Card>
      </div>
      {tab === "payment_activity" && (prepaid ? <PrepaidActivity accountId={accountId} /> : <Activity accountId={accountId} />)}
      {tab === "payment_methods" && <Methods accountId={accountId} />}
      {tab === "settings" && <SettingsTab accountId={accountId} />}
      <MDialog
        open={fundsOpen}
        onClose={() => setFundsOpen(false)}
        title="Add funds"
        subtitle="Add paper money to this ad account. Delivery stops when the balance reaches $0."
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setFundsOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              disabled={!funds || funds <= 0}
              onClick={async () => {
                const r = await run({ type: "account.addFunds", payload: { accountId, amount: funds } }, { success: `${money(funds ?? 0)} added`, surface: "meta.billing.save" });
                if (r.ok) setFundsOpen(false);
              }}
            >
              Add funds
            </MButton>
          </>
        }
      >
        <MField label="Amount">
          <MNumberInput value={funds} prefix="$" suffix="USD" min={1} onCommit={setFunds} />
        </MField>
        <div className="mt-2 flex gap-2">
          {[50, 100, 250, 1000].map((v) => (
            <MButton key={v} size="sm" variant={funds === v ? "primary" : "outline"} onClick={() => setFunds(v)}>
              {money(v, 0)}
            </MButton>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-(--m-ink-3)">Current balance: {money(state?.accounts[accountId]?.balance ?? 0)}</p>
      </MDialog>
    </div>
  );
}

function Activity({ accountId }: { accountId: string }) {
  const data = useMetaAccountData(accountId);
  const tx = [...(data?.settings?.billing.transactions ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  const methods = data?.settings?.billing.paymentMethods ?? [];
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-(--m-rule) px-4 py-3">
        <h2 className="text-[15px] font-bold">Transactions</h2>
        <span className="text-[12px] text-(--m-ink-3)">Billing threshold: {money(data?.settings?.billing.threshold ?? 0)}</span>
      </div>
      {tx.length === 0 ? (
        <p className="px-4 py-10 text-center text-[13px] text-(--m-ink-3)">No transactions yet. Charges appear here when your ads spend and you reach a payment threshold or your monthly billing date.</p>
      ) : (
        <div className={TABLE.wrap + " rounded-none border-0"}>
          <table className={TABLE.table}>
            <thead>
              <tr>
                {["Transaction ID", "Date", "Amount", "Payment method", "Payment status", "Billing period"].map((h) => (
                  <th key={h} className={TABLE.th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tx.map((t) => (
                <tr key={t.id} className={TABLE.tr}>
                  <td className={TABLE.td + " font-mono text-[12px]"}>{t.id}</td>
                  <td className={TABLE.td}>{fmtDateTime(t.at)}</td>
                  <td className={TABLE.td + " font-semibold"}>
                    {money(t.amount)}
                    <span className="block text-[11px] font-normal text-(--m-ink-3)">{KIND_LABEL[t.kind] ?? t.kind}</span>
                  </td>
                  <td className={TABLE.td}>{methods.find((m) => m.id === t.paymentMethodId)?.label ?? "—"}</td>
                  <td className={TABLE.td}>{t.status === "paid" ? <MBadge tone="green">Paid</MBadge> : t.status === "failed" ? <MBadge tone="red">Failed</MBadge> : <MBadge tone="yellow">Pending</MBadge>}</td>
                  <td className={TABLE.td}>{t.periodFrom ? `${fmtDate(t.periodFrom)} - ${fmtDate(t.periodTo)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Prepaid accounts: funds added and ad spend with a running "Available funds" balance. */
function PrepaidActivity({ accountId }: { accountId: string }) {
  const state = useSimState();
  const rows = state ? prepaidLedger(state, accountId).reverse() : [];
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-(--m-rule) px-4 py-3">
        <h2 className="text-[15px] font-bold">Transactions</h2>
        <span className="text-[12px] text-(--m-ink-3)">Prepaid funds · No billing threshold</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-10 text-center text-[13px] text-(--m-ink-3)">No transactions yet. Funds you add and your daily ad spend appear here.</p>
      ) : (
        <div className={TABLE.wrap + " rounded-none border-0"}>
          <table className={TABLE.table}>
            <thead>
              <tr>
                {["Date", "Description", "Amount", "Available funds"].map((h) => (
                  <th key={h} className={TABLE.th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className={TABLE.tr}>
                  <td className={TABLE.td}>{t.kind === "ad_spend" ? fmtDate(toZonedDate(t.at)) : fmtDateTime(t.at)}</td>
                  <td className={TABLE.td}>{t.label}</td>
                  <td className={TABLE.td + " font-semibold whitespace-nowrap " + (t.amount >= 0 ? "text-(--m-green)" : "")}>
                    {t.amount >= 0 ? `+${money(t.amount)}` : `-${money(-t.amount)}`}
                  </td>
                  <td className={TABLE.td + " whitespace-nowrap"}>{money(t.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const METHOD_ICON: Partial<Record<MetaPaymentMethodType, typeof CreditCard>> = { credit_card: CreditCard, debit_card: CreditCard, bank_account: Landmark, prepaid_funds: Wallet, paypal: Wallet, ad_credit: PiggyBank };

function Methods({ accountId }: { accountId: string }) {
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<MetaPaymentMethodType>("credit_card");
  const [last4, setLast4] = useState("4242");
  const [expires, setExpires] = useState("12/29");
  const [primary, setPrimary] = useState(false);
  const [fail, setFail] = useState(false);
  const methods = data?.settings?.billing.paymentMethods ?? [];
  const card = type === "credit_card" || type === "debit_card";
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-(--m-rule) px-4 py-3">
        <h2 className="text-[15px] font-bold">Payment methods</h2>
        <MButton size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
          Add payment method
        </MButton>
      </div>
      <ul className="divide-y divide-(--m-rule-2)">
        {methods.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-(--m-ink-3)">No payment methods. Add one to publish your ads.</li>}
        {methods.map((m) => {
          const Icon = METHOD_ICON[m.type] ?? CreditCard;
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex size-10 items-center justify-center rounded-lg bg-(--m-blue-soft) text-(--m-blue)">
                <Icon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">
                  {m.label}
                  {m.isPrimary && <MBadge tone="blue">Primary</MBadge>}
                  {m.simulateFailure && <MBadge tone="red">Set to fail</MBadge>}
                </p>
                <p className="text-[12px] text-(--m-ink-3)">
                  {PAYMENT_METHOD_LABELS[m.type]}
                  {m.expires ? ` · Expires ${m.expires}` : ""} · Added {fmtDate(m.addedAt)}
                </p>
              </div>
              {!m.isPrimary && (
                <MButton size="sm" variant="outline" onClick={() => void run({ type: "meta.billing.setPrimary", payload: { accountId, paymentMethodId: m.id } }, { success: "Primary payment method updated", surface: "meta.billing.save" })}>
                  Make primary
                </MButton>
              )}
              <MButton size="sm" variant="ghost" onClick={() => void run({ type: "meta.billing.removePaymentMethod", payload: { accountId, paymentMethodId: m.id } }, { success: "Payment method removed", surface: "meta.billing.save" })}>
                Remove
              </MButton>
            </li>
          );
        })}
      </ul>
      <MDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add payment method"
        subtitle="Simulated only. Never enter a real card number: Paperbid accepts only the last 4 digits."
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              disabled={card && !/^\d{4}$/.test(last4)}
              onClick={async () => {
                const r = await run({ type: "meta.billing.addPaymentMethod", payload: { accountId, type, ...(card ? { last4, expires } : {}), makePrimary: primary, simulateFailure: fail } }, { success: "Payment method added", surface: "meta.billing.save" });
                if (r.ok) setOpen(false);
              }}
            >
              Save
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          <MField label="Payment method">
            <MSelect value={type} onChange={(e) => setType(e.target.value as MetaPaymentMethodType)} options={PAYMENT_METHOD_TYPES.map((t) => ({ value: t, label: PAYMENT_METHOD_LABELS[t] }))} />
          </MField>
          {card && (
            <div className="grid grid-cols-2 gap-3">
              <MField label="Last 4 digits" hint="Simulated. Use any 4 digits." error={last4 && !/^\d{4}$/.test(last4) ? "Enter exactly 4 digits." : null}>
                <MInput inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} />
              </MField>
              <MField label="Expiration (MM/YY)">
                <MInput value={expires} maxLength={5} onChange={(e) => setExpires(e.target.value)} />
              </MField>
            </div>
          )}
          <MCheckbox checked={primary} onChange={setPrimary} label="Make this my primary payment method" />
          <MCheckbox checked={fail} onChange={setFail} label="Simulate payment failures" description="Charges to this method will fail so you can practice resolving an unsettled account." />
        </div>
      </MDialog>
    </Card>
  );
}

function SettingsTab({ accountId }: { accountId: string }) {
  const data = useMetaAccountData(accountId);
  const now = useSimState()?.now;
  const run = useMetaRun();
  const [limitOpen, setLimitOpen] = useState(false);
  const [amount, setAmount] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!data?.settings) return null;
  const s = data.settings;
  const spent = data.account.amountSpent - s.spendingLimitBaseline;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="p-4">
        <h2 className="text-[15px] font-bold">Payment model</h2>
        <div className="mt-3 space-y-3">
          <MRadio name="pm" checked={s.billing.paymentModel === "automatic"} onChange={() => void run({ type: "meta.billing.setPaymentModel", payload: { accountId, model: "automatic" } }, { success: "Payment settings updated" })} label="Automatic payments" description="We'll charge your payment method automatically when you reach your billing threshold and on your monthly billing date." />
          <MRadio name="pm" checked={s.billing.paymentModel === "manual"} onChange={() => void run({ type: "meta.billing.setPaymentModel", payload: { accountId, model: "manual" } }, { success: "Payment settings updated" })} label="Manual payments" description="Add money to your account before your ads run. Your ads stop when you run out of funds." />
        </div>
        {isPrepaidAccount(s) && s.billing.paymentModel === "automatic" && (
          <p className="mt-3 rounded-md bg-(--m-blue-soft) px-3 py-2 text-[12px] text-(--m-ink-2)">
            Your primary payment method is prepaid funds, so ad costs come out of your funds and you aren&apos;t billed at a threshold. Add a simulated card and make it primary to use automatic payments.
          </p>
        )}
        <div className="mt-4 border-t border-(--m-rule-2) pt-3">
          {isPrepaidAccount(s) ? (
            <KV k="Billing" v="Prepaid funds (no threshold)" />
          ) : (
            <>
              <KV k="Billing threshold" v={money(s.billing.threshold)} />
              <KV k="Monthly billing date" v={`Day ${s.billing.billingDay}`} />
              <KV k="Next bill" v={fmtDate(s.billing.nextBillDate)} />
            </>
          )}
          <KV k="Currency" v="USD" />
          <KV k="Time zone" v={accountZoneLabel(data.account.timezone, now)} />
        </div>
      </Card>
      <Card className="p-4">
        <h2 className="text-[15px] font-bold">{ACCOUNT_SPENDING_LIMIT.label}</h2>
        <p className="mt-1 text-[13px] leading-5 text-(--m-ink-2)">Control your total ad costs by setting an account spending limit. Your ads will pause if you reach your limit, until you change, reset or remove it.</p>
        {isPrepaidAccount(s) && s.spendingLimit === null ? (
          <p className="mt-3 text-[13px] text-(--m-ink-3)">Account spending limits aren&apos;t available when you pay with prepaid funds: your ads stop when your available funds run out. To use a limit, add a card in Payment methods and switch to automatic payments.</p>
        ) : s.spendingLimit === null ? (
          <p className="mt-3 text-[13px] text-(--m-ink-3)">No spending limit set.</p>
        ) : (
          <div className="mt-3">
            <div className="flex justify-between text-[13px]">
              <span>{money(spent)} spent</span>
              <span className="font-semibold">{money(s.spendingLimit)} limit</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-(--m-rule-2)">
              <div className="h-2 rounded-full bg-(--m-blue)" style={{ width: `${Math.min(100, (spent / s.spendingLimit) * 100)}%` }} />
            </div>
            <p className="mt-1 text-[12px] text-(--m-ink-3)">
              {money(Math.max(0, s.spendingLimit - spent))} remaining{s.spendingLimitResetAt ? ` · Reset ${fmtDate(s.spendingLimitResetAt)}` : ""}
            </p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <MButton size="sm" variant="primary" disabled={isPrepaidAccount(s) && s.spendingLimit === null} onClick={() => { setAmount(s.spendingLimit ?? Math.ceil(spent / 100) * 100 + 100); setErr(null); setLimitOpen(true); }}>
            {s.spendingLimit === null ? "Set limit" : "Change"}
          </MButton>
          {s.spendingLimit !== null && (
            <>
              <MButton size="sm" variant="outline" onClick={() => void run({ type: "meta.adAccount.setSpendingLimit", payload: { accountId, action: "reset" } }, { success: "Spending limit reset", successDescription: "Spend now counts from $0.00 toward your limit." })}>
                Reset
              </MButton>
              <MButton size="sm" variant="ghost" onClick={() => void run({ type: "meta.adAccount.setSpendingLimit", payload: { accountId, action: "remove" } }, { success: "Spending limit removed" })}>
                Remove
              </MButton>
            </>
          )}
        </div>
      </Card>
      <MDialog
        open={limitOpen}
        onClose={() => setLimitOpen(false)}
        title={s.spendingLimit === null ? "Set account spending limit" : "Change account spending limit"}
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setLimitOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              onClick={async () => {
                const r = await run({ type: "meta.adAccount.setSpendingLimit", payload: { accountId, action: "change", amount } }, { quiet: true, success: "Spending limit updated" });
                if (r.ok) setLimitOpen(false);
                else setErr(r.error?.message ?? "Couldn't update your spending limit.");
              }}
            >
              Save
            </MButton>
          </>
        }
      >
        <MField label="Spending limit" error={err} hint={`Can't be lower than what's been spent since the last reset (${money(spent)}). Changes take about 15 minutes on Meta; you can change the limit up to ${ACCOUNT_SPENDING_LIMIT.maxChangesPerDay} times a day.`}>
          <MNumberInput value={amount} prefix="$" suffix="USD" min={0} onCommit={setAmount} error={!!err} />
        </MField>
      </MDialog>
      <p className="text-[12px] text-(--m-ink-3) md:col-span-2">
        Looking for campaign spending limits? Set them in each campaign&apos;s settings in <Link className="text-(--m-blue) hover:underline" href={metaHref(accountId, "/meta/adsmanager/manage/campaigns")}>Ads Manager</Link>.
      </p>
    </div>
  );
}
