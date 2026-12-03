"use client";
// Tools > Shared library > Audience manager: Your data segments (website visitors, customer lists with a
// simulated Customer Match upload, YouTube/app users, lookalikes), Custom segments, Audiences (combined, used by
// Performance Max signals and Demand Gen) and Your data sources. Sizes show "<1K", "4.2K" like Google; lists need
// 1,000 active users for Search/YouTube and 100 for Display. Sources: https://support.google.com/google-ads/answer/7558048
// (audience manager), /6379332 (Customer Match), /2453998 (website visitors), /13541369 (lookalikes). Verified 2026-11.
// OWNER: google ui-create.

import { useState } from "react";
import { Plus, Upload } from "lucide-react";
import { GBanner, GButton, GCard, GChoiceCard, GDialog, GEmpty, GField, GInput, GPage, GRadio, GSelect, GSpinner, GTable, GTabs, GTextField, GTextarea, StatusDot } from "../ui";
import { useGRun, useGoogle, type GoogleContext } from "../hooks";
import { AUDIENCE_SEGMENTS, USER_LIST_RULES, type GoogleUserList } from "../lib/engine";
import { gDate, sizeLabel } from "../lib/format";
import { NoAccount } from "../wizard/campaign-wizard";
import { AudiencePicker, DemographicsEditor } from "@/components/google/editors/targeting";
import type { AudienceSelection } from "../lib/wizard";

const LIST_TYPE: Record<GoogleUserList["type"], string> = {
  CRM_BASED: "Customer list",
  RULE_BASED: "Website visitors",
  YOUTUBE: "YouTube users",
  APP: "App users",
  LOOKALIKE: "Lookalike segment",
  COMBINED: "Combined segment",
  ALL_VISITORS: "Website visitors",
  ALL_CONVERTERS: "Converters",
};

type Tab = "segments" | "custom" | "audiences" | "sources";

