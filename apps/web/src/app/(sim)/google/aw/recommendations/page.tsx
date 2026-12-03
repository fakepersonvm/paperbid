// /google/aw/recommendations — Recommendations. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { RecommendationsPage } from "@/components/google/manage/pages/recommendations";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Recommendations" };

export default function RecommendationsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RecommendationsPage />
    </Suspense>
  );
}
