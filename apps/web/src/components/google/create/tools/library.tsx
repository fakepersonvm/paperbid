"use client";
// Tools > Shared library & Budgets and bidding: portfolio bid strategies, shared budgets, exclusion lists
// (negative keyword lists, placement exclusion lists), brand lists, asset library, labels, content suitability
// and Data manager. Sources: https://support.google.com/google-ads/answer/6263072 (portfolio strategies),
// /10487128 (shared budgets), /2453983 (negative keyword lists), /13432130 (brand lists), /2475865 (labels),
// /12764663 (content suitability). Verified 2026-11. OWNER: google ui-create.

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GDialog, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTable, GTabs, GTextField, GTextarea, KeyValue, StatusDot } from "../ui";
import { useGRun, useGoogle, type GoogleContext } from "../hooks";
import {
  ASSET_SOURCE_LABELS,
  ASSET_TYPES,
  BID_LIMITS,
  BID_STRATEGIES,
  BID_STRATEGY_STATUS,
  CONTENT_SUITABILITY,
  SHARED_BUDGETS,
  TARGET_IMPRESSION_SHARE_LOCATIONS,
  campaignsUsingBudget,
  campaignsUsingPortfolio,
  type GoogleAsset,
  type GoogleBidStrategyType,
  type GoogleSharedSetType,
} from "../lib/engine";
import type { SimState } from "@paperbid/engine";
import { keywordsForPayload, formatNotation } from "../lib/keywords";
import { money, gDate, num } from "../lib/format";
import { NoAccount } from "../wizard/campaign-wizard";
import { SimImg } from "@/components/google/editors/previews";
import { BidStrategyTabs } from "./bidding-adjustments";

/** Portfolio-capable strategies (Tools > Bid strategies). */
const PORTFOLIO_TYPES = (Object.keys(BID_STRATEGIES) as GoogleBidStrategyType[]).filter((t) => BID_STRATEGIES[t].portfolio);

function Gate({ ctx, children }: { ctx: GoogleContext; children: React.ReactNode }) {
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account) return <NoAccount />;
  return <>{children}</>;
}

// ---------------------------------------------------------------------------------------------
// Bid strategies
// ---------------------------------------------------------------------------------------------

