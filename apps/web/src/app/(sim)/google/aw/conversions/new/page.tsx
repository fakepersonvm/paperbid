// /google/aw/conversions/new — New conversion action. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { NewConversionActionPage } from "@/components/google/create/goals/conversions";

export const metadata: Metadata = { title: "New conversion action" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <NewConversionActionPage />
    </Suspense>
  );
}
