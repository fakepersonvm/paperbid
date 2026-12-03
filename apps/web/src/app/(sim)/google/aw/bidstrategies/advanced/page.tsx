// /google/aw/bidstrategies/advanced: Bid strategies > Advanced controls (seasonality adjustments, data exclusions). OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AdvancedControlsPage } from "@/components/google/create/tools/bidding-adjustments";

export const metadata: Metadata = { title: "Advanced controls" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AdvancedControlsPage />
    </Suspense>
  );
}
