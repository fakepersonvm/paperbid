// /google/merchant/settings/business-info — Business info. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { BusinessInfoPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Business info" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <BusinessInfoPage />
    </Suspense>
  );
}
