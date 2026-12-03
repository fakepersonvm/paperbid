// /google/aw/billing/summary — Billing summary. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { BillingSummaryPage } from "@/components/google/create/admin/billing";

export const metadata: Metadata = { title: "Billing summary" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <BillingSummaryPage />
    </Suspense>
  );
}
