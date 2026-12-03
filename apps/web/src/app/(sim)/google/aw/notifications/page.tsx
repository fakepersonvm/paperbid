// /google/aw/notifications — Notifications. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { NotificationsPage } from "@/components/google/manage/pages/notifications";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NotificationsPage />
    </Suspense>
  );
}