export function BidStrategiesPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<GoogleBidStrategyType>("MAXIMIZE_CONVERSIONS");
  const [target, setTarget] = useState("");
  const [maxCpc, setMaxCpc] = useState("");
  const [minCpc, setMinCpc] = useState("");
  const [tisLoc, setTisLoc] = useState("TOP_OF_PAGE");
  const [tisPct, setTisPct] = useState("65");
  const [err, setErr] = useState<string | null>(null);
  const list = Object.values(ctx.g.biddingStrategies).filter((s) => s.customerId === ctx.accountId && s.status !== "REMOVED");
  const spec = BID_STRATEGIES[type];
  const save = async () => {
    setErr(null);
    if (!name.trim()) return setErr("Enter a name");
    if (list.some((s) => s.name.toLowerCase() === name.trim().toLowerCase())) return setErr("A bid strategy with this name already exists");
    const settings: Record<string, unknown> = { type, targetCpa: null, targetRoas: null, targetImpressionShare: null, maxCpcBidLimit: maxCpc ? Number(maxCpc) : null, minCpcBidLimit: minCpc ? Number(minCpc) : null, enhancedCpcEnabled: false, targetCpm: null, targetCpv: null, targetCpc: null, exploration: null };
    if (spec.fields.includes("targetCpa")) settings.targetCpa = target ? Number(target) : null;
    if (spec.fields.includes("targetRoas")) settings.targetRoas = target ? Number(target) / 100 : null;
    if (spec.fields.includes("targetImpressionShare")) settings.targetImpressionShare = { location: tisLoc, fraction: Number(tisPct) / 100, maxCpcBidLimit: maxCpc ? Number(maxCpc) : null };
    if ((type === "TARGET_CPA" || type === "TARGET_ROAS") && !target) return setErr(`Enter a target ${type === "TARGET_CPA" ? "CPA" : "ROAS"}`);
    if (type === "TARGET_CPA" && Number(target) < BID_LIMITS.minTargetCpa) return setErr("Enter a target CPA of at least $0.01");
    const r = await run("google.bidStrategy.create", { customerId: ctx.accountId, name: name.trim(), settings }, { success: "Bid strategy saved", surface: "save", quietErrors: true });
    if (!r.ok) return setErr(r.error?.message ?? "Couldn't save");
    setOpen(false);
    setName("");
    setTarget("");
  };
  return (
    <Gate ctx={ctx}>
      <GPage title="Bid strategies" subtitle="Portfolio bid strategies group campaigns so bids are optimized across all of them" actions={<GButton variant="primary" onClick={() => setOpen(true)}><Plus className="size-4" /> Bid strategy</GButton>}>
        <BidStrategyTabs active="strategies" />
        <GCard padded={false}>
          <GTable
            rows={list}
            rowKey={(s) => s.id}
            empty={<GEmpty title="No portfolio bid strategies">Create one to share a strategy across campaigns.</GEmpty>}
            columns={[
              { id: "n", header: "Bid strategy", cell: (s) => s.name },
              { id: "t", header: "Type", cell: (s) => BID_STRATEGIES[s.settings.type].label },
              { id: "st", header: "Status", cell: (s) => <StatusDot tone={s.serving.status.startsWith("LEARNING") ? "yellow" : s.serving.status.startsWith("MISCONFIGURED") ? "red" : s.serving.status.startsWith("LIMITED") ? "yellow" : "green"} label={BID_STRATEGY_STATUS[s.serving.status].label} title={BID_STRATEGY_STATUS[s.serving.status].detail} /> },
              { id: "tg", header: "Target", align: "right", cell: (s) => (s.settings.targetCpa != null ? `${money(s.settings.targetCpa)} CPA` : s.settings.targetRoas != null ? `${Math.round(s.settings.targetRoas * 100)}% ROAS` : s.settings.targetImpressionShare ? `${Math.round(s.settings.targetImpressionShare.fraction * 100)}% IS` : "—") },
              { id: "c", header: "Campaigns", align: "right", cell: (s) => num(ctx.state ? campaignsUsingPortfolio(ctx.state as SimState, s.id).length : 0) },
              {
                id: "x",
                header: "",
                cell: (s) => (
                  <GButton size="sm" variant="text" onClick={() => void run("google.bidStrategy.remove", { strategyId: s.id }, { success: "Bid strategy removed" })}>
                    Remove
                  </GButton>
                ),
              },
            ]}
          />
        </GCard>
      </GPage>
      <GDialog
        open={open}
        onClose={() => setOpen(false)}
        title="New portfolio bid strategy"
        footer={
          <>
            <GButton variant="text" onClick={() => setOpen(false)}>
              Cancel
            </GButton>
            <GButton variant="primary" onClick={() => void save()}>
              Save
            </GButton>
          </>
        }
      >
        <div className="space-y-3">
          <GTextField label="Name" value={name} onChange={setName} double={false} />
          <GField label="Bid strategy type">
            <GSelect value={type} onChange={(e) => setType(e.target.value as GoogleBidStrategyType)} options={PORTFOLIO_TYPES.map((t) => ({ value: t, label: BID_STRATEGIES[t].label }))} />
          </GField>
          <p className="text-xs text-(--g-text-2)">{spec.description}</p>
          {(spec.fields.includes("targetCpa") || spec.fields.includes("targetRoas")) && (
            <GField label={spec.fields.includes("targetCpa") ? `Target CPA${type === "MAXIMIZE_CONVERSIONS" ? " (optional)" : ""}` : `Target ROAS${type === "MAXIMIZE_CONVERSION_VALUE" ? " (optional)" : ""}`}>
              <GInput className="w-40" prefix={spec.fields.includes("targetCpa") ? "$" : undefined} suffix={spec.fields.includes("targetRoas") ? "%" : undefined} value={target} onChange={(e) => setTarget(e.target.value)} />
            </GField>
          )}
          {spec.fields.includes("targetImpressionShare") && (
            <div className="grid grid-cols-2 gap-3">
              <GField label="Where">
                <GSelect value={tisLoc} onChange={(e) => setTisLoc(e.target.value)} options={TARGET_IMPRESSION_SHARE_LOCATIONS.map((l) => ({ value: l.id, label: l.label }))} />
              </GField>
              <GField label="Impression share">
                <GInput suffix="%" value={tisPct} onChange={(e) => setTisPct(e.target.value)} />
              </GField>
            </div>
          )}
          {(spec.fields.includes("maxCpcBidLimit") || spec.fields.includes("targetImpressionShare")) && (
            <GField label="Maximum CPC bid limit" optional>
              <GInput className="w-40" prefix="$" value={maxCpc} onChange={(e) => setMaxCpc(e.target.value)} />
            </GField>
          )}
          {spec.fields.includes("minCpcBidLimit") && (
            <GField label="Minimum CPC bid limit" optional>
              <GInput className="w-40" prefix="$" value={minCpc} onChange={(e) => setMinCpc(e.target.value)} />
            </GField>
          )}
          {err && <p className="text-sm text-(--g-red)">{err}</p>}
        </div>
      </GDialog>
    </Gate>
  );
}

