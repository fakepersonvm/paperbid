// /google/aw/exclusionlists — Exclusion lists. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ExclusionListsPage } from "@/components/google/create/tools/library";

export const metadata: Metadata = { title: "Exclusion lists" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ExclusionListsPage />
    </Suspense>
  );
}
