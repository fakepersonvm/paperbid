// /google/aw/conversions/detail — Conversion action details. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ConversionDetailPage } from "@/components/google/create/goals/conversions";

export const metadata: Metadata = { title: "Conversion action details" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ConversionDetailPage />
    </Suspense>
  );
}
