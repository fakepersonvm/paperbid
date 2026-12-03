// /google/aw/accountaccess — Access and security. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { AccessPage } from "@/components/google/create/admin/account";

export const metadata: Metadata = { title: "Access and security" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <AccessPage />
    </Suspense>
  );
}
