// /google/aw/keywordplanner/forecast — Forecast. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ForecastPage } from "@/components/google/planner/keyword-planner";

export const metadata: Metadata = { title: "Forecast" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ForecastPage />
    </Suspense>
  );
}
