// /google/aw/keywordplanner — Keyword Planner. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { KeywordPlannerHome } from "@/components/google/planner/keyword-planner";

export const metadata: Metadata = { title: "Keyword Planner" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <KeywordPlannerHome />
    </Suspense>
  );
}
