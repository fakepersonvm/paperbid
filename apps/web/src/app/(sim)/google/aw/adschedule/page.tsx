// /google/aw/adschedule — Ad schedule. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AdSchedulePage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Ad schedule" };

export default function AdScheduleRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdSchedulePage />
    </Suspense>
  );
}
