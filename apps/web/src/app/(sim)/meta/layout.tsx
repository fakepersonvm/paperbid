// Simulated Ads Manager shell for every /meta/** route. OWNER: meta ui-manage.
// The shell reads ?act= (useSearchParams), so it renders inside a Suspense boundary.
import { Suspense } from "react";
import { MetaShell } from "@/components/meta/manage/shell/meta-shell";

export default function MetaLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="flex-1 bg-[#f0f2f5]" aria-busy="true" />}>
      <MetaShell>{children}</MetaShell>
    </Suspense>
  );
}
