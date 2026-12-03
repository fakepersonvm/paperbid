// /google/aw/experiments — Experiments. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ExperimentsPage } from "@/components/google/create/tools/experiments";

export const metadata: Metadata = { title: "Experiments" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ExperimentsPage />
    </Suspense>
  );
}
