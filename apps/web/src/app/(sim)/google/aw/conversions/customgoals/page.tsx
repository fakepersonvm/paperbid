// /google/aw/conversions/customgoals — Custom goals. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { CustomGoalsPage } from "@/components/google/create/goals/conversions";

export const metadata: Metadata = { title: "Custom goals" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <CustomGoalsPage />
    </Suspense>
  );
}
