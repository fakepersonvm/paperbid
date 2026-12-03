// /google/aw/labels — Labels. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { LabelsPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Labels" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <LabelsPage />
    </Suspense>
  );
}
