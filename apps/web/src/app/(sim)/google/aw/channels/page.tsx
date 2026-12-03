// /google/aw/channels — Channel performance. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ChannelsPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Channel performance" };

export default function ChannelsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ChannelsPage />
    </Suspense>
  );
}
