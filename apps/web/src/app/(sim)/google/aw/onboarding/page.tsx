// /google/aw/onboarding — Set up your account. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { OnboardingPage } from "@/components/google/create/admin/account";

export const metadata: Metadata = { title: "Set up your account" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <OnboardingPage />
    </Suspense>
  );
}
