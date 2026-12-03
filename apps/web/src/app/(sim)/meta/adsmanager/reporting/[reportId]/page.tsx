// Ads Reporting > saved report. OWNER: meta ui-manage.
import { ReportEditorRoute } from "@/components/meta/manage/report-route";

export const metadata = { title: "Report | Ads Reporting | Meta Ads (simulated)" };

export default function Page({ params }: { params: Promise<{ reportId: string }> }) {
  return <ReportEditorRoute params={params} />;
}
