// Billing and payments: payment_activity | payment_methods | settings. OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { BillingHubRoute } from "@/components/meta/create/tools/billing";

export const metadata: Metadata = { title: "Billing and payments | Meta Ads (simulated)" };

export default function BillingHubPage() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <BillingHubRoute />
    </Suspense>
  );
}
