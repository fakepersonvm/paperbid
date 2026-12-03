// /google/merchant/settings/apps-services — Apps and services. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AppsServicesPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Apps and services" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AppsServicesPage />
    </Suspense>
  );
}
