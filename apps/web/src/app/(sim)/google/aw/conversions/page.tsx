// /google/aw/conversions — Conversions. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ConversionsPage } from "@/components/google/create/goals/conversions";

export const metadata: Metadata = { title: "Conversions" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ConversionsPage />
    </Suspense>
  );
}
