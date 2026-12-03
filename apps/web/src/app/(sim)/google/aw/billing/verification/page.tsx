// /google/aw/billing/verification — Advertiser verification. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { VerificationPage } from "@/components/google/create/admin/billing";

export const metadata: Metadata = { title: "Advertiser verification" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <VerificationPage />
    </Suspense>
  );
}
