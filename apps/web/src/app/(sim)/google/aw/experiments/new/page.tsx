// /google/aw/experiments/new — New experiment. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { NewExperimentPage } from "@/components/google/create/tools/experiments";

export const metadata: Metadata = { title: "New experiment" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <NewExperimentPage />
    </Suspense>
  );
}