// ---------------------------------------------------------------------------------------------
// Shared budgets
// ---------------------------------------------------------------------------------------------

export function SharedBudgetsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cids, setCids] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const list = Object.values(ctx.g.budgets).filter((b) => b.customerId === ctx.accountId && b.explicitlyShared && b.status !== "REMOVED");
  const eligible = Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED" && SHARED_BUDGETS.campaignTypes.includes(c.type) && !c.experiment);
  return (
    <Gate ctx={ctx}>
      <GPage title="Shared budgets" subtitle="Share one daily budget across Search, Shopping and Display campaigns" actions={<GButton variant="primary" onClick={() => setOpen(true)}><Plus className="size-4" /> Shared budget</GButton>}>
        <GBanner tone="info">Campaigns on a shared budget can&apos;t use a non-portfolio Maximize conversions or Maximize conversion value strategy (their bid strategy becomes Misconfigured), and can&apos;t be used in experiments.</GBanner>
        <GCard padded={false} className="mt-4">
          <GTable
            rows={list}
            rowKey={(b) => b.id}
            empty={<GEmpty title="No shared budgets" />}
            columns={[
              { id: "n", header: "Budget name", cell: (b) => b.name },
              { id: "a", header: "Amount", align: "right", cell: (b) => `${money(b.amount)}/day` },
              { id: "s", header: "Spent today", align: "right", cell: (b) => money(b.serving.spentToday) },
              { id: "c", header: "Campaigns", cell: (b) => (ctx.state ? campaignsUsingBudget(ctx.state as SimState, b.id).map((c) => c.name).join(", ") || "—" : "—") },
              { id: "st", header: "Status", cell: (b) => <StatusDot tone={b.serving.limited ? "yellow" : "green"} label={b.serving.limited ? "Limited by budget" : "Eligible"} /> },
              {
                id: "x",
                header: "",
                cell: (b) => (
                  <span className="flex gap-1">
                    <GButton
                      size="sm"
                      variant="text"
                      onClick={() => {
                        const v = window.prompt("New daily amount", String(b.amount ?? ""));
                        if (v) void run("google.budget.update", { budgetId: b.id, amount: Number(v) }, { success: "Budget updated", surface: "save" });
                      }}
                    >
                      Edit
                    </GButton>
                    <GButton size="sm" variant="text" onClick={() => void run("google.budget.remove", { budgetId: b.id }, { success: "Budget removed" })}>
                      Remove
                    </GButton>
                  </span>
                ),
              },
            ]}
          />
        </GCard>
      </GPage>
      <GDialog
        open={open}
        onClose={() => setOpen(false)}
        title="New shared budget"
        footer={
          <>
            <GButton variant="text" onClick={() => setOpen(false)}>
              Cancel
            </GButton>
            <GButton
              variant="primary"
              onClick={async () => {
                setErr(null);
                const r = await run<{ id: string }>("google.budget.create", { customerId: ctx.accountId, name: name.trim(), amount: Number(amount), shared: true }, { quietErrors: true, surface: "save" });
                if (!r.ok) return setErr(r.error?.message ?? "Couldn't save");
                // Moving a campaign to a shared budget is a campaign budget change.
                for (const cid of cids) await run("google.campaign.setBudget", { campaignId: cid, budgetId: r.data?.id }, { quietErrors: true });
                (await import("@/components/ui/toast")).toast({ title: "Shared budget saved", variant: "success" });
                setOpen(false);
              }}
            >
              Save
            </GButton>
          </>
        }
      >
        <div className="space-y-3">
          <GTextField label="Budget name" value={name} onChange={setName} max={256} double={false} />
          <GField label="Average daily budget">
            <GInput className="w-40" prefix="$" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </GField>
          <p className="text-sm font-medium">Apply to campaigns</p>
          {eligible.map((c) => (
            <GCheckbox key={c.id} checked={cids.includes(c.id)} onChange={(v) => setCids(v ? [...cids, c.id] : cids.filter((x) => x !== c.id))} label={c.name} description={BID_STRATEGIES[c.bidding.type].label} />
          ))}
          {eligible.length === 0 && <p className="text-xs text-(--g-text-2)">No eligible Search, Shopping or Display campaigns.</p>}
          {err && <p className="text-sm text-(--g-red)">{err}</p>}
        </div>
      </GDialog>
    </Gate>
  );
}

