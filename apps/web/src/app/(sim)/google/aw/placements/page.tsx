// /google/aw/placements — Content. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { PlacementsPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Content" };

export default function PlacementsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlacementsPage />
    </Suspense>
  );
}
