// /google/aw/productgroups — Product groups. OWNER: google ui-manage.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ProductGroupsPage } from "@/components/google/manage/pages/dimensions";
import { PageSkeleton } from "@/components/google/manage/frame";

export const metadata: Metadata = { title: "Product groups" };

export default function ProductGroupsRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProductGroupsPage />
    </Suspense>
  );
}
