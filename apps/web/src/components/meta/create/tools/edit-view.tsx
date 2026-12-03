"use client";
// OWNER: meta ui-create. Client body of /meta/adsmanager/manage/edit. Reads the Ads Manager-style
// selection params, hosts <MetaEditPanel layout="fullscreen"/>, keeps the URL in sync while the
// learner navigates the tree, and opens "Create new campaign" when no ids are given.

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMetaAct, metaHref } from "@/lib/meta/create/hooks";
import { MetaEditPanel } from "../edit-panel";
import { CreateCampaignDialog } from "../create-campaign-dialog";
import { MSpinner } from "../ui/primitives";

type Level = "campaign" | "adset" | "ad";
const PARAM: Record<Level, string> = { campaign: "selected_campaign_ids", adset: "selected_adset_ids", ad: "selected_ad_ids" };
const TABLE: Record<Level, string> = { campaign: "campaigns", adset: "adsets", ad: "ads" };

function readSelection(params: URLSearchParams | { get(k: string): string | null }): { level: Level; ids: string[] } | null {
  // Right after "Create new campaign" (new=1 with all three ids) Ads Manager opens the campaign level
  // first; otherwise the most specific selection wins.
  const order: Level[] = params.get("new") === "1" ? ["campaign", "adset", "ad"] : ["ad", "adset", "campaign"];
  for (const l of order) {
    const ids = (params.get(PARAM[l]) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (ids.length) return { level: l, ids };
  }
  return null;
}

export function EditView() {
  const params = useSearchParams();
  const router = useRouter();
  const { accountId, ready } = useMetaAct();
  const [createOpen, setCreateOpen] = useState(true);
  const isNew = params.get("new") === "1";
  const selection = readSelection(params);

  if (!ready) return <MSpinner label="Loading Ads Manager" />;
  if (!accountId) return null;

  if (!selection)
    return (
      <div className="flex-1 bg-(--m-bg)">
        <CreateCampaignDialog
          accountId={accountId}
          open={createOpen}
          onClose={() => {
            setCreateOpen(false);
            router.push(metaHref(accountId, "/meta/adsmanager/manage/campaigns"));
          }}
          onCreated={(ids) => router.replace(metaHref(accountId, "/meta/adsmanager/manage/edit", { selected_campaign_ids: ids.campaignId, new: 1 }))}
        />
      </div>
    );

  const go = (s: { level: Level; ids: string[] }) => router.replace(metaHref(accountId, "/meta/adsmanager/manage/edit", { [PARAM[s.level]]: s.ids.join(","), new: isNew ? 1 : null }), { scroll: false });

  return (
    <MetaEditPanel
      accountId={accountId}
      selection={selection}
      layout="fullscreen"
      mode={isNew ? "create" : "edit"}
      onSelectionChange={go}
      onClose={() => router.push(metaHref(accountId, `/meta/adsmanager/manage/${TABLE[selection.level]}`, { [PARAM[selection.level]]: selection.ids.join(",") }))}
      onPublished={(r) => {
        const campaign = r.published.find((p) => p.level === "campaign")?.id;
        router.push(metaHref(accountId, "/meta/adsmanager/manage/campaigns", campaign ? { selected_campaign_ids: campaign } : {}));
      }}
    />
  );
}
