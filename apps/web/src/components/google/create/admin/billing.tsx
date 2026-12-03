"use client";
// Billing (paper money): Summary, Transactions, Documents, Settings, Promotions and Advertiser verification.
// Paper money in AdAccount.balance funds the account; automatic payments are charged at the payment threshold
// (starting at $50 and rising) or 30 days after the last payment. Sources: https://support.google.com/google-ads/answer/2375375
// (payment settings), /2375437 (threshold), /9703665 (advertiser verification). Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import Link from "next/link";
import { CreditCard, Download, FileText, Wallet } from "lucide-react";
import { useSim } from "@/lib/sim/provider";
import { GBanner, GButton, GCard, GCheckbox, GDialog, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTable, GTextField, KeyValue, StatusDot } from "../ui";
import { safeQuery, useGHref, useGRun, useGoogle } from "../hooks";
import { ADVERTISER_VERIFICATION, BILLING_TIME_ZONE, PAYMENT_SETTINGS, type GoogleBillingTransaction } from "../lib/engine";
import { billingDay, billingMonth, gBillingDate, gBillingDateTime, gDate, money } from "../lib/format";
import { NoAccount } from "../wizard/campaign-wizard";
import { csvCell } from "@/components/google/manage/lib/report";
import { FSV_COUNTRIES, countryName, fsvErrors, fsvPayload, fsvView, type FsvForm } from "../lib/verification";
import { accountZoneLabel } from "@/lib/sim/display-zone.ts";

const KIND_LABEL: Record<GoogleBillingTransaction["kind"], string> = {
  AUTOMATIC_PAYMENT: "Automatic payment",
  MANUAL_PAYMENT: "Manual payment",
  COST: "Cost",
  PROMOTION_CREDIT: "Promotional credit",
  ADJUSTMENT: "Adjustment",
  REFUND: "Refund",
  FAILED_PAYMENT: "Failed payment",
};

function useBilling() {
  const ctx = useGoogle();
  const b = ctx.customer?.billing;
  // The engine keeps transactions in time order with a running balance (each row = previous balance + amount); the
  // month-to-date COST row moves to the end as it grows. Keep array order (never re-sort by `at`, which reorders
  // same-timestamp rows and breaks the running balance); `tx` is newest first for lists and lookups.
  const tx = useMemo(() => [...(b?.transactions ?? [])].reverse(), [b]);
  return { ctx, b, tx };
}

function IssueBanner() {
  const { ctx, b } = useBilling();
  const href = useGHref();
  if (!b?.issue && ctx.account?.status !== "unsettled") return null;
  const kind = b?.issue?.kind ?? "PREPAY_BALANCE_DEPLETED";
  const msg: Record<string, string> = {
    PAYMENT_DECLINED: "Your payment was declined. Your ads have stopped running. Update your payment method or make a payment.",
    PAYMENT_METHOD_MISSING: "Add a payment method so your ads can run.",
    PREPAY_BALANCE_DEPLETED: "Your paper-money balance has run out and your ads stopped running. Add funds to resume.",
    VERIFICATION_REQUIRED: "Complete advertiser verification to keep your ads running.",
  };
  return (
    <GBanner tone="error" title="Your ads aren't running" action={kind === "VERIFICATION_REQUIRED" ? <Link className="text-sm font-medium text-(--g-primary)" href={href("/google/aw/billing/verification")}>Start verification</Link> : undefined}>
      {msg[kind]}
    </GBanner>
  );
}

function AddFunds({ open, onClose }: { open: boolean; onClose(): void }) {
  const { ctx } = useBilling();
  const run = useGRun();
  const [amount, setAmount] = useState("500");
  const manual = ctx.customer?.billing.setup === "MANUAL";
  return (
    <GDialog
      open={open}
      onClose={onClose}
      title={manual ? "Make a payment" : "Add paper money"}
      description={manual ? "Prepay to fund your ads. Your ads stop when your prepaid balance runs out." : "Paper money funds this simulated account. No real money is used."}
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton
            variant="primary"
            onClick={async () => {
              const v = Number(amount);
              const r = manual
                ? await run("google.billing.makePayment", { customerId: ctx.accountId, amount: v }, { success: "Payment received", surface: "action" })
                : await run("account.addFunds", { accountId: ctx.accountId, amount: v }, { success: `${money(v)} added`, surface: "action" });
              if (r.ok) onClose();
            }}
          >
            {manual ? "Make payment" : "Add funds"}
          </GButton>
        </>
      }
    >
      <GField label="Amount" hint={manual ? `Minimum ${money(PAYMENT_SETTINGS.manualMinimumPayment)}` : undefined}>
        <GInput className="w-44" prefix="$" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </GField>
      <div className="mt-3 flex gap-2">
        {[100, 500, 1000, 5000].map((v) => (
          <GButton key={v} size="sm" variant="tonal" onClick={() => setAmount(String(v))}>
            {money(v)}
          </GButton>
        ))}
      </div>
    </GDialog>
  );
}

