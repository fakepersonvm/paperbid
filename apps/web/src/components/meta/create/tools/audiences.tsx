"use client";
// OWNER: meta ui-create. Audiences (Ads Manager > Audiences): custom audiences from your sources
// (website, customer list, app activity, offline activity, catalog) and Meta sources (video, lead
// form, Instant Experience, shopping, Instagram account, Facebook Page, events, Facebook listings,
// messaging), lookalike audiences (1-10% of the people in the ad set's locations, no country picked,
// up to 6 per create, up to 3 days to populate; older lookalikes keep the country they were made with) and
// saved audiences (original audience options).
// Sources: spec/audiences.ts (verified 2026-11), https://www.facebook.com/business/help/744354708981227

import { useMemo, useRef, useState } from "react";
import { ChevronDown, Plus, Search, Users } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData, useMetaRun } from "@/lib/meta/create/hooks";
import { fmtDate } from "@/lib/meta/create/format";
import {
  AUDIENCE_LIMITS,
  CUSTOMER_LIST_IDENTIFIERS,
  CUSTOM_AUDIENCE_SOURCES,
  CUSTOM_AUDIENCE_SOURCE_INFO,
  META_STANDARD_EVENTS,
  defaultAudience,
  formatAudienceRange,
  type MetaAudienceTargeting,
  type MetaCustomAudience,
  type MetaCustomAudienceSource,
} from "@/lib/meta/create/engine";
import { AudienceEditor } from "../edit/audience-editor";
import { AccountGate, Card, MetaToolPage } from "../ui/page-shell";
import { MBadge, MBanner, MButton, MCheckbox, MDialog, MField, MInput, MMenu, MNumberInput, MRadio, MSelect, MTabs, MTextInput, TABLE } from "../ui/primitives";

const OPTION_LABELS: Record<string, string> = {
  all_website_visitors: "All website visitors",
  people_who_visited_specific_pages: "People who visited specific web pages",
  visitors_by_time_spent: "Visitors by time spent",
  from_your_events: "From your events",
  upload_file: "Upload a customer list",
  include_customer_value: "Customer list with customer value",
  all_app_users: "All app users",
  most_active_users: "Most active users",
  by_purchase_amount: "Purchasers by amount spent",
  all_offline_events: "People who interacted offline",
  viewed_or_added_to_cart_but_not_purchased: "Viewed or added to cart but not purchased",
  added_to_cart_but_not_purchased: "Added to cart but not purchased",
  purchased: "Purchased",
  watched_3s: "People who viewed at least 3 seconds of your video",
  watched_thruplay: "People who viewed your video for 15 seconds or completed it (ThruPlay)",
  watched_25pct: "People who viewed at least 25% of your video",
  watched_50pct: "People who viewed at least 50% of your video",
  watched_75pct: "People who viewed at least 75% of your video",
  watched_95pct: "People who viewed at least 95% of your video",
  opened: "People who opened this form",
  opened_not_submitted: "People who opened but didn't submit the form",
  submitted: "People who opened and submitted the form",
  clicked_link: "People who clicked any links in this Instant Experience",
  viewed_product: "People who viewed products",
  saved_product: "People who saved products",
  added_to_cart: "People who added products to cart",
  everyone_who_engaged: "Everyone who engaged with this professional account",
  visited_profile: "Anyone who visited this professional account's profile",
  visited_page: "Anyone who visited your Page",
  engaged_with_post_or_ad: "People who engaged with any post or ad",
  clicked_cta: "People who clicked any call-to-action button",
  sent_message: "People who sent a message",
  saved_page_or_post: "People who saved your Page or any post",
  saved_post_or_ad: "People who saved any post or ad",
  liked_or_followed: "People who currently like or follow your Page",
  followed: "People who followed this account",
  responded_going: "People who responded Going",
  responded_interested: "People who responded Interested",
  visited_event: "People who visited the event page",
  viewed_listing: "People who viewed your listings",
  saved_listing: "People who saved your listings",
  messaged: "People who messaged your business",
  replied: "People who replied to your messages",
};

