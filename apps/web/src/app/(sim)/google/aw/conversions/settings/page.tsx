// /google/aw/conversions/settings — Conversion settings. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ConversionSettingsPage } from "@/components/google/create/goals/conversions";

export const metadata: Metadata = { title: "Conversion settings" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ConversionSettingsPage />
    </Suspense>
  );
}