export function BillingSummaryPage() {
  const { ctx, b, tx } = useBilling();
  const href = useGHref();
  const [open, setOpen] = useState(false);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !b) return <NoAccount />;
  const summary = safeQuery<Record<string, number>>(ctx.state, "google.billing.summary", { customerId: ctx.accountId });
  const monthStart = billingMonth(ctx.now, BILLING_TIME_ZONE);
  const monthCost = tx.filter((t) => t.kind === "COST" && billingMonth(t.at, BILLING_TIME_ZONE) === monthStart).reduce((n, t) => n + t.amount, 0);
  const lastPay = tx.find((t) => t.kind === "AUTOMATIC_PAYMENT" || t.kind === "MANUAL_PAYMENT");
  return (
    <GPage title="Billing summary" subtitle={`Payments profile: ${b.paymentsProfileName} (${b.paymentsProfileId})`} actions={<GButton variant="primary" onClick={() => setOpen(true)}>{b.setup === "MANUAL" ? "Make a payment" : "Add paper money"}</GButton>}>
      <div className="space-y-5">
        <IssueBanner />
        <div className="grid gap-4 md:grid-cols-3">
          <GCard title="Paper-money balance">
            <p className="flex items-center gap-2 text-3xl font-light">
              <Wallet className="size-6 text-(--g-green)" aria-hidden="true" /> {money(ctx.account.balance)}
            </p>
            <p className="mt-2 text-xs text-(--g-text-2)">Funds available for ads. When it reaches $0 your ads stop.</p>
          </GCard>
          <GCard title={b.setup === "AUTOMATIC" ? "Next automatic payment" : "Payment setting"}>
            {b.setup === "AUTOMATIC" ? (
              <>
                <p className="text-2xl font-light">{money(summary?.unbilledCost ?? b.unbilledCost)}</p>
                <p className="mt-1 text-xs text-(--g-text-2)">
                  You&apos;ll be charged when your costs reach {money(b.paymentThreshold)} (your payment threshold) or 30 days after your last automatic payment{lastPay ? ` (${gBillingDate(lastPay.at, BILLING_TIME_ZONE)})` : ""}, whichever comes first.
                </p>
              </>
            ) : (
              <p className="text-sm">{PAYMENT_SETTINGS.options.find((o) => o.id === b.setup)?.label}</p>
            )}
          </GCard>
          <GCard title="Costs this month">
            <p className="text-2xl font-light">{money(monthCost)}</p>
            <p className="mt-1 text-xs text-(--g-text-2)">Lifetime spend: {money(ctx.account.amountSpent)}</p>
          </GCard>
        </div>
        <GCard title="Payment method" actions={<Link className="text-sm font-medium text-(--g-primary)" href={href("/google/aw/billing/settings")}>Manage</Link>}>
          {b.paymentMethod ? (
            <p className="flex items-center gap-2 text-sm">
              <CreditCard className="size-5 text-(--g-text-2)" /> {b.paymentMethod.label} •••• {b.paymentMethod.last4} <span className="rounded bg-(--g-surface-2) px-1.5 text-[11px] text-(--g-text-2)">Primary</span>
            </p>
          ) : (
            <GBanner tone="error">No payment method. Add one to publish campaigns.</GBanner>
          )}
        </GCard>
        <GCard title="Recent activity" actions={<Link className="text-sm font-medium text-(--g-primary)" href={href("/google/aw/billing/transactions")}>View transactions</Link>} padded={false}>
          <TxTable rows={tx.slice(0, 8)} />
        </GCard>
      </div>
      <AddFunds open={open} onClose={() => setOpen(false)} />
    </GPage>
  );
}

