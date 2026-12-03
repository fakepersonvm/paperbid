"use client";
// Unwraps the dynamic [reportId] param for the report editor. OWNER: meta ui-manage.
import { use } from "react";
import { ReportEditor } from "./reporting";

export function ReportEditorRoute({ params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = use(params);
  return <ReportEditor reportId={decodeURIComponent(reportId)} />;
}
