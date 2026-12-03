// /google/aw/keywordplanner/ideas — Keyword ideas. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { KeywordIdeasPage } from "@/components/google/planner/keyword-planner";

export const metadata: Metadata = { title: "Keyword ideas" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <KeywordIdeasPage />
    </Suspense>
  );
}
