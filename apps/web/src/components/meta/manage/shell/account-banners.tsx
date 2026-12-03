"use client";
// In-product account banners above Ads Manager pages (ad account level problems that stop
// delivery). Platform-wide incident banners are rendered by the shell's sim bar.
// OWNER: meta ui-manage.
// Copy follows Ads Manager's account alerts (verified 2026-11):
// - Unsettled balance: https://www.facebook.com/business/help/1239829439400282
// - Restricted ad accounts: https://www.facebook.com/business/help/422289316306981
// - Account spending limit: https://www.facebook.com/business/help/1149577085163683

import Link from "next/link";
import { useSimSelector } from "@/lib/sim/provider";
import { metaHref } from "@/lib/meta/manage/account";
import { formatMoney } from "@/lib/meta/manage/engine";
import { MNotice } from "../ui";
import { useState } from "react";

export function AccountBanners({ accountId }: { accountId: string }) {
  const info = useSimSelector((s) => {
    const a = s.accounts[accountId];
    const m = s.meta.accounts?.[accountId];
    if (!a) return null;
    return {
      status: a.status,
      balance: a.balance,
      spendCap: a.spendCap,
      amountSpent: a.amountSpent,
      failed: m?.billing.failedPayment ?? null,
      noMethod: m ? m.billing.paymentMethods.length === 0 : false,
      quality: m?.accountQuality.status ?? "ok",
      qualityIssue: m?.accountQuality.issues[0]?.message ?? null,
    };
  });
  const [dismissed, setDismissed] = useState<string[]>([]);
  if (!info) return null;
  const out: { key: string; node: React.ReactNode }[] = [];
  const link = (href: string, label: string) => (
    <Link href={metaHref(href, accountId)} className="m-focus shrink-0 rounded text-[13px] font-semibold text-(--m-blue) hover:underline">
      {label}
    </Link>
  );
  if (info.status === "disabled" || info.quality === "disabled" || info.quality === "restricted") {
    out.push({
      key: "restricted",
      node: (
        <MNotice tone="error" title="Your ad account is restricted from advertising" action={link("/meta/account_quality", "Go to Account quality")}>
          {info.qualityIssue ?? "Your ads have been stopped because your ad account doesn't follow our Advertising Standards. You can request a review in Account quality."}
        </MNotice>
      ),
    });
  } else if (info.status === "unsettled" || info.failed) {
    out.push({
      key: "unsettled",
      node: (
        <MNotice tone="error" title="Your ad account has an outstanding balance" action={link("/meta/billing_hub/payment_activity", "Pay now")}>
          {info.failed ? `We couldn't charge your payment method for ${formatMoney(info.failed.amount)}. ` : ""}Your ads stopped running. To turn them back on, pay your outstanding balance (paper money) or add funds.
        </MNotice>
      ),
    });
  } else if (info.noMethod) {
    out.push({
      key: "pm",
      node: (
        <MNotice tone="warning" title="Add a payment method" action={link("/meta/billing_hub/payment_methods", "Add payment method")}>
          You need a payment method before your ads can run.
        </MNotice>
      ),
    });
  }
  if (info.spendCap !== null && info.amountSpent >= info.spendCap) {
    out.push({
      key: "cap",
      node: (
        <MNotice tone="error" title="Your ad account reached its spending limit" action={link("/meta/billing_hub/settings", "Change limit")}>
          Your ads stopped running because your account spending limit was reached. Change, reset or remove the limit to start running ads again.
        </MNotice>
      ),
    });
  } else if (info.balance <= 0 && info.status === "active") {
    out.push({
      key: "funds",
      node: (
        <MNotice tone="error" title="Your prepaid funds have run out">
          Your ads stopped running because you have no paper money left in this account. Add funds from the balance in the sim bar.
        </MNotice>
      ),
    });
  } else if (info.balance > 0 && info.balance < 20) {
    out.push({
      key: "low",
      node: (
        <MNotice tone="warning" title="Your prepaid funds are low" onDismiss={() => setDismissed((d) => [...d, "low"])}>
          {formatMoney(info.balance)} left. When your balance reaches $0.00, your ads will stop running.
        </MNotice>
      ),
    });
  }
  const list = out.filter((o) => !dismissed.includes(o.key));
  if (!list.length) return null;
  return <div className="flex flex-col gap-2 px-4 pt-3">{list.map((o) => <div key={o.key}>{o.node}</div>)}</div>;
}
