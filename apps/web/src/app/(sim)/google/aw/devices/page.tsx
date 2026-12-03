// /google/aw/devices — Devices. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { DevicesPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Devices" };

export default function DevicesRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DevicesPage />
    </Suspense>
  );
}
