// Full-screen edit / creation view (adsmanager/manage/campaigns/edit). OWNER: meta ui-create.
// Params like Ads Manager: ?act=&selected_campaign_ids=&selected_adset_ids=&selected_ad_ids=&new=1
import type { Metadata } from "next";
import { Suspense } from "react";
import { EditView } from "@/components/meta/create/tools/edit-view";

export const metadata: Metadata = { title: "Edit | Meta Ads (simulated)" };

export default function MetaEditPage() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <EditView />
    </Suspense>
  );
}
