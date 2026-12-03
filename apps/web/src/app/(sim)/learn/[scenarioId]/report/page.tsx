// /learn/[scenarioId]/report: grade report and debrief. OWNER: scenarios team.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ScenarioReportRoute } from "@/components/learn/report";

export const metadata: Metadata = { title: "Grade report" };

export default function ScenarioReportPage() {
  return (
    <Suspense fallback={<div className="ps-surface flex-1" aria-busy="true" />}>
      <ScenarioReportRoute />
    </Suspense>
  );
}
