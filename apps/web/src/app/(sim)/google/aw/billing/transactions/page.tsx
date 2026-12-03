// /google/aw/billing/transactions — Transactions. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { TransactionsPage } from "@/components/google/create/admin/billing";

export const metadata: Metadata = { title: "Transactions" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <TransactionsPage />
    </Suspense>
  );
}