// ---------------------------------------------------------------------------------------------
// Exclusion lists & brand lists
// ---------------------------------------------------------------------------------------------

function SharedSetList({ ctx, type, title, description, itemLabel, max, maxLists }: { ctx: GoogleContext; type: GoogleSharedSetType; title: string; description: string; itemLabel: string; max: number; maxLists: number }) {
  const run = useGRun();
  const [open, setOpen] = useState<string | "new" | null>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [applyIds, setApplyIds] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const lists = Object.values(ctx.g.sharedSets).filter((s) => s.customerId === ctx.accountId && s.type === type && s.status !== "REMOVED");
  const members = (id: string) => Object.values(ctx.g.sharedCriteria).filter((c) => c.sharedSetId === id);
  const label = (t: (typeof ctx.g.sharedCriteria)[string]["target"]) => (t.kind === "KEYWORD" ? formatNotation(t.text, t.matchType) : t.kind === "PLACEMENT" ? t.url : t.kind === "BRAND" ? t.brandName : t.kind === "YOUTUBE_CHANNEL" ? t.channelId : t.url);
  const campaigns = Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED");
  const startEdit = (id: string) => {
    const l = ctx.g.sharedSets[id]!;
    setName(l.name);
    setText(members(id).map((m) => label(m.target)).join("\n"));
    setApplyIds(campaigns.filter((c) => c.sharedSetIds.includes(id)).map((c) => c.id));
    setOpen(id);
  };
  const items = () => {
    const ls = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (type === "NEGATIVE_KEYWORDS") return keywordsForPayload(text);
    if (type === "BRAND_LIST") return ls.map((b) => ({ brandName: b, entityId: null }));
    return ls;
  };
  const save = async () => {
    setErr(null);
    const it = items();
    if (!name.trim()) return setErr("Enter a list name");
    if (it.length > max) return setErr(`Lists can have up to ${num(max)} ${itemLabel.toLowerCase()}s`);
    const cmd = type === "NEGATIVE_KEYWORDS" ? "negativeKeywordList" : type === "BRAND_LIST" ? "brandList" : "placementExclusionList";
    const field = type === "NEGATIVE_KEYWORDS" ? "keywords" : type === "BRAND_LIST" ? "brands" : "placements";
    let r;
    let listId = open !== "new" ? open : null;
    if (open === "new") {
      if (lists.length >= maxLists) return setErr(`You can have up to ${maxLists} lists`);
      r = await run<{ id: string }>(`google.${cmd}.create`, { customerId: ctx.accountId, name: name.trim(), [field]: it }, { quietErrors: true, surface: "save" });
      listId = r.data?.id ?? null;
    } else {
      const before = members(open!).map((m) => m.id);
      r = await run(`google.${cmd}.update`, { listId: open, name: name.trim(), add: it, remove: before, [field]: it }, { quietErrors: true, surface: "save" });
    }
    if (!r.ok) return setErr(r.error?.message ?? "Couldn't save");
    if (listId && type !== "BRAND_LIST") {
      for (const c of campaigns) {
        const has = c.sharedSetIds.includes(listId);
        const want = applyIds.includes(c.id);
        if (has !== want) await run("google.campaign.setSharedSets", { campaignId: c.id, ...(want ? { add: [listId] } : { remove: [listId] }) }, { quietErrors: true });
      }
    }
    (await import("@/components/ui/toast")).toast({ title: "List saved", variant: "success" });
    setOpen(null);
  };
  return (
    <>
      <GCard title={title} description={description} actions={<GButton size="sm" variant="primary" onClick={() => (setName(""), setText(""), setApplyIds([]), setOpen("new"))}><Plus className="size-4" /> List</GButton>} padded={false}>
        <GTable
          rows={lists}
          rowKey={(l) => l.id}
          onRowClick={(l) => startEdit(l.id)}
          empty={<GEmpty title="No lists yet" />}
          columns={[
            { id: "n", header: "List name", cell: (l) => <span className="text-(--g-primary)">{l.name}</span> },
            { id: "c", header: itemLabel + "s", align: "right", cell: (l) => num(members(l.id).length) },
            { id: "a", header: "Applied to", cell: (l) => campaigns.filter((c) => c.sharedSetIds.includes(l.id) || c.performanceMax?.brandExclusionSetIds.includes(l.id) || c.search?.aiMax.brandExclusionSetIds.includes(l.id)).map((c) => c.name).join(", ") || "—" },
            { id: "x", header: "", cell: (l) => <GButton size="sm" variant="text" onClick={(e) => (e.stopPropagation(), void run(`google.${type === "NEGATIVE_KEYWORDS" ? "negativeKeywordList" : type === "BRAND_LIST" ? "brandList" : "placementExclusionList"}.remove`, { listId: l.id }, { success: "List removed" }))}>Remove</GButton> },
          ]}
        />
      </GCard>
      <GDialog
        open={!!open}
        onClose={() => setOpen(null)}
        size="lg"
        title={open === "new" ? `New ${title.toLowerCase().replace(/s$/, "")}` : `Edit ${name}`}
        footer={
          <>
            <GButton variant="text" onClick={() => setOpen(null)}>
              Cancel
            </GButton>
            <GButton variant="primary" onClick={() => void save()}>
              Save
            </GButton>
          </>
        }
      >
        <div className="space-y-3">
          <GTextField label="List name" value={name} onChange={setName} max={256} double={false} />
          <GField label={`${itemLabel}s (one per line)`} hint={type === "NEGATIVE_KEYWORDS" ? 'Use "phrase" or [exact] notation. Negative keywords don\'t match close variants.' : type === "BRAND_LIST" ? "Brand names. Unverified brands can be used for exclusions." : "Websites, YouTube channels, videos or apps"}>
            <GTextarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          </GField>
          {type !== "BRAND_LIST" && (
            <div>
              <p className="text-sm font-medium">Apply to campaigns</p>
              {campaigns.filter((c) => (type === "NEGATIVE_KEYWORDS" ? ["SEARCH", "SHOPPING", "PERFORMANCE_MAX"].includes(c.type) : ["DISPLAY", "VIDEO", "DEMAND_GEN", "PERFORMANCE_MAX"].includes(c.type))).map((c) => (
                <GCheckbox key={c.id} checked={applyIds.includes(c.id)} onChange={(v) => setApplyIds(v ? [...applyIds, c.id] : applyIds.filter((x) => x !== c.id))} label={c.name} />
              ))}
            </div>
          )}
          {type === "BRAND_LIST" && <p className="text-xs text-(--g-text-2)">Apply brand lists as brand exclusions in Performance Max and AI Max campaign settings.</p>}
          {err && <p className="text-sm text-(--g-red)">{err}</p>}
        </div>
      </GDialog>
    </>
  );
}

