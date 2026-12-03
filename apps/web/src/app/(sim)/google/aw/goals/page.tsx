// /google/aw/goals — Goals summary. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { GoalsSummaryPage } from "@/components/google/create/goals/conversions";

export const metadata: Metadata = { title: "Goals summary" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <GoalsSummaryPage />
    </Suspense>
  );
}
