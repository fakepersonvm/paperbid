// /google/aw/audiences — Audiences. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AudiencesPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Audiences" };

export default function AudiencesRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AudiencesPage />
    </Suspense>
  );
}
