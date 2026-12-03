// /google/merchant/performance — Performance. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { PerformancePage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Performance" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <PerformancePage />
    </Suspense>
  );
}
