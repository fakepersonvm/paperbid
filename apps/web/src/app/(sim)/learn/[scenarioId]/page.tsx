// /learn/[scenarioId]: scenario brief and Start. OWNER: scenarios team.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ScenarioBriefRoute } from "@/components/learn/brief";

export const metadata: Metadata = { title: "Scenario brief" };

export default function ScenarioPage() {
  return (
    <Suspense fallback={<div className="ps-surface flex-1" aria-busy="true" />}>
      <ScenarioBriefRoute />
    </Suspense>
  );
}
