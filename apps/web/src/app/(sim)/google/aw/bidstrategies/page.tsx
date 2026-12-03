// /google/aw/bidstrategies — Bid strategies. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { BidStrategiesPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Bid strategies" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <BidStrategiesPage />
    </Suspense>
  );
}
