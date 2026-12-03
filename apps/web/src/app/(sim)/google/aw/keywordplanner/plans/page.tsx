// /google/aw/keywordplanner/plans — Saved plans. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { SavedPlansPage } from "@/components/google/planner/keyword-planner";

export const metadata: Metadata = { title: "Saved plans" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <SavedPlansPage />
    </Suspense>
  );
}
