// /google/aw/reporteditor — Report editor. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportEditorPage } from "@/components/google/manage/pages/report-editor";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Report editor" };

export default function ReportEditorRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReportEditorPage />
    </Suspense>
  );
}