export function AudienceManagerPage({ initialTab = "segments" }: { initialTab?: Tab }) {
  const ctx = useGoogle();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [create, setCreate] = useState<null | "RULE_BASED" | "CRM_BASED" | "LOOKALIKE" | "CUSTOM" | "AUDIENCE">(initialTab === "audiences" ? "AUDIENCE" : null);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const lists = Object.values(ctx.g.userLists).filter((u) => u.customerId === ctx.accountId);
  const custom = Object.values(ctx.g.customSegments).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED");
  const audiences = Object.values(ctx.g.audiences).filter((a) => a.customerId === ctx.accountId && a.status !== "REMOVED");
  return (
    <GPage title="Audience manager" subtitle="Create and manage audience segments and audiences for your campaigns">
      <GTabs<Tab>
        tabs={[
          { id: "segments", label: "Your data segments", count: lists.length },
          { id: "custom", label: "Custom segments", count: custom.length },
          { id: "audiences", label: "Audiences", count: audiences.length },
          { id: "sources", label: "Your data sources" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "segments" && (
        <GCard
          padded={false}
          actions={
            <div className="flex gap-2">
              <GButton size="sm" variant="primary" onClick={() => setCreate("RULE_BASED")}>
                <Plus className="size-4" /> Website visitors
              </GButton>
              <GButton size="sm" variant="outline" onClick={() => setCreate("CRM_BASED")}>
                Customer list
              </GButton>
              <GButton size="sm" variant="outline" onClick={() => setCreate("LOOKALIKE")}>
                Lookalike
              </GButton>
            </div>
          }
          title="Your data segments"
        >
          <GTable
            rows={lists}
            rowKey={(u) => u.id}
            empty={<GEmpty title="No segments yet">Install the Google tag to start building website visitor segments.</GEmpty>}
            columns={[
              { id: "n", header: "Segment name", cell: (u) => u.name },
              { id: "t", header: "Type", cell: (u) => LIST_TYPE[u.type] },
              { id: "m", header: "Membership status", cell: (u) => (u.membershipStatus === "OPEN" ? "Open" : "Closed") },
              { id: "s", header: "Size: Search", align: "right", cell: (u) => sizeLabel(u.sizeForSearch) },
              { id: "y", header: "Size: YouTube", align: "right", cell: (u) => sizeLabel(u.sizeForYouTube) },
              { id: "d", header: "Size: Display", align: "right", cell: (u) => sizeLabel(u.sizeForDisplay) },
              { id: "dur", header: "Membership duration", align: "right", cell: (u) => `${u.membershipLifeSpanDays} days` },
              {
                id: "e",
                header: "Eligibility",
                cell: (u) => (
                  <StatusDot
                    tone={u.sizeForSearch >= USER_LIST_RULES.minActiveUsersSearch ? "green" : u.sizeForDisplay >= USER_LIST_RULES.minActiveUsersDisplay ? "yellow" : "grey"}
                    label={u.sizeForSearch >= USER_LIST_RULES.minActiveUsersSearch ? "Eligible" : u.sizeForDisplay >= USER_LIST_RULES.minActiveUsersDisplay ? "Display only" : "Too small to serve"}
                  />
                ),
              },
              { id: "u", header: "Updated", cell: (u) => gDate(u.updatedAt) },
            ]}
          />
        </GCard>
      )}
      {tab === "custom" && (
        <GCard padded={false} title="Custom segments" actions={<GButton size="sm" variant="primary" onClick={() => setCreate("CUSTOM")}><Plus className="size-4" /> Custom segment</GButton>}>
          <GTable
            rows={custom}
            rowKey={(c) => c.id}
            empty={<GEmpty title="No custom segments">Reach people by the words they search, the sites they browse or the apps they use.</GEmpty>}
            columns={[
              { id: "n", header: "Name", cell: (c) => c.name },
              { id: "t", header: "Type", cell: (c) => (c.type === "SEARCH" ? "People who searched for these terms" : c.type === "PURCHASE_INTENT" ? "People with these purchase intentions" : "People with these interests") },
              { id: "m", header: "Members", cell: (c) => c.members.map((m) => m.value).slice(0, 5).join(", ") + (c.members.length > 5 ? "…" : "") },
            ]}
          />
        </GCard>
      )}
      {tab === "audiences" && (
        <GCard padded={false} title="Audiences" description="Reusable audiences for Performance Max audience signals and Demand Gen ad groups" actions={<GButton size="sm" variant="primary" onClick={() => setCreate("AUDIENCE")}><Plus className="size-4" /> Audience</GButton>}>
          <GTable
            rows={audiences}
            rowKey={(a) => a.id}
            empty={<GEmpty title="No audiences" />}
            columns={[
              { id: "n", header: "Audience", cell: (a) => a.name },
              { id: "s", header: "Segments", cell: (a) => [...a.userListIds.map((id) => ctx.g.userLists[id]?.name), ...a.customSegmentIds.map((id) => ctx.g.customSegments[id]?.name), ...a.googleSegmentIds.map((id) => AUDIENCE_SEGMENTS.find((x) => x.id === id)?.path.at(-1))].filter(Boolean).join(", ") || "—" },
              { id: "u", header: "Used in", align: "right", cell: (a) => Object.values(ctx.g.assetGroupSignals).filter((s) => s.signal.kind === "AUDIENCE" && s.signal.audienceId === a.id).length },
              { id: "c", header: "Created", cell: (a) => gDate(a.createdAt) },
            ]}
          />
        </GCard>
      )}
      {tab === "sources" && (
        <div className="grid gap-4 md:grid-cols-2">
          <GCard title="Google tag">
            <StatusDot tone={ctx.customer.googleTag.installed ? "green" : "red"} label={ctx.customer.googleTag.installed ? `Active (${ctx.customer.googleTag.tagId})` : "Not set up"} />
            <p className="mt-2 text-sm text-(--g-text-2)">The Google tag collects website visitors for your data segments.</p>
          </GCard>
          <GCard title="Customer Match">
            <StatusDot tone={ctx.customer.settings.customerDataTermsAccepted ? "green" : "grey"} label={ctx.customer.settings.customerDataTermsAccepted ? "Customer data terms accepted" : "Customer data terms not accepted"} />
            <p className="mt-2 text-sm text-(--g-text-2)">Customer lists need at least 1,000 matched active users to serve on Search and YouTube (100 for Display). Membership can last up to 540 days.</p>
          </GCard>
        </div>
      )}
      {create && <CreateDialog ctx={ctx} kind={create} onClose={() => setCreate(null)} />}
    </GPage>
  );
}

function CreateDialog({ ctx, kind, onClose }: { ctx: GoogleContext; kind: "RULE_BASED" | "CRM_BASED" | "LOOKALIKE" | "CUSTOM" | "AUDIENCE"; onClose(): void }) {
  const run = useGRun();
  const [name, setName] = useState("");
  const [rule, setRule] = useState<"URL_CONTAINS" | "URL_EQUALS" | "EVENT">("URL_CONTAINS");
  const [ruleValue, setRuleValue] = useState("/");
  const [days, setDays] = useState(String(USER_LIST_RULES.defaultMembershipDays));
  const [records, setRecords] = useState("");
  const [keyType, setKeyType] = useState<"CONTACT_INFO" | "CRM_ID" | "MOBILE_ADVERTISING_ID">("CONTACT_INFO");
  const [seed, setSeed] = useState("");
  const [expansion, setExpansion] = useState<"NARROW" | "BALANCED" | "BROAD">("BALANCED");
  const [ctype, setCtype] = useState<"INTEREST" | "SEARCH">("INTEREST");
  const [members, setMembers] = useState("");
  const [segs, setSegs] = useState<AudienceSelection[]>([]);
  const [ages, setAges] = useState<Parameters<typeof DemographicsEditor>[0]["ages"]>([]);
  const [genders, setGenders] = useState<Parameters<typeof DemographicsEditor>[0]["genders"]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const lists = Object.values(ctx.g.userLists).filter((u) => u.customerId === ctx.accountId && u.type !== "LOOKALIKE");
  const title = { RULE_BASED: "Website visitors segment", CRM_BASED: "Customer list", LOOKALIKE: "Lookalike segment", CUSTOM: "Custom segment", AUDIENCE: "New audience" }[kind];
  const save = async () => {
    setErr(null);
    if (!name.trim()) return setErr("Enter a name");
    const d = Number(days);
    if ((kind === "RULE_BASED" || kind === "CRM_BASED") && !(d >= 1 && d <= USER_LIST_RULES.maxMembershipDays)) return setErr("Membership duration must be between 1 and 540 days");
    setBusy(true);
    let r;
    if (kind === "RULE_BASED") r = await run("google.userList.create", { customerId: ctx.accountId, name: name.trim(), type: "RULE_BASED", rule: { kind: rule, value: ruleValue }, membershipLifeSpanDays: d }, { success: "Segment saved", successDescription: "It can take up to 48 hours for the segment to populate.", surface: "save", quietErrors: true });
    else if (kind === "CRM_BASED") {
      if (!ctx.customer?.settings.customerDataTermsAccepted) {
        setBusy(false);
        return setErr("Accept the Customer data terms to upload customer data (Goals > Conversions > Settings)");
      }
      r = await run<{ id: string }>("google.userList.create", { customerId: ctx.accountId, name: name.trim(), type: "CRM_BASED", membershipLifeSpanDays: d }, { quietErrors: true, surface: "save" });
      const rows = records.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      if (r.ok && r.data?.id && rows.length) r = await run("google.userList.upload", { userListId: r.data.id, records: rows.length, keyType }, { success: `${rows.length.toLocaleString()} records uploaded`, successDescription: "Match results take 6–48 hours. Typical match rates are 29–62%.", surface: "save", quietErrors: true });
    } else if (kind === "LOOKALIKE") {
      if (!seed) {
        setBusy(false);
        return setErr("Select a seed list");
      }
      r = await run("google.userList.create", { customerId: ctx.accountId, name: name.trim(), type: "LOOKALIKE", lookalike: { seedUserListIds: [seed], expansion, countryCodes: ["US"] } }, { success: "Lookalike segment saved", successDescription: "Lookalike segments are used in Demand Gen campaigns.", surface: "save", quietErrors: true });
    } else if (kind === "CUSTOM") {
      const m = members.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
      if (!m.length) {
        setBusy(false);
        return setErr("Add at least one keyword, URL or app");
      }
      r = await run("google.customSegment.create", { customerId: ctx.accountId, name: name.trim(), type: ctype, members: m.map((v) => ({ kind: /\./.test(v) ? "URL" : "KEYWORD", value: v })) }, { success: "Custom segment saved", surface: "save", quietErrors: true });
    } else {
      r = await run(
        "google.audience.create",
        {
          customerId: ctx.accountId,
          name: name.trim(),
          description: "",
          userListIds: segs.filter((s) => s.segmentType === "USER_LIST").map((s) => s.segmentId),
          customSegmentIds: segs.filter((s) => s.segmentType === "CUSTOM_SEGMENT").map((s) => s.segmentId),
          googleSegmentIds: segs.filter((s) => s.segmentType !== "USER_LIST" && s.segmentType !== "CUSTOM_SEGMENT").map((s) => s.segmentId),
          demographics: { ageRanges: ages, genders, parentalStatuses: [], incomeRanges: [] },
        },
        { success: "Audience saved", surface: "save", quietErrors: true },
      );
    }
    setBusy(false);
    if (!r.ok) return setErr(`${r.error?.message ?? "Couldn't save"}${r.error?.platformCode ? ` (${r.error.platformCode})` : ""}`);
    onClose();
  };
  return (
    <GDialog
      open
      onClose={onClose}
      size="lg"
      title={title}
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton variant="primary" loading={busy} onClick={() => void save()}>
            {kind === "CRM_BASED" ? "Upload and create list" : "Save"}
          </GButton>
        </>
      }
    >
      <div className="space-y-4">
        <GTextField label={kind === "AUDIENCE" ? "Audience name" : "Segment name"} value={name} onChange={setName} double={false} />
        {kind === "RULE_BASED" && (
          <>
            <GField label="Visitors of a page">
              <div className="flex gap-2">
                <GSelect className="w-44" value={rule} onChange={(e) => setRule(e.target.value as typeof rule)} options={[{ value: "URL_CONTAINS", label: "URL contains" }, { value: "URL_EQUALS", label: "URL equals" }, { value: "EVENT", label: "Event (tag)" }]} />
                <GInput value={ruleValue} onChange={(e) => setRuleValue(e.target.value)} placeholder="/cart" />
              </div>
            </GField>
            <GField label="Membership duration" hint="Up to 540 days">
              <GInput className="w-32" suffix="days" value={days} onChange={(e) => setDays(e.target.value)} />
            </GField>
            {!ctx.customer?.googleTag.installed && <GBanner tone="warning">Your Google tag isn&apos;t installed, so this segment won&apos;t collect visitors yet.</GBanner>}
          </>
        )}
        {kind === "CRM_BASED" && (
          <>
            <GField label="Data to upload">
              <GRadio name="kt" value="CONTACT_INFO" checked={keyType === "CONTACT_INFO"} onChange={() => setKeyType("CONTACT_INFO")} label="Upload emails, phones and/or mailing addresses" />
              <GRadio name="kt" value="CRM_ID" checked={keyType === "CRM_ID"} onChange={() => setKeyType("CRM_ID")} label="Upload user IDs" />
              <GRadio name="kt" value="MOBILE_ADVERTISING_ID" checked={keyType === "MOBILE_ADVERTISING_ID"} onChange={() => setKeyType("MOBILE_ADVERTISING_ID")} label="Upload mobile device IDs" />
            </GField>
            <GField label="Records" hint="Paste one record per line (simulated: only the count is used; data is never stored)">
              <GTextarea rows={5} value={records} onChange={(e) => setRecords(e.target.value)} placeholder={"alex@example.com\njamie@example.com"} />
            </GField>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-(--g-primary)">
              <Upload className="size-4" /> Upload a CSV file
              <input type="file" accept=".csv,.txt" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setRecords((await f.text()).split(/\r?\n/).slice(1).join("\n")); }} />
            </label>
            <GField label="Membership duration">
              <GInput className="w-32" suffix="days" value={days} onChange={(e) => setDays(e.target.value)} />
            </GField>
            {!ctx.customer?.settings.customerDataTermsAccepted && <GBanner tone="warning">You need to accept the Customer data terms before uploading customer data.</GBanner>}
          </>
        )}
        {kind === "LOOKALIKE" && (
          <>
            <GField label="Seed list">
              <GSelect value={seed} onChange={(e) => setSeed(e.target.value)} options={[{ value: "", label: lists.length ? "Select a seed list" : "No seed lists" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
            </GField>
            <div className="grid gap-3 sm:grid-cols-3">
              {(["NARROW", "BALANCED", "BROAD"] as const).map((x) => (
                <GChoiceCard key={x} selected={expansion === x} onSelect={() => setExpansion(x)} title={x === "NARROW" ? "Narrow (2.5%)" : x === "BALANCED" ? "Balanced (5%)" : "Broad (10%)"} description={x === "NARROW" ? "Most similar" : x === "BALANCED" ? "Balance of reach and similarity" : "Largest reach"} />
              ))}
            </div>
          </>
        )}
        {kind === "CUSTOM" && (
          <>
            <GRadio name="ct" value="INTEREST" checked={ctype === "INTEREST"} onChange={() => setCtype("INTEREST")} label="People with any of these interests or purchase intentions" />
            <GRadio name="ct" value="SEARCH" checked={ctype === "SEARCH"} onChange={() => setCtype("SEARCH")} label="People who searched for any of these terms on Google" />
            <GField label="Keywords, URLs or apps" hint="One per line">
              <GTextarea rows={5} value={members} onChange={(e) => setMembers(e.target.value)} placeholder={"house cleaning service\nmaid service near me\ncompetitor.com"} />
            </GField>
          </>
        )}
        {kind === "AUDIENCE" && (
          <>
            <AudiencePicker value={segs} onChange={setSegs} g={ctx.g} customerId={ctx.accountId} showMode={false} />
            <p className="text-sm font-medium">Demographics</p>
            <DemographicsEditor ages={ages} genders={genders} onAges={setAges} onGenders={setGenders} />
          </>
        )}
        {err && <p className="text-sm text-(--g-red)">{err}</p>}
      </div>
    </GDialog>
  );
}
