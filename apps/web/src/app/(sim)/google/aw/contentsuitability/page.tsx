// /google/aw/contentsuitability — Content suitability. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ContentSuitabilityPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Content suitability" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ContentSuitabilityPage />
    </Suspense>
  );
}
