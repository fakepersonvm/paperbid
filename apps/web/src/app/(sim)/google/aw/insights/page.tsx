// /google/aw/insights — Insights. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { InsightsPage } from "@/components/google/manage/pages/insights";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Insights" };

export default function InsightsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InsightsPage />
    </Suspense>
  );
}
