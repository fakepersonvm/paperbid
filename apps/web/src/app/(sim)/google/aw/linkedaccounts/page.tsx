// /google/aw/linkedaccounts — Linked accounts. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { LinkedAccountsPage } from "@/components/google/create/admin/account";

export const metadata: Metadata = { title: "Linked accounts" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <LinkedAccountsPage />
    </Suspense>
  );
}
