// /google/aw/locations — Locations. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { LocationsPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Locations" };

export default function LocationsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LocationsPage />
    </Suspense>
  );
}
