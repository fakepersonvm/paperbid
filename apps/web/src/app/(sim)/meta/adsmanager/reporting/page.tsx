// Ads Reporting (saved reports; ?new=1 opens the report editor). OWNER: meta ui-manage.
import { ReportsList } from "@/components/meta/manage/reporting";

export const metadata = { title: "Ads Reporting | Meta Ads (simulated)" };

export default function Page() {
  return <ReportsList />;
}