const STATUS: Record<MetaCustomAudience["status"], { label: string; tone: "green" | "blue" | "yellow" | "red" | "gray" }> = {
  populating: { label: "Populating", tone: "blue" },
  ready: { label: "Ready", tone: "green" },
  too_small: { label: "Audience too small", tone: "yellow" },
  expiring: { label: "Expiring soon", tone: "yellow" },
  error: { label: "Error", tone: "red" },
  deleted: { label: "Deleted", tone: "gray" },
};

export function AudiencesPage() {
  return (
    <MetaToolPage tool="Audiences" title="Audiences" subtitle="Create audiences of people who already know your business, find new people like them, or save targeting you use often.">
      <AccountGate>{(accountId) => <Body accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

type Row = { id: string; name: string; kind: "custom" | "lookalike" | "saved"; type: string; size: { lower: number; upper: number } | null; status: { label: string; tone: "green" | "blue" | "yellow" | "red" | "gray" }; created: string; detail: string; raw: MetaCustomAudience | null };

function Body({ accountId }: { accountId: string }) {
  const state = useSimState();
  const run = useMetaRun();
  const [tab, setTab] = useState<"all" | "custom" | "lookalike" | "saved">("all");
  const [q, setQ] = useState("");
  const [dialog, setDialog] = useState<null | "custom" | "lookalike" | "saved">(null);
  const [lalSource, setLalSource] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ id: string; name: string; description: string; saved: boolean } | null>(null);
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    for (const a of Object.values(state?.meta.customAudiences ?? {})) {
      if (a.accountId !== accountId || a.status === "deleted") continue;
      const src = a.source === "LOOKALIKE" ? null : CUSTOM_AUDIENCE_SOURCE_INFO[a.source];
      out.push({
        id: a.id,
        name: a.name,
        kind: a.type,
        type: a.type === "lookalike" ? "Lookalike audience" : `Custom audience`,
        size: a.size,
        status: STATUS[a.status],
        created: a.createdAt,
        detail: a.type === "lookalike" && a.lookalike ? `${a.lookalike.countries.length ? a.lookalike.countries.join(", ") : "Ad set locations"}, ${a.lookalike.startPercent}% to ${a.lookalike.endPercent}%` : src ? `${src.label}${a.rule?.retentionDays ? ` · ${a.rule.retentionDays} days` : ""}${a.matchRate !== null && a.source === "CUSTOMER_LIST" ? ` · ${Math.round(a.matchRate * 100)}% match rate` : ""}` : "",
        raw: a,
      });
    }
    for (const s of Object.values(state?.meta.savedAudiences ?? {})) {
      if (s.accountId !== accountId) continue;
      out.push({ id: s.id, name: s.name, kind: "saved", type: "Saved audience", size: s.size, status: { label: "Ready", tone: "green" }, created: s.createdAt, detail: `${s.targeting.locations.include.map((l) => l.name).join(", ") || "No location"} · ${s.targeting.ageMin}-${s.targeting.ageMax >= 65 ? "65+" : s.targeting.ageMax}`, raw: null });
    }
    return out.sort((a, b) => b.created.localeCompare(a.created));
  }, [state, accountId]);
  const visible = rows.filter((r) => (tab === "all" || r.kind === tab) && r.name.toLowerCase().includes(q.toLowerCase()));
  const customCount = rows.filter((r) => r.kind !== "saved").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MMenu
          trigger={({ toggle }) => (
            <MButton variant="success" icon={<Plus className="size-4" />} onClick={toggle}>
              Create audience <ChevronDown className="size-4" />
            </MButton>
          )}
          items={[
            { label: "Custom audience", description: "Connect with people who have already shown interest in your business or product.", onClick: () => setDialog("custom") },
            { label: "Lookalike audience", description: "Reach new people who are similar to your most valuable audiences.", onClick: () => setDialog("lookalike") },
            { label: "Saved audience", description: "Save your commonly used targeting options for easy reuse.", onClick: () => setDialog("saved") },
          ]}
        />
        <div className="flex items-center gap-2">
          <MInput className="w-64" prefix={<Search className="size-4" />} placeholder="Search by name or audience ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search audiences" />
        </div>
      </div>
      <MTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "all", label: "All audiences", count: rows.length },
          { id: "custom", label: "Custom", count: rows.filter((r) => r.kind === "custom").length },
          { id: "lookalike", label: "Lookalike", count: rows.filter((r) => r.kind === "lookalike").length },
          { id: "saved", label: "Saved", count: rows.filter((r) => r.kind === "saved").length },
        ]}
      />
      {customCount >= AUDIENCE_LIMITS.customAudiencesPerAccount - 20 && <MBanner tone="warning">You&apos;re close to the limit of {AUDIENCE_LIMITS.customAudiencesPerAccount} custom audiences for this ad account.</MBanner>}
      <Card>
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-(--m-blue-soft) text-(--m-blue)">
              <Users className="size-6" />
            </span>
            <p className="text-[15px] font-bold">{rows.length ? "No audiences match your search" : "Create your first audience"}</p>
            <p className="max-w-md text-[13px] text-(--m-ink-3)">Custom audiences let you reach people who visited your website, engaged with your Page or Instagram account, or are on your customer list. They need at least {AUDIENCE_LIMITS.minDeliverableSize} people to deliver.</p>
          </div>
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  {["Name", "Type", "Estimated audience size", "Availability", "Date created", ""].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <p className="font-semibold">{r.name}</p>
                      <p className="text-[11px] text-(--m-ink-3)">
                        {r.detail} · ID {r.id}
                      </p>
                    </td>
                    <td className={TABLE.td}>{r.type}</td>
                    <td className={TABLE.td}>
                      {r.size ? (r.size.upper < 1000 ? "Below 1,000" : formatAudienceRange(r.size.lower, r.size.upper)) : r.raw?.status === "populating" ? "Populating" : "Not available"}
                      {r.size && r.raw?.type === "lookalike" && r.raw.lookalike && r.raw.lookalike.countries.length === 0 && <p className="mt-0.5 text-[11px] text-(--m-ink-3)">Estimate. Size in an ad set depends on its locations.</p>}
                    </td>
                    <td className={TABLE.td}>
                      <MBadge tone={r.status.tone}>{r.status.label}</MBadge>
                      {r.raw?.status === "populating" && r.raw.populateCompletesAt && <p className="mt-0.5 text-[11px] text-(--m-ink-3)">Ready around {fmtDate(r.raw.populateCompletesAt)}</p>}
                    </td>
                    <td className={TABLE.td}>{fmtDate(r.created)}</td>
                    <td className={TABLE.td + " text-right"}>
                      <MMenu
                        align="right"
                        trigger={({ toggle }) => (
                          <MButton size="xs" variant="outline" onClick={toggle}>
                            Actions <ChevronDown className="size-3.5" />
                          </MButton>
                        )}
                        items={[
                          ...(r.kind !== "saved"
                            ? [
                                { label: "Create lookalike", onClick: () => { setLalSource(r.id); setDialog("lookalike"); }, disabled: r.kind === "lookalike" || r.raw?.status !== "ready" },
                                { label: "Edit name and description", onClick: () => setEdit({ id: r.id, name: r.name, description: r.raw?.description ?? "", saved: false }) },
                              ]
                            : [{ label: "Rename", onClick: () => setEdit({ id: r.id, name: r.name, description: "", saved: true }) }]),
                          "divider" as const,
                          { label: "Delete", danger: true, onClick: () => void run(r.kind === "saved" ? { type: "meta.savedAudience.delete", payload: { savedAudienceId: r.id, id: r.id } } : { type: "meta.audience.delete", payload: { audienceIds: [r.id] } }, { success: "Audience deleted" }) },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <CustomAudienceDialog accountId={accountId} open={dialog === "custom"} onClose={() => setDialog(null)} />
      <LookalikeDialog accountId={accountId} open={dialog === "lookalike"} initialSource={lalSource} onClose={() => { setDialog(null); setLalSource(null); }} />
      <SavedAudienceDialog accountId={accountId} open={dialog === "saved"} onClose={() => setDialog(null)} />
      <MDialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title="Edit audience"
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setEdit(null)}>Cancel</MButton>
            <MButton
              variant="primary"
              onClick={async () => {
                if (!edit) return;
                const r = await run(edit.saved ? { type: "meta.savedAudience.update", payload: { savedAudienceId: edit.id, id: edit.id, name: edit.name } } : { type: "meta.audience.update", payload: { audienceId: edit.id, name: edit.name, description: edit.description } }, { success: "Audience updated" });
                if (r.ok) setEdit(null);
              }}
            >
              Save
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          <MField label="Audience name">
            <MTextInput value={edit?.name ?? ""} debounceMs={0} onCommit={(name) => edit && setEdit({ ...edit, name })} />
          </MField>
          {!edit?.saved && (
            <MField label="Description" optional>
              <MTextInput multiline value={edit?.description ?? ""} debounceMs={0} onCommit={(description) => edit && setEdit({ ...edit, description })} />
            </MField>
          )}
        </div>
      </MDialog>
    </div>
  );
}

