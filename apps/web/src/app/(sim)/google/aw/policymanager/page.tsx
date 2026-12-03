// /google/aw/policymanager — Policy manager. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { PolicyManagerPage } from "@/components/google/create/tools/policy";

export const metadata: Metadata = { title: "Policy manager" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <PolicyManagerPage />
    </Suspense>
  );
}
