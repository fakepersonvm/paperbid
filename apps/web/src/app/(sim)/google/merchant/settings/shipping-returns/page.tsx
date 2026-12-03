// /google/merchant/settings/shipping-returns — Shipping and returns. OWNER: google ui-create.
import type { Metadata } from "next";
import { Suspense } from "react";
import { GSpinner } from "@/components/google/create/ui";
import { ShippingReturnsPage } from "@/components/google/merchant/pages";

export const metadata: Metadata = { title: "Shipping and returns" };

export default function Page() {
  return (
    <Suspense fallback={<GSpinner />}>
      <ShippingReturnsPage />
    </Suspense>
  );
}
