// /google/aw/accountsettings — Account settings. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AccountSettingsPage } from "@/components/google/create/admin/account";

export const metadata: Metadata = { title: "Account settings" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AccountSettingsPage />
    </Suspense>
  );
}
