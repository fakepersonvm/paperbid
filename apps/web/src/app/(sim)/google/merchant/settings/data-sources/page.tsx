// /google/merchant/settings/data-sources — Data sources. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { DataSourcesPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Data sources" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <DataSourcesPage />
    </Suspense>
  );
}
