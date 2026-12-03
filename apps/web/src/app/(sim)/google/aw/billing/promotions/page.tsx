// /google/aw/billing/promotions — Promotions. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { PromotionsPage } from "@/components/google/create/admin/billing";

export const metadata: Metadata = { title: "Promotions" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <PromotionsPage />
    </Suspense>
  );
}