export function ExclusionListsPage() {
  const ctx = useGoogle();
  const [tab, setTab] = useState<"kw" | "pl">("kw");
  return (
    <Gate ctx={ctx}>
      <GPage title="Exclusion lists">
        <GTabs<"kw" | "pl"> tabs={[{ id: "kw", label: "Negative keyword lists" }, { id: "pl", label: "Placement exclusion lists" }]} value={tab} onChange={setTab} />
        {tab === "kw" ? (
          <SharedSetList ctx={ctx} type="NEGATIVE_KEYWORDS" title="Negative keyword lists" description="Up to 20 lists of 5,000 negative keywords, applied at the campaign level" itemLabel="Keyword" max={5000} maxLists={20} />
        ) : (
          <SharedSetList ctx={ctx} type="NEGATIVE_PLACEMENTS" title="Placement exclusion lists" description="Up to 20 lists of 65,000 placements for Display, Video, Demand Gen and Performance Max" itemLabel="Placement" max={65000} maxLists={20} />
        )}
      </GPage>
    </Gate>
  );
}

export function BrandListsPage() {
  const ctx = useGoogle();
  return (
    <Gate ctx={ctx}>
      <GPage title="Brand lists" subtitle="Lists of brands used for brand exclusions (Performance Max, AI Max) and brand inclusions (AI Max)">
        <SharedSetList ctx={ctx} type="BRAND_LIST" title="Brand lists" description="Brand exclusions apply to Search and Shopping inventory" itemLabel="Brand" max={1000} maxLists={1000} />
      </GPage>
    </Gate>
  );
}

