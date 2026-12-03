// /google/aw/demographics — Demographics. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { DemographicsPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Demographics" };

export default function DemographicsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DemographicsPage />
    </Suspense>
  );
}
