// /google/aw/overview — Overview. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { OverviewPage } from "@/components/google/manage/pages/overview";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Overview" };

export default function OverviewRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OverviewPage />
    </Suspense>
  );
}