function CustomAudienceDialog({ accountId, open, onClose }: { accountId: string; open: boolean; onClose: () => void }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const [source, setSource] = useState<MetaCustomAudienceSource | null>(null);
  const [option, setOption] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [retention, setRetention] = useState<number | null>(30);
  const [urlRule, setUrlRule] = useState("");
  const [events, setEvents] = useState<string[]>(["Purchase"]);
  const [exclude, setExclude] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [terms, setTerms] = useState(false);
  const [list, setList] = useState<{ rows: number; identifiers: string[]; includesValue: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const info = source ? CUSTOM_AUDIENCE_SOURCE_INFO[source] : null;
  const reset = () => {
    setSource(null);
    setOption("");
    setSourceId("");
    setName("");
    setDescription("");
    setList(null);
    setTerms(false);
    setError(null);
    setExclude(false);
    setUrlRule("");
  };
  const pick = (s: MetaCustomAudienceSource) => {
    const i = CUSTOM_AUDIENCE_SOURCE_INFO[s];
    setSource(s);
    setOption(i.ruleOptions[0] ?? "");
    setRetention(i.defaultRetentionDays);
    setName("");
    const firstSource =
      s === "WEBSITE" || s === "OFFLINE_ACTIVITY" ? data?.datasets[0]?.id : s === "APP_ACTIVITY" ? data?.apps[0]?.id : s === "INSTAGRAM_ACCOUNT" ? data?.instagramAccounts[0]?.id : s === "CATALOG" || s === "SHOPPING" ? Object.values(state?.meta.catalogs ?? {}).find((k) => k.businessId === data?.business?.id)?.id : s === "LEAD_FORM" ? Object.values(state?.meta.leadForms ?? {}).find((f) => data?.pages.some((p) => p.id === f.pageId))?.id : s === "VIDEO" ? Object.values(state?.meta.videos ?? {}).find((v) => v.accountId === accountId)?.id : data?.pages[0]?.id;
    setSourceId(firstSource ?? "");
  };
  const sourceOptions = (): { value: string; label: string }[] => {
    if (!source) return [];
    if (source === "WEBSITE" || source === "OFFLINE_ACTIVITY") return (data?.datasets ?? []).map((d) => ({ value: d.id, label: `${d.name} (${d.id})` }));
    if (source === "APP_ACTIVITY") return (data?.apps ?? []).map((a) => ({ value: a.id, label: a.name }));
    if (source === "INSTAGRAM_ACCOUNT") return (data?.instagramAccounts ?? []).map((i) => ({ value: i.id, label: `@${i.username}` }));
    if (source === "CATALOG" || source === "SHOPPING") return Object.values(state?.meta.catalogs ?? {}).filter((k) => k.businessId === data?.business?.id).map((k) => ({ value: k.id, label: k.name }));
    if (source === "LEAD_FORM") return Object.values(state?.meta.leadForms ?? {}).filter((f) => data?.pages.some((p) => p.id === f.pageId)).map((f) => ({ value: f.id, label: f.name }));
    if (source === "VIDEO") return Object.values(state?.meta.videos ?? {}).filter((v) => v.accountId === accountId).map((v) => ({ value: v.id, label: v.title }));
    if (source === "CUSTOMER_LIST") return [];
    return (data?.pages ?? []).map((p) => ({ value: p.id, label: p.name }));
  };
  const readList = async (file: File) => {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const header = (lines[0] ?? "").toLowerCase().split(",").map((h) => h.trim().replace(/"/g, ""));
    const map: Record<string, string> = { email: "email", phone: "phone", fn: "first_name", first_name: "first_name", ln: "last_name", last_name: "last_name", country: "country", ct: "city", city: "city", st: "state", state: "state", zip: "zip", dob: "date_of_birth", gen: "gender", madid: "mobile_advertiser_id", extern_id: "external_id", external_id: "external_id", value: "value" };
    const identifiers = Array.from(new Set(header.map((h) => map[h]).filter((h): h is string => !!h && (CUSTOMER_LIST_IDENTIFIERS as readonly string[]).includes(h))));
    // Only counts and column names are kept; Paperbid never stores the rows themselves.
    setList({ rows: Math.max(0, lines.length - 1), identifiers: identifiers.length ? identifiers : ["email"], includesValue: header.includes("value") });
  };
  const create = async () => {
    if (!source || !info) return;
    setError(null);
    const r = await run(
      {
        type: "meta.audience.createCustom",
        payload: {
          accountId,
          name: name.trim() || `${info.label} audience`,
          description,
          source,
          acceptTerms: source === "CUSTOMER_LIST" ? terms : true,
          rule: {
            option,
            sourceIds: sourceId ? [sourceId] : [],
            retentionDays: info.maxRetentionDays ? retention : null,
            urlRules: option === "people_who_visited_specific_pages" && urlRule ? [{ operator: "contains", value: urlRule }] : [],
            events: option === "from_your_events" ? events : [],
            customerList: source === "CUSTOMER_LIST" ? list : null,
            exclude: exclude ? { option: source === "WEBSITE" ? "from_your_events" : option, retentionDays: retention } : null,
          },
        },
      },
      { quiet: true, success: "Audience created", successDescription: "Your audience is being populated. This can take a few hours." },
    );
    if (r.ok) {
      reset();
      onClose();
    } else setError(r.error?.message ?? "Couldn't create audience.");
  };
  return (
    <MDialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={info ? `${info.label} source` : "Create a custom audience"}
      subtitle={info ? info.description : "Choose a source"}
      width="max-w-2xl"
      footer={
        info ? (
          <>
            <MButton onClick={() => setSource(null)} className="mr-auto" variant="ghost">
              Back
            </MButton>
            <MButton onClick={() => { reset(); onClose(); }}>Cancel</MButton>
            <MButton variant="primary" onClick={() => void create()} disabled={source === "CUSTOMER_LIST" && (!list || !terms)}>
              Create audience
            </MButton>
          </>
        ) : undefined
      }
    >
      {!info ? (
        <div className="space-y-4">
          {(["your_sources", "meta_sources"] as const).map((g) => (
            <div key={g}>
              <p className="mb-2 text-[13px] font-bold">{g === "your_sources" ? "Your sources" : "Meta sources"}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {CUSTOM_AUDIENCE_SOURCES.filter((s) => CUSTOM_AUDIENCE_SOURCE_INFO[s].group === g).map((s) => (
                  <button key={s} type="button" onClick={() => pick(s)} className="rounded-lg border border-(--m-rule) p-3 text-left hover:border-(--m-blue) hover:bg-(--m-sel)">
                    <p className="text-[13px] font-semibold">{CUSTOM_AUDIENCE_SOURCE_INFO[s].label}</p>
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-(--m-ink-3)">{CUSTOM_AUDIENCE_SOURCE_INFO[s].description}</p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {error && <MBanner tone="error">{error}</MBanner>}
          {source === "CUSTOMER_LIST" ? (
            <>
              <MBanner tone="info" title="Prepare your customer list">
                Use a CSV with a header row: email, phone, fn, ln, country, ct, st, zip, dob, gen, madid, extern_id and value (optional). Meta hashes your list before matching. Paperbid only reads the row count and column names; the data never leaves your browser.
              </MBanner>
              <input ref={fileRef} type="file" accept=".csv,.txt" className="hidden" onChange={(e) => e.target.files?.[0] && void readList(e.target.files[0])} />
              <MButton variant="outline" onClick={() => fileRef.current?.click()}>
                {list ? "Replace file" : "Upload file"}
              </MButton>
              {list && (
                <p className="text-[13px]">
                  {list.rows.toLocaleString("en-US")} rows · identifiers: {list.identifiers.join(", ")}
                  {list.includesValue ? " · includes customer value" : ""}
                </p>
              )}
              <MButton size="sm" variant="link" onClick={() => setList({ rows: 2500, identifiers: ["email", "phone", "first_name", "last_name", "country"], includesValue: false })}>
                Use a sample list (2,500 customers)
              </MButton>
              <MCheckbox checked={terms} onChange={setTerms} label="I accept the Custom Audience terms" description="You confirm you have permission to use this data and follow the Custom Audience Terms." />
            </>
          ) : (
            <>
              {sourceOptions().length > 0 ? (
                <MField label="Source">
                  <MSelect value={sourceId} onChange={(e) => setSourceId(e.target.value)} options={sourceOptions()} />
                </MField>
              ) : (
                <MBanner tone="warning">You don&apos;t have a {info.label.toLowerCase()} source yet{source === "WEBSITE" ? ". Set up a dataset in Events Manager first." : "."}</MBanner>
              )}
              <MField label="Events">
                <div className="space-y-2">
                  {info.ruleOptions.map((o) => (
                    <MRadio key={o} name="ca-opt" checked={option === o} onChange={() => setOption(o)} label={OPTION_LABELS[o] ?? o} />
                  ))}
                </div>
              </MField>
              {option === "people_who_visited_specific_pages" && (
                <MField label="URL contains">
                  <MTextInput value={urlRule} debounceMs={0} placeholder="/checkout" onCommit={setUrlRule} />
                </MField>
              )}
              {option === "from_your_events" && (
                <MField label="Event">
                  <MSelect value={events[0] ?? ""} onChange={(e) => setEvents([e.target.value])} options={META_STANDARD_EVENTS.map((e) => ({ value: e, label: e }))} />
                </MField>
              )}
              {info.maxRetentionDays && (
                <MField label="Retention" hint={`Up to ${info.maxRetentionDays} days for this source.`}>
                  <MNumberInput className="w-32" value={retention} suffix="days" min={1} max={info.maxRetentionDays} onCommit={setRetention} />
                </MField>
              )}
              <MCheckbox checked={exclude} onChange={setExclude} label="Exclude people" description={source === "WEBSITE" ? "For example, exclude people who purchased in the same time window." : "Exclude people who match a second rule."} />
            </>
          )}
          <MField label="Audience name">
            <MTextInput value={name} debounceMs={0} maxLength={50} placeholder="Name your audience" onCommit={setName} />
          </MField>
          <MField label="Description" optional>
            <MTextInput value={description} debounceMs={0} maxLength={100} onCommit={setDescription} />
          </MField>
        </div>
      )}
    </MDialog>
  );
}

function LookalikeDialog({ accountId, open, onClose, initialSource }: { accountId: string; open: boolean; onClose: () => void; initialSource: string | null }) {
  const state = useSimState();
  const run = useMetaRun();
  const sources = Object.values(state?.meta.customAudiences ?? {}).filter((a) => a.accountId === accountId && a.type === "custom" && a.status !== "deleted");
  const [source, setSource] = useState<string>("");
  const [count, setCount] = useState(1);
  const [upTo, setUpTo] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const src = source || initialSource || sources.find((s) => s.status === "ready")?.id || "";
  const ranges: [number, number][] = Array.from({ length: count }, (_, i) => {
    const step = upTo / count;
    return [Math.round(i * step * 10) / 10, Math.round((i + 1) * step * 10) / 10];
  });
  return (
    <MDialog
      open={open}
      onClose={onClose}
      title="Create a lookalike audience"
      subtitle="Reach new people who are similar to your existing customers."
      width="max-w-xl"
      footer={
        <>
          <MButton onClick={onClose}>Cancel</MButton>
          <MButton
            variant="primary"
            disabled={!src}
            onClick={async () => {
              setError(null);
              const r = await run({ type: "meta.audience.createLookalike", payload: { accountId, sourceAudienceId: src, percentRanges: ranges } }, { quiet: true, success: count > 1 ? `${count} lookalike audiences created` : "Lookalike audience created", successDescription: "Lookalike audiences can take up to 3 days to populate." });
              if (r.ok) onClose();
              else setError(r.error?.message ?? "Couldn't create lookalike audience.");
            }}
          >
            Create audience
          </MButton>
        </>
      }
    >
      <div className="space-y-4">
        {error && <MBanner tone="error">{error}</MBanner>}
        <MField label="Select your lookalike source" hint={`Your source must contain at least ${AUDIENCE_LIMITS.lookalike.sourceMinPeopleInOneCountry} people from a single country.`}>
          <MSelect value={src} placeholder="Select an existing audience" onChange={(e) => setSource(e.target.value)} options={sources.map((s) => ({ value: s.id, label: `${s.name}${s.status !== "ready" ? ` (${STATUS[s.status].label})` : ""}` }))} />
        </MField>
        <MBanner tone="info">Lookalike audiences use the locations of the ad set you add them to, so you don&apos;t choose a country here. New lookalikes can take up to 3 days to populate. You can add one to a draft ad set while it&apos;s populating and publish once it&apos;s ready.</MBanner>
        <MField label="Select audience size" hint="Audience size ranges from 1% to 10% of the people in your ad set's locations, with 1% being those who most closely match your source.">
          <div className="space-y-3">
            <div className="flex items-center gap-3 text-[13px]">
              <span>Number of lookalike audiences</span>
              <MSelect className="w-20" value={String(count)} onChange={(e) => setCount(Number(e.target.value))} options={Array.from({ length: AUDIENCE_LIMITS.lookalike.maxAudiencesPerCreate }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
            </div>
            <div>
              <input type="range" min={AUDIENCE_LIMITS.lookalike.minPercent} max={AUDIENCE_LIMITS.lookalike.maxPercent} step={1} value={upTo} onChange={(e) => setUpTo(Math.max(count, Number(e.target.value)))} className="w-full accent-(--m-blue)" aria-label="Audience size percent" />
              <div className="flex justify-between text-[11px] text-(--m-ink-3)">
                {Array.from({ length: 11 }, (_, i) => (
                  <span key={i}>{i}%</span>
                ))}
              </div>
            </div>
            <p className="text-[12px] text-(--m-ink-2)">{ranges.map(([a, b]) => `${a}%-${b}%`).join(", ")}</p>
          </div>
        </MField>
      </div>
    </MDialog>
  );
}

function SavedAudienceDialog({ accountId, open, onClose }: { accountId: string; open: boolean; onClose: () => void }) {
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const country = data?.brand?.identity?.address?.country ?? "US";
  const [name, setName] = useState("");
  const [targeting, setTargeting] = useState<MetaAudienceTargeting>(() => ({ ...defaultAudience(country), advantageAudience: false }));
  const [error, setError] = useState<string | null>(null);
  return (
    <MDialog
      open={open}
      onClose={onClose}
      title="Create a saved audience"
      subtitle="Save targeting you use often. Saved audiences use original audience options."
      width="max-w-2xl"
      footer={
        <>
          <MButton onClick={onClose}>Cancel</MButton>
          <MButton
            variant="primary"
            disabled={!name.trim()}
            onClick={async () => {
              setError(null);
              const r = await run({ type: "meta.savedAudience.create", payload: { accountId, name: name.trim(), targeting: { ...targeting, advantageAudience: false } } }, { quiet: true, success: "Saved audience created" });
              if (r.ok) {
                setName("");
                onClose();
              } else setError(r.error?.message ?? "Couldn't save audience.");
            }}
          >
            Create
          </MButton>
        </>
      }
    >
      <div className="space-y-4">
        {error && <MBanner tone="error">{error}</MBanner>}
        <MField label="Name">
          <MTextInput value={name} debounceMs={0} placeholder="Name your audience" onCommit={setName} />
        </MField>
        <AudienceEditor accountId={accountId} audience={{ ...targeting, advantageAudience: false }} onChange={(a) => setTargeting({ ...a, advantageAudience: false })} errors={{}} specialAdCategories={[]} conversionGoal={false} advantagePlusSetup={false} embedded />
      </div>
    </MDialog>
  );
}