// ---------------------------------------------------------------------------------------------
// Asset library
// ---------------------------------------------------------------------------------------------

function assetLabel(a: GoogleAsset): string {
  const d = a.data;
  switch (d.type) {
    case "TEXT":
      return d.text;
    case "IMAGE":
      return a.name ?? d.image.alt ?? "Image";
    case "YOUTUBE_VIDEO":
      return d.title;
    case "SITELINK":
      return d.linkText;
    case "CALLOUT":
      return d.calloutText;
    case "STRUCTURED_SNIPPET":
      return `${d.header}: ${d.values.join(", ")}`;
    case "CALL":
      return d.phoneNumber;
    case "LEAD_FORM":
      return d.headline;
    case "PRICE":
      return d.offerings.map((o) => o.header).join(", ");
    case "PROMOTION":
      return d.promotionTarget;
    case "LOCATION":
      return d.businessName;
    case "MOBILE_APP":
      return d.appId;
    default:
      return a.type;
  }
}

export function AssetLibraryPage() {
  const ctx = useGoogle();
  const [tab, setTab] = useState<"IMAGE" | "YOUTUBE_VIDEO" | "TEXT" | "OTHER">("IMAGE");
  const assets = Object.values(ctx.g.assets).filter((a) => a.customerId === ctx.accountId);
  const list = assets.filter((a) => (tab === "OTHER" ? !["IMAGE", "YOUTUBE_VIDEO", "TEXT"].includes(a.type) : a.type === tab));
  const linkCount = (id: string) => Object.values(ctx.g.assetLinks).filter((l) => l.assetId === id && l.status !== "REMOVED").length;
  return (
    <Gate ctx={ctx}>
      <GPage title="Asset library" subtitle="Images, videos and other assets used across your account">
        <GTabs<typeof tab>
          tabs={[
            { id: "IMAGE", label: "Images", count: assets.filter((a) => a.type === "IMAGE").length },
            { id: "YOUTUBE_VIDEO", label: "Videos", count: assets.filter((a) => a.type === "YOUTUBE_VIDEO").length },
            { id: "TEXT", label: "Text", count: assets.filter((a) => a.type === "TEXT").length },
            { id: "OTHER", label: "Other", count: assets.filter((a) => !["IMAGE", "YOUTUBE_VIDEO", "TEXT"].includes(a.type)).length },
          ]}
          value={tab}
          onChange={setTab}
        />
        {tab === "IMAGE" ? (
          list.length === 0 ? (
            <GCard>
              <GEmpty title="No images yet">Images you add to campaigns and asset groups are saved here.</GEmpty>
            </GCard>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {list.map((a) => {
                const im = a.data.type === "IMAGE" ? a.data.image : null;
                return (
                  <div key={a.id} className="rounded-lg border border-(--g-border) bg-(--g-surface) p-2">
                    <SimImg image={im} className="h-28 w-full object-contain" />
                    <p className="mt-1 truncate text-xs">{assetLabel(a)}</p>
                    <p className="text-[10px] text-(--g-text-2)">
                      {im?.width}×{im?.height} · used {linkCount(a.id)}×
                    </p>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <GCard padded={false}>
            <GTable
              rows={list}
              rowKey={(a) => a.id}
              empty={<GEmpty title="No assets here yet" />}
              columns={[
                { id: "a", header: "Asset", cell: (a) => <span className="line-clamp-2">{assetLabel(a)}</span> },
                { id: "t", header: "Asset type", cell: (a) => ASSET_TYPES[a.type]?.label ?? (a.type === "TEXT" ? "Text" : a.type === "YOUTUBE_VIDEO" ? "Video" : a.type) },
                { id: "s", header: "Source", cell: (a) => ASSET_SOURCE_LABELS[a.source] },
                { id: "p", header: "Status", cell: (a) => <StatusDot tone={a.policy.approvalStatus === "APPROVED" ? "green" : a.policy.approvalStatus === "DISAPPROVED" ? "red" : a.policy.approvalStatus === "APPROVED_LIMITED" ? "yellow" : "grey"} label={a.policy.approvalStatus === "APPROVED" ? "Approved" : a.policy.approvalStatus === "DISAPPROVED" ? "Disapproved" : a.policy.approvalStatus === "APPROVED_LIMITED" ? "Approved (limited)" : "Under review"} /> },
                { id: "u", header: "Used in", align: "right", cell: (a) => num(linkCount(a.id)) },
                { id: "c", header: "Created", cell: (a) => gDate(a.createdAt) },
              ]}
            />
          </GCard>
        )}
      </GPage>
    </Gate>
  );
}

// ---------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------

// Paperbid's own label swatches (not the real product's label palette).
const LABEL_COLORS = ["#CF6A0C", "#3B49B8", "#1B7A3E", "#C5362B", "#7E44C9", "#C99400", "#0E8478", "#5B6168"];

export function LabelsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [color, setColor] = useState(LABEL_COLORS[0]!);
  const [err, setErr] = useState<string | null>(null);
  const labels = Object.values(ctx.g.labels).filter((l) => l.customerId === ctx.accountId && l.status !== "REMOVED");
  return (
    <Gate ctx={ctx}>
      <GPage title="Labels" subtitle="Organize campaigns, ad groups, ads and keywords with labels">
        <GCard title="Create label" className="mb-4">
          <div className="flex flex-wrap items-end gap-3">
            <GTextField label="Label name" value={name} onChange={setName} max={80} double={false} className="w-64" error={err} />
            <GTextField label="Description" optional value={desc} onChange={setDesc} double={false} className="w-72" />
            <div className="flex gap-1 pb-2" role="radiogroup" aria-label="Color">
              {LABEL_COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)} className={`size-6 rounded-full ${color === c ? "ring-2 ring-(--g-primary) ring-offset-2" : ""}`} style={{ background: c }} />
              ))}
            </div>
            <GButton
              variant="primary"
              onClick={async () => {
                setErr(null);
                if (!name.trim()) return setErr("Enter a label name");
                const r = await run("google.label.create", { customerId: ctx.accountId, name: name.trim(), backgroundColor: color, description: desc }, { success: "Label created", surface: "save", quietErrors: true });
                if (!r.ok) return setErr(r.error?.message ?? "Couldn't save");
                setName("");
                setDesc("");
              }}
            >
              Save
            </GButton>
          </div>
        </GCard>
        <GCard padded={false}>
          <GTable
            rows={labels}
            rowKey={(l) => l.id}
            empty={<GEmpty title="No labels" />}
            columns={[
              { id: "n", header: "Label", cell: (l) => <span className="inline-flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: l.backgroundColor }} />{l.name}</span> },
              { id: "d", header: "Description", cell: (l) => l.description || "—" },
              { id: "u", header: "Campaigns", align: "right", cell: (l) => num(Object.values(ctx.g.campaigns).filter((c) => c.labelIds.includes(l.id)).length) },
              { id: "x", header: "", cell: (l) => <GButton size="sm" variant="text" onClick={() => void run("google.label.remove", { labelId: l.id, customerId: ctx.accountId }, { success: "Label removed" })}><Trash2 className="size-4" /></GButton> },
            ]}
          />
        </GCard>
      </GPage>
    </Gate>
  );
}

// ---------------------------------------------------------------------------------------------
// Content suitability
// ---------------------------------------------------------------------------------------------

const CONTENT_LABELS = [
  { id: "DL_G", label: "DL-G: Content suitable for general audiences" },
  { id: "DL_PG", label: "DL-PG: Content suitable for most audiences with parental guidance" },
  { id: "DL_T", label: "DL-T: Content suitable for teen and older audiences" },
  { id: "DL_MA", label: "DL-MA: Content suitable only for mature audiences" },
  { id: "NOT_YET_RATED", label: "Content not yet labeled" },
  { id: "LIVE_STREAMING_VIDEO", label: "Live streaming videos" },
  { id: "EMBEDDED_VIDEO", label: "Embedded YouTube videos" },
] as const;

export function ContentSuitabilityPage() {
  const ctx = useGoogle();
  const run = useGRun();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const cs = ctx.customer.contentSuitability;
  const upd = (p: Partial<typeof cs>) => run("google.customer.update", { customerId: ctx.accountId, contentSuitability: { ...cs, ...p } }, { success: "Content suitability updated", surface: "save" });
  return (
    <GPage title="Content suitability" subtitle="Account-level settings for where your Video, Demand Gen, Display and Performance Max ads can appear" width="narrow">
      <div className="space-y-5">
        <GCard title="Inventory type" description="Applies to YouTube and Google video partners">
          {CONTENT_SUITABILITY.inventoryTypes.map((i) => (
            <GRadio key={i.id} name="inv" value={i.id} checked={cs.inventoryType === i.id} onChange={() => void upd({ inventoryType: i.id as typeof cs.inventoryType })} label={i.label} description={i.description} />
          ))}
        </GCard>
        <GCard title="Excluded content types and labels">
          {CONTENT_LABELS.map((l) => (
            <GCheckbox key={l.id} checked={cs.excludedContentLabels.includes(l.id)} onChange={(v) => void upd({ excludedContentLabels: v ? [...cs.excludedContentLabels, l.id] : cs.excludedContentLabels.filter((x) => x !== l.id) })} label={l.label} />
          ))}
          {(["GAMES", "PARKED_DOMAINS", "LIVE_STREAMING"] as const).map((t) => (
            <GCheckbox key={t} checked={cs.excludedContentTypes.includes(t)} onChange={(v) => void upd({ excludedContentTypes: v ? [...cs.excludedContentTypes, t] : cs.excludedContentTypes.filter((x) => x !== t) })} label={t === "GAMES" ? "Games" : t === "PARKED_DOMAINS" ? "Parked domains" : "Live streaming"} />
          ))}
        </GCard>
      </div>
    </GPage>
  );
}

// ---------------------------------------------------------------------------------------------
// Data manager
// ---------------------------------------------------------------------------------------------

export function DataManagerPage() {
  const ctx = useGoogle();
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const c = ctx.customer;
  const sources = [
    { name: "Google tag", status: c.googleTag.installed ? "Connected" : "Not set up", ok: c.googleTag.installed, detail: c.googleTag.tagId, href: "/google/aw/googletag" },
    { name: "Merchant Center", status: c.links.merchantCenterIds.length ? "Connected" : "Not connected", ok: c.links.merchantCenterIds.length > 0, detail: c.links.merchantCenterIds.join(", ") || "Product data for Shopping and Performance Max", href: "/google/aw/linkedaccounts" },
    { name: "Customer data (Customer Match)", status: c.settings.customerDataTermsAccepted ? "Terms accepted" : "Terms not accepted", ok: c.settings.customerDataTermsAccepted, detail: "Upload customer lists in Audience manager", href: "/google/aw/audiencemanager" },
    { name: "Google Analytics (GA4)", status: c.links.ga4PropertyIds.length ? "Connected" : "Not connected", ok: c.links.ga4PropertyIds.length > 0, detail: c.links.ga4PropertyIds.join(", ") || "Link a GA4 property in Linked accounts", href: "/google/aw/linkedaccounts" },
    { name: "Offline conversion import", status: "Available", ok: true, detail: "Create an Import conversion action, then upload with google.conversions.upload", href: "/google/aw/conversions/new" },
  ];
  return (
    <GPage title="Data manager" subtitle="Connect and manage your first-party data sources">
      <div className="grid gap-4 md:grid-cols-2">
        {sources.map((s) => (
          <GCard key={s.name} title={s.name}>
            <StatusDot tone={s.ok ? "green" : "grey"} label={s.status} />
            <p className="mt-1 text-sm text-(--g-text-2)">{s.detail}</p>
            <a className="mt-2 inline-block text-sm font-medium text-(--g-primary)" href={`${s.href}?ocid=${ctx.accountId!.replace(/-/g, "")}`}>
              Manage
            </a>
          </GCard>
        ))}
      </div>
      <GCard title="Measurement" className="mt-4">
        <KeyValue items={[["Enhanced conversions (web)", c.settings.enhancedConversions.web ? "On" : "Off"], ["Enhanced conversions (leads)", c.settings.enhancedConversions.leads ? "On" : "Off"], ["Consent mode", c.settings.consentMode.status === "NOT_SET_UP" ? "Not set up" : c.settings.consentMode.status.toLowerCase()], ["Auto-tagging", c.autoTaggingEnabled ? "On" : "Off"]]} />
      </GCard>
    </GPage>
  );
}
