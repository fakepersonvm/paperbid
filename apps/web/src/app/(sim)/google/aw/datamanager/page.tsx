// /google/aw/datamanager — Data manager. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { DataManagerPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Data manager" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <DataManagerPage />
    </Suspense>
  );
}
