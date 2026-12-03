// /google/aw/landingpages — Landing pages. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { LandingPagesPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Landing pages" };

export default function LandingsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LandingPagesPage />
    </Suspense>
  );
}
