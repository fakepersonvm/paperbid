// Ad account settings (defaults, attribution, placement exclusions, brand safety). OWNER: meta ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountSettingsPage } from "@/components/meta/create/tools/account-settings";

export const metadata: Metadata = { title: "Advertising settings | Meta Ads (simulated)" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <AccountSettingsPage />
    </Suspense>
  );
}
