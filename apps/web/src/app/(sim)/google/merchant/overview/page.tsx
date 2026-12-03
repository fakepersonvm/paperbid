// /google/merchant/overview — Overview. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { MerchantOverviewPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Overview" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <MerchantOverviewPage />
    </Suspense>
  );
}
