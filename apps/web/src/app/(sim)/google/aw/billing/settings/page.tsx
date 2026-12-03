// /google/aw/billing/settings — Billing settings. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { BillingSettingsPage } from "@/components/google/create/admin/billing";

export const metadata: Metadata = { title: "Billing settings" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <BillingSettingsPage />
    </Suspense>
  );
}
