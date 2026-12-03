"use client";
// Activity history: every change to campaigns, ad sets, ads and the ad account, with who made it
// (you in Ads Manager, the Marketing API, an AI assistant over MCP, the CLI, or Meta itself) and
// when. Filters by item, activity and changed by. OWNER: meta ui-manage.
// Uses the commands team's `meta.activity` query when it returns rows; otherwise builds rows from
// state.log (lib/meta/manage/activity.ts). Source (verified 2026-11):
// https://www.facebook.com/business/help/1660893217540418

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { query } from "@paperbid/engine";
import { useSimState } from "@/lib/sim/provider";
import { metaHref, useMetaAccountId } from "@/lib/meta/manage/account";
import { activityFor, type ActivityRow } from "@/lib/meta/manage/activity";
import { fmtDateTime } from "@/lib/meta/manage/format";
import { MButton, MCheckbox } from "./ui";
import { downloadCsv } from "./csv";
import { CoachTip } from "./coaching";

const TAB = { campaign: "campaigns", adset: "adsets", ad: "ads" } as const;
const PARAM = { campaign: "selected_campaign_ids", adset: "selected_adset_ids", ad: "selected_ad_ids" } as const;
const LEVEL_LABEL = { campaign: "Campaign", adset: "Ad set", ad: "Ad", account: "Ad account" } as const;

export function ActivityHistory() {
  const state = useSimState()!;
  const accountId = useMetaAccountId()!;
  const params = useSearchParams();
  const [entity, setEntity] = useState(params.get("object_id") ?? "");
  const [by, setBy] = useState("all");
  const [q, setQ] = useState("");
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(100);

  const rows = useMemo<ActivityRow[]>(() => {
    // Prefer the engine query if it exists and returns our shape.
    try {
      const r = query<unknown>(state, "meta.activity", { accountId, id: entity || undefined, limit: 500 });
      if (Array.isArray(r) && r.length && typeof (r[0] as ActivityRow).activity === "string" && !failed) return r as ActivityRow[];
    } catch {
      /* fall back */
    }
    return activityFor(state, accountId, { entityId: entity || undefined, includeFailed: failed, limit: 2000 });
  }, [state, accountId, entity, failed]);

  const filtered = rows.filter((r) => (by === "all" || r.changedBy === by) && (!q || `${r.activity} ${r.details} ${r.item}`.toLowerCase().includes(q.toLowerCase())));
  const actors = [...new Set(rows.map((r) => r.changedBy))];
  const entityName = entity ? (state.meta.campaigns[entity] ?? state.meta.adSets[entity] ?? state.meta.ads[entity])?.name : null;

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[20px] font-bold">Activity history</h1>
        <MButton
          className="ml-auto"
          onClick={() => downloadCsv(`activity-history-${accountId}.csv`, [["Activity", "Activity details", "Item changed", "Changed by", "Date and time"], ...filtered.map((r) => [r.activity, r.details, r.item, r.changedBy, r.at])])}
        >
          Export
        </MButton>
      </div>
      <CoachTip id="history" title="Who changed what">
        Activity history is where you check whether a drop in results lines up with an edit. Changes made through the API, an AI assistant (MCP) or the CLI show up here too.
      </CoachTip>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-(--m-rule) bg-(--m-card) p-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search activity" aria-label="Search activity" className="m-focus h-8 w-56 rounded-md border border-(--m-rule) bg-(--m-card) px-2 text-[13px]" />
        <select value={by} onChange={(e) => setBy(e.target.value)} aria-label="Changed by" className="m-focus h-8 rounded-md border border-(--m-rule) bg-(--m-card) px-2 text-[13px]">
          <option value="all">Changed by: Anyone</option>
          {actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        {entity && (
          <span className="inline-flex items-center gap-1 rounded-full bg-(--m-blue-soft) px-2.5 py-1 text-[12px] font-semibold text-(--m-sel-ink)">
            Item: {entityName ?? entity}
            <button type="button" onClick={() => setEntity("")} aria-label="Clear item filter" className="m-focus rounded-full px-1 hover:bg-black/10">
              ×
            </button>
          </span>
        )}
        <label className="ml-auto flex items-center gap-2 text-[13px]">
          <MCheckbox checked={failed} onChange={setFailed} label="Include failed attempts" /> Include failed attempts
        </label>
      </div>
      <div className="m-scroll overflow-x-auto rounded-lg border border-(--m-rule) bg-(--m-card)">
        <table className="w-full text-[13px]">
          <thead className="bg-(--m-card-2) text-left text-[12px] text-(--m-ink-2)">
            <tr>
              <th className="px-3 py-2 font-semibold">Activity</th>
              <th className="px-3 py-2 font-semibold">Activity details</th>
              <th className="px-3 py-2 font-semibold">Item changed</th>
              <th className="px-3 py-2 font-semibold">Changed by</th>
              <th className="px-3 py-2 font-semibold">Date and time</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center text-(--m-ink-3)">
                  No activity yet. Changes you make to this ad account will appear here.
                </td>
              </tr>
            )}
            {filtered.slice(0, limit).map((r) => (
              <tr key={r.seq} className="border-t border-(--m-rule-2) align-top">
                <td className="px-3 py-2 font-semibold">
                  {r.activity}
                  {!r.ok && <span className="block text-[12px] font-normal text-(--m-red)">Failed: {r.error}</span>}
                </td>
                <td className="max-w-[320px] px-3 py-2 text-(--m-ink-2)">{r.details || "—"}</td>
                <td className="px-3 py-2">
                  {r.itemId && r.level && r.level !== "account" ? (
                    <>
                      <Link href={metaHref(`/meta/adsmanager/manage/${TAB[r.level]}`, accountId, { [PARAM[r.level]]: r.itemId })} className="font-semibold text-(--m-blue) hover:underline">
                        {r.item}
                      </Link>
                      <span className="block text-[11px] text-(--m-ink-3)">
                        {LEVEL_LABEL[r.level]} · {r.itemId}
                      </span>
                    </>
                  ) : (
                    <span>{r.item || (r.level === "account" ? "Ad account" : "—")}</span>
                  )}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{r.changedBy}</td>
                <td className="px-3 py-2 whitespace-nowrap text-(--m-ink-2)">{fmtDateTime(r.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > limit && (
        <div className="text-center">
          <MButton onClick={() => setLimit((l) => l + 100)}>See more</MButton>
        </div>
      )}
    </div>
  );
}