function TxTable({ rows }: { rows: GoogleBillingTransaction[] }) {
  return (
    <GTable
      rows={rows}
      rowKey={(t) => t.id}
      empty={<GEmpty title="No transactions yet">Costs and payments appear here once your ads run.</GEmpty>}
      columns={[
        { id: "d", header: "Date", cell: (t) => gBillingDateTime(t.at, BILLING_TIME_ZONE) },
        { id: "k", header: "Type", cell: (t) => KIND_LABEL[t.kind] },
        { id: "desc", header: "Description", cell: (t) => t.description },
        { id: "a", header: "Amount", align: "right", cell: (t) => <span className={t.amount < 0 ? "text-(--g-green)" : ""}>{t.amount < 0 ? `-${money(-t.amount)}` : money(t.amount)}</span> },
        { id: "b", header: "Balance", align: "right", cell: (t) => money(t.balanceAfter) },
      ]}
    />
  );
}

export function TransactionsPage() {
  const { ctx, b, tx } = useBilling();
  const [kind, setKind] = useState("ALL");
  const [month, setMonth] = useState("ALL");
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !b) return <NoAccount />;
  const months = [...new Set(tx.map((t) => billingMonth(t.at, BILLING_TIME_ZONE)))];
  // Statement order: oldest first, so the Balance column reads top to bottom.
  const rows = [...tx].reverse().filter((t) => (kind === "ALL" || t.kind === kind) && (month === "ALL" || billingMonth(t.at, BILLING_TIME_ZONE) === month));
  const download = () => {
    const csv = ["Date,Type,Description,Amount,Balance", ...rows.map((t) => [billingDay(t.at, BILLING_TIME_ZONE), KIND_LABEL[t.kind], t.description, t.amount.toFixed(2), t.balanceAfter.toFixed(2)].map(csvCell).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "transactions.csv";
    a.click();
  };
  return (
    <GPage title="Transactions" subtitle="Dates and times are in Pacific time, whatever your account time zone." actions={<GButton variant="text" onClick={download}><Download className="size-4" /> Download</GButton>}>
      <GCard padded={false}>
        <div className="flex flex-wrap gap-2 border-b border-(--g-surface-3) px-4 py-3">
          <GSelect className="w-48" value={month} onChange={(e) => setMonth(e.target.value)} options={[{ value: "ALL", label: "All time" }, ...months.map((m) => ({ value: m, label: new Date(m + "-01T00:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) }))]} aria-label="Month" />
          <GSelect className="w-52" value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: "ALL", label: "All transactions" }, ...Object.entries(KIND_LABEL).map(([v, l]) => ({ value: v, label: l }))]} aria-label="Type" />
        </div>
        <TxTable rows={rows} />
      </GCard>
    </GPage>
  );
}

export function DocumentsPage() {
  const { ctx, b, tx } = useBilling();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !b) return <NoAccount />;
  const months = new Map<string, { cost: number; payments: number }>();
  for (const t of tx) {
    const m = billingMonth(t.at, BILLING_TIME_ZONE);
    const e = months.get(m) ?? { cost: 0, payments: 0 };
    if (t.kind === "COST") e.cost += t.amount;
    if (t.kind === "AUTOMATIC_PAYMENT" || t.kind === "MANUAL_PAYMENT") e.payments += -t.amount;
    months.set(m, e);
  }
  const receipts = tx.filter((t) => t.documentId);
  return (
    <GPage title="Documents" subtitle="Monthly statements and payment receipts (simulated). Billing uses Pacific time.">
      <div className="space-y-5">
        <GCard title="Monthly statements" padded={false}>
          <GTable
            rows={[...months.entries()].map(([m, v]) => ({ m, ...v }))}
            rowKey={(r) => r.m}
            empty={<GEmpty title="No statements yet" />}
            columns={[
              { id: "m", header: "Statement", cell: (r) => <span className="inline-flex items-center gap-2"><FileText className="size-4 text-(--g-text-2)" />{new Date(r.m + "-01T00:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })} statement</span> },
              { id: "c", header: "Costs", align: "right", cell: (r) => money(r.cost) },
              { id: "p", header: "Payments", align: "right", cell: (r) => money(r.payments) },
            ]}
          />
        </GCard>
        <GCard title="Payment receipts" padded={false}>
          <GTable rows={receipts} rowKey={(t) => t.id} empty={<GEmpty title="No receipts yet" />} columns={[{ id: "d", header: "Date", cell: (t) => gBillingDate(t.at, BILLING_TIME_ZONE) }, { id: "id", header: "Document", cell: (t) => t.documentId }, { id: "a", header: "Amount", align: "right", cell: (t) => money(Math.abs(t.amount)) }]} />
        </GCard>
      </div>
    </GPage>
  );
}

export function BillingSettingsPage() {
  const { ctx, b } = useBilling();
  const run = useGRun();
  const [setup, setSetup] = useState<string | null>(null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !b) return <NoAccount />;
  const cur = setup ?? b.setup;
  return (
    <GPage title="Billing settings" width="narrow">
      <div className="space-y-5">
        <GCard title="Payments profile">
          <KeyValue items={[["Profile name", b.paymentsProfileName], ["Payments profile ID", b.paymentsProfileId], ["Payments account ID", b.paymentsAccountId], ["Currency", "USD (US Dollar)"], ["Time zone", accountZoneLabel(ctx.customer!.timeZone, ctx.now)]]} />
        </GCard>
        <GCard title="Payment setting">
          {PAYMENT_SETTINGS.options.map((o) => (
            <GRadio key={o.id} name="setup" value={o.id} checked={cur === o.id} onChange={() => setSetup(o.id)} label={o.label} description={o.description} />
          ))}
          <div className="mt-3 flex justify-end">
            <GButton variant="primary" disabled={cur === b.setup} onClick={async () => { const r = await run("google.billing.setup", { customerId: ctx.accountId, setup: cur }, { success: "Payment setting updated", surface: "save" }); if (r.ok) setSetup(null); }}>
              Save
            </GButton>
          </div>
        </GCard>
        <GCard title="Payment methods">
          {b.paymentMethod ? (
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 text-sm">
                <CreditCard className="size-5 text-(--g-text-2)" /> {b.paymentMethod.label} •••• {b.paymentMethod.last4}
              </p>
              <GButton size="sm" variant="text" onClick={() => void run("google.billing.setPaymentMethod", { customerId: ctx.accountId, remove: true }, { success: "Payment method removed", successDescription: "Add a payment method before publishing new campaigns.", surface: "save" })}>
                Remove
              </GButton>
            </div>
          ) : (
            <GButton variant="outline" onClick={() => void run("google.billing.setPaymentMethod", { customerId: ctx.accountId, kind: "PAPER_MONEY", label: "Paper money card" }, { success: "Payment method added", surface: "save" })}>
              Add paper money card
            </GButton>
          )}
          {b.setup === "AUTOMATIC" && <p className="mt-3 text-xs text-(--g-text-2)">Payment threshold: {money(b.paymentThreshold)}. It increases over time with successful payments ({PAYMENT_SETTINGS.thresholdLadder.map((t) => money(t)).join(" → ")}).</p>}
        </GCard>
      </div>
    </GPage>
  );
}

export function PromotionsPage() {
  const { ctx, b } = useBilling();
  const run = useGRun();
  const [code, setCode] = useState("");
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !b) return <NoAccount />;
  return (
    <GPage title="Promotions" width="narrow">
      <div className="space-y-5">
        <GCard title="Add a promotional code">
          <div className="flex gap-2">
            <GInput value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. SPEND500GET500" aria-label="Promotional code" />
            <GButton variant="primary" disabled={!code.trim()} onClick={async () => { const r = await run("google.billing.addPromotion", { customerId: ctx.accountId, code: code.trim() }, { success: "Promotion added", surface: "action" }); if (r.ok) setCode(""); }}>
              Apply
            </GButton>
          </div>
          <p className="mt-2 text-xs text-(--g-text-2)">Promotions give paper-money credit after you reach the spend requirement within the time limit.</p>
        </GCard>
        <GCard title="Your promotions" padded={false}>
          <GTable
            rows={b.promotions}
            rowKey={(p) => p.id}
            empty={<GEmpty title="No promotions" />}
            columns={[
              { id: "t", header: "Promotion", cell: (p) => p.title },
              { id: "p", header: "Progress", cell: (p) => `${money(p.spendProgress)} of ${money(p.requiredSpend)}` },
              { id: "c", header: "Credit", align: "right", cell: (p) => money(p.credit) },
              { id: "s", header: "Status", cell: (p) => <StatusDot tone={p.status === "EARNED" ? "green" : p.status === "EXPIRED" ? "grey" : "yellow"} label={p.status === "IN_PROGRESS" ? "In progress" : p.status === "EARNED" ? "Earned" : "Expired"} /> },
              { id: "e", header: "Expires", cell: (p) => gBillingDate(p.expiresAt, BILLING_TIME_ZONE) },
            ]}
          />
        </GCard>
      </div>
    </GPage>
  );
}

export function VerificationPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const { advance } = useSim();
  const [legal, setLegal] = useState("");
  const [step, setStep] = useState(0);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const v = ctx.customer.advertiserVerification;
  const tone = v.status === "VERIFIED" ? "green" : v.status === "FAILED" ? "red" : v.status === "NOT_STARTED" ? "grey" : "yellow";
  const label = { NOT_STARTED: "Not started", PENDING_USER_ACTION: "Action required", UNDER_REVIEW: "Under review", VERIFIED: "Verified", FAILED: "Verification failed" }[v.status];
  return (
    <GPage title="Advertiser verification" subtitle="Google verifies advertisers to help people learn who's behind the ads they see" width="narrow">
      <div className="space-y-5">
        <GCard title="Status">
          <StatusDot tone={tone} label={label} />
          {v.dueAt && v.status === "PENDING_USER_ACTION" && <p className="mt-2 text-sm text-(--g-red)">Complete verification by {gDate(v.dueAt)} or your ads will stop running ({ADVERTISER_VERIFICATION.deadlineDays} days after the request).</p>}
          {v.verifiedName && <p className="mt-2 text-sm">Verified name: {v.verifiedName}</p>}
          {v.status === "UNDER_REVIEW" && (
            <div className="mt-3 flex items-center gap-2 text-sm text-(--g-text-2)">
              Reviews usually take {ADVERTISER_VERIFICATION.reviewDays[0]}-{ADVERTISER_VERIFICATION.reviewDays[1]} business days.
              <GButton size="sm" variant="text" onClick={() => void advance(24)}>
                Fast-forward 1 day
              </GButton>
            </div>
          )}
        </GCard>
        {(v.status === "NOT_STARTED" || v.status === "PENDING_USER_ACTION" || v.status === "FAILED") && (
          <GCard title="Start verification">
            <ol className="mb-4 flex gap-4 text-sm">
              {ADVERTISER_VERIFICATION.steps.map((s, i) => (
                <li key={s} className={i === step ? "font-medium text-(--g-primary)" : "text-(--g-text-2)"}>
                  {i + 1}. {s}
                </li>
              ))}
            </ol>
            {step === 0 && (
              <div className="space-y-3">
                <GRadio name="who" value="org" checked onChange={() => {}} label="I represent an organization" />
                <GTextField label="Legal name of your organization" value={legal} onChange={setLegal} double={false} hint="Must match your registration documents" />
                <GButton variant="primary" disabled={!legal.trim()} onClick={() => setStep(1)}>
                  Continue
                </GButton>
              </div>
            )}
            {step === 1 && (
              <div className="space-y-3">
                <p className="text-sm text-(--g-text-2)">Upload a government-issued ID and a business registration document (simulated: no files are needed).</p>
                <GButton variant="primary" onClick={() => setStep(2)}>
                  Continue
                </GButton>
              </div>
            )}
            {step === 2 && (
              <div className="space-y-3">
                <KeyValue items={[["Legal name", legal], ["Payments profile", ctx.customer.billing.paymentsProfileName]]} />
                <GButton variant="primary" onClick={() => void run("google.verification.submit", { customerId: ctx.accountId, legalName: legal.trim() }, { success: "Verification submitted", successDescription: "We'll email you when the review is complete.", surface: "action" })}>
                  Submit
                </GButton>
              </div>
            )}
          </GCard>
        )}
        <FinancialServicesCard />
      </div>
    </GPage>
  );
}

/**
 * Financial services verification: required before financial services ads (loans, credit, investments, insurance,
 * financial advice) can serve in the countries that require it. Source: https://support.google.com/adspolicy/answer/10770884
 * (verified 2026-11-30). Engine command: google.verification.submitFinancialServices.
 */
function FinancialServicesCard() {
  const ctx = useGoogle();
  const run = useGRun();
  const { advance } = useSim();
  const [open, setOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [form, setForm] = useState<FsvForm>(() => ({ legalName: ctx.customer?.advertiserVerification.verifiedName ?? "", regulator: "", licenseNumber: "", countries: ["GB"] }));
  const view = fsvView(ctx.customer);
  const errors = tried ? fsvErrors(form) : {};
  const submit = async () => {
    setTried(true);
    setServerError(null);
    if (!ctx.accountId || Object.keys(fsvErrors(form)).length) return;
    setBusy(true);
    const r = await run("google.verification.submitFinancialServices", fsvPayload(ctx.accountId, form), { success: "Financial services verification submitted", successDescription: "We'll email you when the review is complete.", surface: "action", quietErrors: true });
    setBusy(false);
    if (!r.ok) setServerError(r.error?.message ?? "Couldn't submit your verification. Try again.");
    else setOpen(false);
  };
  return (
    <GCard title="Financial services verification" description="Required to show ads for financial services (loans, credit cards, mortgages, investments, insurance and financial advice) in the UK, EU and EEA, Australia, New Zealand, India, Singapore, South Korea, Taiwan, Thailand, Indonesia, Malaysia, Brazil and Turkiye. It isn't required in the United States or Canada.">
      <StatusDot tone={view.tone} label={view.label} />
      {view.legalName && <p className="mt-2 text-sm">Business: {view.legalName}</p>}
      {view.countries.length > 0 && <p className="mt-1 text-sm text-(--g-text-2)">Countries: {view.countries.map(countryName).join(", ")}</p>}
      {view.status === "UNDER_REVIEW" && (
        <div className="mt-3 flex items-center gap-2 text-sm text-(--g-text-2)">
          Reviews usually take about 3 business days{view.resolvesAt ? ` (expected by ${gDate(view.resolvesAt)})` : ""}.
          <GButton size="sm" variant="text" onClick={() => void advance(24)}>
            Fast-forward 1 day
          </GButton>
        </div>
      )}
      {view.status === "VERIFIED" && <p className="mt-2 text-sm text-(--g-text-2)">Ads disapproved for &quot;Financial services verification&quot; before you were verified need an appeal or an edit in Policy manager.</p>}
      {view.canSubmit && !open && (
        <GButton className="mt-3" variant="outline" onClick={() => setOpen(true)}>
          Start financial services verification
        </GButton>
      )}
      {view.canSubmit && open && (
        <div className="mt-4 space-y-3">
          <GTextField label="Legal name of the regulated business" value={form.legalName} onChange={(v) => setForm({ ...form, legalName: v })} error={errors.legalName} double={false} hint="As it appears on your license" />
          <GTextField label="Regulator or licensing authority" value={form.regulator} onChange={(v) => setForm({ ...form, regulator: v })} error={errors.regulator} double={false} hint='For example "Financial Conduct Authority" or "NMLS"' />
          <GTextField label="License or registration number" value={form.licenseNumber} onChange={(v) => setForm({ ...form, licenseNumber: v })} error={errors.licenseNumber} double={false} />
          <GField label="Countries where you want to show financial services ads" error={errors.countries}>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              {FSV_COUNTRIES.map((c) => (
                <GCheckbox key={c.code} checked={form.countries.includes(c.code)} onChange={(on) => setForm({ ...form, countries: on ? [...form.countries, c.code] : form.countries.filter((x) => x !== c.code) })} label={c.name} />
              ))}
            </div>
          </GField>
          <p className="text-xs text-(--g-text-2)">Simulated: no documents are uploaded. Google usually decides within 3 business days.</p>
          {serverError && <p className="text-sm text-(--g-red)">{serverError}</p>}
          <div className="flex gap-2">
            <GButton variant="primary" loading={busy} onClick={() => void submit()}>
              Submit
            </GButton>
            <GButton variant="text" onClick={() => setOpen(false)}>
              Cancel
            </GButton>
          </div>
        </div>
      )}
    </GCard>
  );
}
