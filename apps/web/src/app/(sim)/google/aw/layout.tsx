// Google Ads (simulated) app chrome: top bar, left page menu, account banners. OWNER: google ui-manage.
import { Suspense } from "react";
import { GoogleAdsShell } from "@/components/google/shell/app-shell";
import { PageSkeleton } from "@/components/google/manage/frame";

export default function GoogleAdsLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <GoogleAdsShell>
        <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
      </GoogleAdsShell>
    </Suspense>
  );
}
