// /google/aw/products — Products. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ProductsPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Products" };

export default function ProductsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProductsPage />
    </Suspense>
  );
}
