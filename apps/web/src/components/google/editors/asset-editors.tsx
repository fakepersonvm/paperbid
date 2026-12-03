"use client";
// Asset editors (formerly "extensions"): sitelinks, callouts, structured snippets, call, lead form, price,
// promotion, location, app, image, business name & logo. Limits from spec/assets.ts. Sources:
// https://support.google.com/google-ads/answer/2375416 (sitelinks), /6079510 (callouts), /6280012 (snippets),
// /2453991 (call), /9423234 (lead forms), /7331111 (price), /7367521 (promotion). Verified 2026-11. OWNER: google ui-create.

import { Plus, Trash2 } from "lucide-react";
import { GButton, GCard, GCheckbox, GField, GIconButton, GInput, GSelect, GTextField, GTextarea } from "@/components/google/create/ui";
import {
  CALLOUT_LIMITS,
  LEAD_FORM_LIMITS,
  PRICE_LIMITS,
  PROMOTION_LIMITS,
  SITELINK_LIMITS,
  STRUCTURED_SNIPPET_LIMITS,
  type GoogleAssetData,
  type GoogleAssetType,
} from "@/components/google/create/lib/engine";
import type { SitelinkDraft } from "@/components/google/create/lib/wizard";
import { humanize } from "@/components/google/create/lib/format";
import { editorialIssues } from "@/components/google/create/lib/rsa";

const isUrl = (u: string) => /^https?:\/\/\S+\.\S+/i.test(u.trim());

export function SitelinksEditor({ value, onChange, websiteUrl, suggestions = [], errors = {} }: { value: SitelinkDraft[]; onChange(v: SitelinkDraft[]): void; websiteUrl: string; suggestions?: Array<{ text: string; description1: string; description2: string; path: string }>; errors?: Record<string, string> }) {
  const base = websiteUrl.replace(/\/+$/, "");
  const unused = suggestions.filter((s) => !value.some((v) => v.linkText.toLowerCase() === s.text.toLowerCase()));
  return (
    <div className="space-y-3">
      <p className="text-sm text-(--g-text-2)">Add at least 4 sitelinks (minimum 2 to show). Sitelinks take people to specific pages on your site.</p>
      {value.map((s, i) => {
        const pair = !!s.description1.trim() !== !!s.description2.trim();
        return (
          <div key={i} className="rounded-lg border border-(--g-border) p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium">Sitelink {i + 1}</p>
              <GIconButton label="Remove sitelink" onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <Trash2 className="size-4" />
              </GIconButton>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <GTextField label="Sitelink text" value={s.linkText} onChange={(t) => onChange(value.map((x, j) => (j === i ? { ...x, linkText: t } : x)))} max={SITELINK_LIMITS.linkTextMaxChars} error={errors[`${i}.linkText`] ?? editorialIssues(s.linkText, "headline")[0]?.message} />
              <GTextField label="Final URL" value={s.finalUrl} onChange={(t) => onChange(value.map((x, j) => (j === i ? { ...x, finalUrl: t } : x)))} error={errors[`${i}.finalUrl`] ?? (s.finalUrl && !isUrl(s.finalUrl) ? "Enter a valid URL" : null)} />
              <GTextField label="Description line 1" optional value={s.description1} onChange={(t) => onChange(value.map((x, j) => (j === i ? { ...x, description1: t } : x)))} max={SITELINK_LIMITS.descriptionLineMaxChars} error={pair ? "Enter both description lines or leave both empty" : null} />
              <GTextField label="Description line 2" optional value={s.description2} onChange={(t) => onChange(value.map((x, j) => (j === i ? { ...x, description2: t } : x)))} max={SITELINK_LIMITS.descriptionLineMaxChars} />
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        {value.length < 20 && (
          <GButton size="sm" variant="text" onClick={() => onChange([...value, { linkText: "", description1: "", description2: "", finalUrl: base }])}>
            <Plus className="size-4" /> Sitelink
          </GButton>
        )}
        {unused.length > 0 && (
          <GButton size="sm" variant="tonal" onClick={() => onChange([...value, ...unused.slice(0, Math.max(0, 20 - value.length)).map((s) => ({ linkText: s.text, description1: s.description1, description2: s.description2, finalUrl: base + s.path }))])}>
            Use {unused.length} suggested sitelinks
          </GButton>
        )}
      </div>
    </div>
  );
}

export function StringListEditor({ value, onChange, maxChars, max, label, suggestions = [], placeholder }: { value: string[]; onChange(v: string[]): void; maxChars: number; max: number; label: string; suggestions?: string[]; placeholder?: string }) {
  const unused = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()) && s.length <= maxChars);
  return (
    <div className="space-y-2">
      {value.map((c, i) => (
        <div key={i} className="flex items-start gap-1">
          <GTextField className="flex-1" value={c} onChange={(t) => onChange(value.map((x, j) => (j === i ? t : x)))} max={maxChars} placeholder={placeholder ?? `${label} ${i + 1}`} error={editorialIssues(c, "headline")[0]?.message} />
          <GIconButton label="Remove" className="mt-1" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <Trash2 className="size-4" />
          </GIconButton>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {value.length < max && (
          <GButton size="sm" variant="text" onClick={() => onChange([...value, ""])}>
            <Plus className="size-4" /> {label}
          </GButton>
        )}
        {unused.length > 0 && (
          <GButton size="sm" variant="tonal" onClick={() => onChange([...value.filter((v) => v.trim()), ...unused].slice(0, max))}>
            Use {Math.min(unused.length, max)} suggestions
          </GButton>
        )}
      </div>
    </div>
  );
}

export function SnippetEditor({ header, values, onChange, suggestions = [] }: { header: string; values: string[]; onChange(h: string, v: string[]): void; suggestions?: Array<{ header: string; values: string[] }> }) {
  const sug = suggestions.find((s) => (STRUCTURED_SNIPPET_LIMITS.headers as readonly string[]).includes(s.header)) ?? suggestions[0];
  return (
    <div className="space-y-3">
      <GField label="Header type">
        <GSelect value={header} onChange={(e) => onChange(e.target.value, values.length ? values : ["", "", ""])} options={[{ value: "", label: "Select a header" }, ...STRUCTURED_SNIPPET_LIMITS.headers.map((h) => ({ value: h, label: h }))]} />
      </GField>
      {header && <StringListEditor label="Value" value={values} onChange={(v) => onChange(header, v)} maxChars={STRUCTURED_SNIPPET_LIMITS.valueMaxChars} max={STRUCTURED_SNIPPET_LIMITS.maxValues} />}
      {header && values.filter((v) => v.trim()).length < STRUCTURED_SNIPPET_LIMITS.minValues && <p className="text-xs text-(--g-red)">Add at least 3 values</p>}
      {sug && !header && (
        <GButton size="sm" variant="tonal" onClick={() => onChange((STRUCTURED_SNIPPET_LIMITS.headers as readonly string[]).includes(sug.header) ? sug.header : "Service catalog", sug.values.slice(0, 10))}>
          Use suggestion: {sug.header} ({sug.values.length} values)
        </GButton>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Generic asset data editor (/assets/new and asset library)
// ---------------------------------------------------------------------------------------------

export const CREATABLE_ASSET_TYPES: Array<{ type: GoogleAssetType; label: string; description: string }> = [
  { type: "SITELINK", label: "Sitelink", description: "Links to specific pages of your website" },
  { type: "CALLOUT", label: "Callout", description: "Short text that highlights what makes you unique" },
  { type: "STRUCTURED_SNIPPET", label: "Structured snippet", description: "A list of products or services under a header" },
  { type: "IMAGE", label: "Image", description: "Images shown with your text ads" },
  { type: "CALL", label: "Call", description: "A phone number people can call from your ad" },
  { type: "LEAD_FORM", label: "Lead form", description: "A form people can submit directly from your ad" },
  { type: "PRICE", label: "Price", description: "Prices for your products or services" },
  { type: "PROMOTION", label: "Promotion", description: "Sales and promotions" },
  { type: "LOCATION", label: "Location", description: "Your business address from a linked Business Profile" },
  { type: "MOBILE_APP", label: "App", description: "A link to download your app" },
];

export function emptyAssetData(type: GoogleAssetType, website = ""): GoogleAssetData {
  switch (type) {
    case "SITELINK":
      return { type, linkText: "", description1: null, description2: null, finalUrls: [website], startDate: null, endDate: null };
    case "CALLOUT":
      return { type, calloutText: "", startDate: null, endDate: null };
    case "STRUCTURED_SNIPPET":
      return { type, header: "Services", values: ["", "", ""] };
    case "CALL":
      return { type, countryCode: "US", phoneNumber: "", callConversionReportingState: "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION", callConversionActionId: null, adScheduleTargets: [] };
    case "LEAD_FORM":
      return { type, businessName: "", headline: "", description: "", callToActionType: "GET_QUOTE", callToActionDescription: "", fields: ["FULL_NAME", "EMAIL", "PHONE_NUMBER"], customQuestions: [], privacyPolicyUrl: "", postSubmitHeadline: null, postSubmitDescription: null, desiredIntent: "LOW_INTENT", deliveryMethod: "DOWNLOAD_ONLY" };
    case "PRICE":
      return { type, priceType: "SERVICES", priceQualifier: "FROM", languageCode: "en", offerings: [0, 1, 2].map(() => ({ header: "", description: "", price: 0, unit: null, finalUrl: website })) };
    case "PROMOTION":
      return { type, occasion: null, promotionTarget: "", discountModifier: null, percentOff: 10, moneyAmountOff: null, promotionCode: null, ordersOverAmount: null, startDate: null, endDate: null, finalUrls: [website], languageCode: "en" };
    case "LOCATION":
      return { type, businessProfileLocationId: "", businessName: "", address: "", placeId: "" };
    case "MOBILE_APP":
      return { type, appId: "", appStore: "GOOGLE_PLAY", linkText: "Download now" };
    case "IMAGE":
      return { type, image: { width: 1200, height: 1200, fileSizeBytes: 120_000, mimeType: "image/png", alt: "", placeholder: { background: "#3b49b8", foreground: "#fff", glyph: "?" } } };
    default:
      return { type: "TEXT", text: "" };
  }
}

/** Client-side validation for asset data (mirrors engine errors). */
export function assetDataIssues(d: GoogleAssetData): Record<string, string> {
  const e: Record<string, string> = {};
  switch (d.type) {
    case "SITELINK":
      if (!d.linkText.trim()) e.linkText = "Required field";
      if (d.linkText.length > SITELINK_LIMITS.linkTextMaxChars) e.linkText = `Use ${SITELINK_LIMITS.linkTextMaxChars} characters or fewer`;
      if (!!(d.description1 ?? "").trim() !== !!(d.description2 ?? "").trim()) e.description1 = "Enter both description lines or leave both empty";
      if (!isUrl(d.finalUrls[0] ?? "")) e.finalUrls = "Enter a valid URL";
      break;
    case "CALLOUT":
      if (!d.calloutText.trim()) e.calloutText = "Required field";
      if (d.calloutText.length > CALLOUT_LIMITS.textMaxChars) e.calloutText = `Use ${CALLOUT_LIMITS.textMaxChars} characters or fewer`;
      break;
    case "STRUCTURED_SNIPPET":
      if (d.values.filter((v) => v.trim()).length < STRUCTURED_SNIPPET_LIMITS.minValues) e.values = "Add at least 3 values";
      if (d.values.some((v) => v.length > STRUCTURED_SNIPPET_LIMITS.valueMaxChars)) e.values = `Values can have up to ${STRUCTURED_SNIPPET_LIMITS.valueMaxChars} characters`;
      break;
    case "CALL":
      if (!/^[\d\s()+.-]{7,}$/.test(d.phoneNumber)) e.phoneNumber = "Enter a valid phone number";
      break;
    case "LEAD_FORM":
      if (!d.businessName.trim()) e.businessName = "Required field";
      if (!d.headline.trim()) e.headline = "Required field";
      if (d.headline.length > LEAD_FORM_LIMITS.headlineMaxChars) e.headline = `Use ${LEAD_FORM_LIMITS.headlineMaxChars} characters or fewer`;
      if (!d.description.trim()) e.description = "Required field";
      if (d.description.length > LEAD_FORM_LIMITS.descriptionMaxChars) e.description = `Use ${LEAD_FORM_LIMITS.descriptionMaxChars} characters or fewer`;
      if (!isUrl(d.privacyPolicyUrl)) e.privacyPolicyUrl = "Enter your privacy policy URL";
      if (d.fields.length === 0) e.fields = "Add at least one question";
      break;
    case "PRICE": {
      const n = d.offerings.length;
      if (n < PRICE_LIMITS.minItems || n > PRICE_LIMITS.maxItems) e.offerings = "Add between 3 and 8 price items";
      d.offerings.forEach((o, i) => {
        if (!o.header.trim() || o.header.length > PRICE_LIMITS.headerMaxChars) e[`offerings.${i}.header`] = o.header.trim() ? `Use ${PRICE_LIMITS.headerMaxChars} characters or fewer` : "Required field";
        if (o.description.length > PRICE_LIMITS.descriptionMaxChars) e[`offerings.${i}.description`] = `Use ${PRICE_LIMITS.descriptionMaxChars} characters or fewer`;
        if (!(o.price > 0)) e[`offerings.${i}.price`] = "Enter a price";
        if (!isUrl(o.finalUrl)) e[`offerings.${i}.finalUrl`] = "Enter a valid URL";
      });
      break;
    }
    case "PROMOTION":
      if (!d.promotionTarget.trim()) e.promotionTarget = "Required field";
      if (d.promotionTarget.length > PROMOTION_LIMITS.itemMaxChars) e.promotionTarget = `Use ${PROMOTION_LIMITS.itemMaxChars} characters or fewer`;
      if ((d.percentOff == null) === (d.moneyAmountOff == null)) e.discount = "Enter a percent discount or a monetary discount";
      if (d.promotionCode && d.promotionCode.length > PROMOTION_LIMITS.promoCodeMaxChars) e.promotionCode = `Use ${PROMOTION_LIMITS.promoCodeMaxChars} characters or fewer`;
      if (!isUrl(d.finalUrls[0] ?? "")) e.finalUrls = "Enter a valid URL";
      break;
    case "MOBILE_APP":
      if (!d.appId.trim()) e.appId = "Required field";
      if (!d.linkText.trim()) e.linkText = "Required field";
      break;
    case "LOCATION":
      if (!d.businessName.trim()) e.businessName = "Link a Business Profile to add location assets";
      break;
  }
  return e;
}

const LEAD_FIELDS = ["FULL_NAME", "FIRST_NAME", "LAST_NAME", "EMAIL", "PHONE_NUMBER", "POSTAL_CODE", "CITY", "REGION", "COUNTRY", "WORK_EMAIL", "COMPANY_NAME", "WORK_PHONE", "JOB_TITLE"] as const;
const LEAD_CTAS = ["LEARN_MORE", "GET_QUOTE", "APPLY_NOW", "SIGN_UP", "CONTACT_US", "SUBSCRIBE", "DOWNLOAD", "BOOK_NOW", "GET_OFFER", "REGISTER", "GET_INFO", "REQUEST_DEMO", "JOIN_NOW", "GET_STARTED"] as const;

export function AssetDataEditor({ value, onChange, brandName, address }: { value: GoogleAssetData; onChange(v: GoogleAssetData): void; brandName?: string; address?: string }) {
  const e = assetDataIssues(value);
  const d = value;
  switch (d.type) {
    case "SITELINK":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <GTextField label="Sitelink text" value={d.linkText} onChange={(t) => onChange({ ...d, linkText: t })} max={SITELINK_LIMITS.linkTextMaxChars} error={e.linkText} />
          <GTextField label="Final URL" value={d.finalUrls[0] ?? ""} onChange={(t) => onChange({ ...d, finalUrls: [t] })} error={e.finalUrls} />
          <GTextField label="Description line 1" optional value={d.description1 ?? ""} onChange={(t) => onChange({ ...d, description1: t || null })} max={SITELINK_LIMITS.descriptionLineMaxChars} error={e.description1} />
          <GTextField label="Description line 2" optional value={d.description2 ?? ""} onChange={(t) => onChange({ ...d, description2: t || null })} max={SITELINK_LIMITS.descriptionLineMaxChars} />
          <Dates start={d.startDate} end={d.endDate} onChange={(s, en) => onChange({ ...d, startDate: s, endDate: en })} />
        </div>
      );
    case "CALLOUT":
      return (
        <div className="space-y-3">
          <GTextField label="Callout text" value={d.calloutText} onChange={(t) => onChange({ ...d, calloutText: t })} max={CALLOUT_LIMITS.textMaxChars} error={e.calloutText} />
          <Dates start={d.startDate} end={d.endDate} onChange={(s, en) => onChange({ ...d, startDate: s, endDate: en })} />
        </div>
      );
    case "STRUCTURED_SNIPPET":
      return (
        <div className="space-y-2">
          <SnippetEditor header={d.header} values={d.values} onChange={(h, v) => onChange({ ...d, header: h, values: v })} />
          {e.values && <p className="text-xs text-(--g-red)">{e.values}</p>}
        </div>
      );
    case "CALL":
      return (
        <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
          <GField label="Country">
            <GSelect value={d.countryCode} onChange={(ev) => onChange({ ...d, countryCode: ev.target.value })} options={[{ value: "US", label: "United States" }, { value: "CA", label: "Canada" }, { value: "GB", label: "United Kingdom" }, { value: "AU", label: "Australia" }]} />
          </GField>
          <GTextField label="Phone number" value={d.phoneNumber} onChange={(t) => onChange({ ...d, phoneNumber: t })} error={e.phoneNumber} placeholder="(704) 555-0134" double={false} />
          <GField label="Conversion action" className="sm:col-span-2">
            <GSelect
              value={d.callConversionReportingState}
              onChange={(ev) => onChange({ ...d, callConversionReportingState: ev.target.value as typeof d.callConversionReportingState })}
              options={[
                { value: "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION", label: "Account default (Calls from ads)" },
                { value: "USE_RESOURCE_LEVEL_CALL_CONVERSION_ACTION", label: "Use a specific conversion action" },
                { value: "DISABLED", label: "Don't count calls as conversions" },
              ]}
            />
          </GField>
          <p className="text-xs text-(--g-text-2) sm:col-span-2">Phone numbers must be verified. Calls of 60 seconds or longer count as conversions by default.</p>
        </div>
      );
    case "LEAD_FORM":
      return (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <GTextField label="Business name" value={d.businessName} onChange={(t) => onChange({ ...d, businessName: t })} max={LEAD_FORM_LIMITS.businessNameMaxChars} error={e.businessName} />
            <GTextField label="Headline" value={d.headline} onChange={(t) => onChange({ ...d, headline: t })} max={LEAD_FORM_LIMITS.headlineMaxChars} error={e.headline} />
          </div>
          <GTextField label="Description" value={d.description} onChange={(t) => onChange({ ...d, description: t })} max={LEAD_FORM_LIMITS.descriptionMaxChars} error={e.description} multiline />
          <div>
            <p className="mb-1 text-sm font-medium">Questions</p>
            <div className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">
              {LEAD_FIELDS.map((f) => (
                <GCheckbox key={f} checked={d.fields.includes(f)} onChange={(v) => onChange({ ...d, fields: v ? [...d.fields, f] : d.fields.filter((x) => x !== f) })} label={humanize(f)} />
              ))}
            </div>
            {e.fields && <p className="text-xs text-(--g-red)">{e.fields}</p>}
          </div>
          <GTextField label="Privacy policy URL" value={d.privacyPolicyUrl} onChange={(t) => onChange({ ...d, privacyPolicyUrl: t })} error={e.privacyPolicyUrl} />
          <div className="grid gap-3 sm:grid-cols-2">
            <GField label="Call to action">
              <GSelect value={d.callToActionType} onChange={(ev) => onChange({ ...d, callToActionType: ev.target.value as typeof d.callToActionType })} options={LEAD_CTAS.map((c) => ({ value: c, label: humanize(c) }))} />
            </GField>
            <GTextField label="Call-to-action description" value={d.callToActionDescription} onChange={(t) => onChange({ ...d, callToActionDescription: t })} max={LEAD_FORM_LIMITS.callToActionDescriptionMaxChars} />
          </div>
          <GField label="Qualification">
            <GSelect value={d.desiredIntent} onChange={(ev) => onChange({ ...d, desiredIntent: ev.target.value as "LOW_INTENT" | "HIGH_INTENT" })} options={[{ value: "LOW_INTENT", label: "More volume" }, { value: "HIGH_INTENT", label: "More qualified (adds a review step)" }]} />
          </GField>
          <p className="text-xs text-(--g-text-2)">By creating a lead form you agree to the lead form terms. Leads are kept for {LEAD_FORM_LIMITS.leadRetentionDays} days for download.</p>
        </div>
      );
    case "PRICE":
      return (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <GField label="Type">
              <GSelect value={d.priceType} onChange={(ev) => onChange({ ...d, priceType: ev.target.value as typeof d.priceType })} options={PRICE_LIMITS.types.map((t) => ({ value: t, label: humanize(t) }))} />
            </GField>
            <GField label="Price qualifier">
              <GSelect value={d.priceQualifier ?? ""} onChange={(ev) => onChange({ ...d, priceQualifier: (ev.target.value || null) as typeof d.priceQualifier })} options={[{ value: "", label: "No qualifier" }, ...PRICE_LIMITS.qualifiers.map((q) => ({ value: q, label: humanize(q) }))]} />
            </GField>
          </div>
          {e.offerings && <p className="text-xs text-(--g-red)">{e.offerings}</p>}
          {d.offerings.map((o, i) => (
            <GCard
              key={i}
              title={`Price item ${i + 1}`}
              actions={
                d.offerings.length > PRICE_LIMITS.minItems ? (
                  <GIconButton label="Remove item" onClick={() => onChange({ ...d, offerings: d.offerings.filter((_, j) => j !== i) })}>
                    <Trash2 className="size-4" />
                  </GIconButton>
                ) : undefined
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <GTextField label="Header" value={o.header} onChange={(t) => onChange({ ...d, offerings: d.offerings.map((x, j) => (j === i ? { ...x, header: t } : x)) })} max={PRICE_LIMITS.headerMaxChars} error={e[`offerings.${i}.header`]} />
                <GTextField label="Description" value={o.description} onChange={(t) => onChange({ ...d, offerings: d.offerings.map((x, j) => (j === i ? { ...x, description: t } : x)) })} max={PRICE_LIMITS.descriptionMaxChars} error={e[`offerings.${i}.description`]} />
                <GField label="Price" error={e[`offerings.${i}.price`]}>
                  <GInput prefix="$" type="number" min={0} step="0.01" value={o.price || ""} onChange={(ev) => onChange({ ...d, offerings: d.offerings.map((x, j) => (j === i ? { ...x, price: Number(ev.target.value) } : x)) })} />
                </GField>
                <GTextField label="Final URL" value={o.finalUrl} onChange={(t) => onChange({ ...d, offerings: d.offerings.map((x, j) => (j === i ? { ...x, finalUrl: t } : x)) })} error={e[`offerings.${i}.finalUrl`]} />
              </div>
            </GCard>
          ))}
          {d.offerings.length < PRICE_LIMITS.maxItems && (
            <GButton size="sm" variant="text" onClick={() => onChange({ ...d, offerings: [...d.offerings, { header: "", description: "", price: 0, unit: null, finalUrl: d.offerings[0]?.finalUrl ?? "" }] })}>
              <Plus className="size-4" /> Price item
            </GButton>
          )}
        </div>
      );
    case "PROMOTION":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <GField label="Occasion">
            <GSelect value={d.occasion ?? ""} onChange={(ev) => onChange({ ...d, occasion: ev.target.value || null })} options={[{ value: "", label: "None" }, ...PROMOTION_LIMITS.occasions.map((o) => ({ value: o, label: humanize(o) }))]} />
          </GField>
          <GTextField label="Item" value={d.promotionTarget} onChange={(t) => onChange({ ...d, promotionTarget: t })} max={PROMOTION_LIMITS.itemMaxChars} error={e.promotionTarget} />
          <GField label="Promotion type" error={e.discount}>
            <GSelect
              value={d.moneyAmountOff != null ? "MONEY" : "PERCENT"}
              onChange={(ev) => onChange(ev.target.value === "MONEY" ? { ...d, percentOff: null, moneyAmountOff: d.moneyAmountOff ?? 10 } : { ...d, moneyAmountOff: null, percentOff: d.percentOff ?? 10 })}
              options={[{ value: "PERCENT", label: "Percent discount" }, { value: "MONEY", label: "Monetary discount" }]}
            />
          </GField>
          <GField label={d.moneyAmountOff != null ? "Amount off" : "Percent off"}>
            <GInput
              type="number"
              min={1}
              prefix={d.moneyAmountOff != null ? "$" : undefined}
              suffix={d.moneyAmountOff != null ? undefined : "%"}
              value={(d.moneyAmountOff ?? d.percentOff ?? "") as number | string}
              onChange={(ev) => onChange(d.moneyAmountOff != null ? { ...d, moneyAmountOff: Number(ev.target.value) } : { ...d, percentOff: Number(ev.target.value) })}
            />
          </GField>
          <GTextField label="Promo code" optional value={d.promotionCode ?? ""} onChange={(t) => onChange({ ...d, promotionCode: t || null })} max={PROMOTION_LIMITS.promoCodeMaxChars} error={e.promotionCode} />
          <GTextField label="Final URL" value={d.finalUrls[0] ?? ""} onChange={(t) => onChange({ ...d, finalUrls: [t] })} error={e.finalUrls} />
          <Dates start={d.startDate} end={d.endDate} onChange={(s, en) => onChange({ ...d, startDate: s, endDate: en })} />
        </div>
      );
    case "LOCATION":
      return (
        <div className="space-y-3">
          <p className="text-sm text-(--g-text-2)">Location assets come from a linked Business Profile (simulated). Link one under Admin &gt; Linked accounts.</p>
          <GButton variant="tonal" size="sm" onClick={() => onChange({ ...d, businessName: brandName ?? "", address: address ?? "", businessProfileLocationId: "bp-1", placeId: "ChIJsim" })}>
            Use {brandName ?? "your"} Business Profile location
          </GButton>
          {d.businessName && (
            <p className="text-sm">
              {d.businessName} · {d.address || "Address on file"}
            </p>
          )}
          {e.businessName && <p className="text-xs text-(--g-red)">{e.businessName}</p>}
        </div>
      );
    case "MOBILE_APP":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <GField label="App platform">
            <GSelect value={d.appStore} onChange={(ev) => onChange({ ...d, appStore: ev.target.value as "GOOGLE_PLAY" | "APPLE_APP_STORE" })} options={[{ value: "GOOGLE_PLAY", label: "Android" }, { value: "APPLE_APP_STORE", label: "iOS" }]} />
          </GField>
          <GTextField label="App ID" value={d.appId} onChange={(t) => onChange({ ...d, appId: t })} error={e.appId} placeholder={d.appStore === "GOOGLE_PLAY" ? "com.example.app" : "id123456789"} double={false} />
          <GTextField label="Link text" value={d.linkText} onChange={(t) => onChange({ ...d, linkText: t })} max={25} error={e.linkText} />
        </div>
      );
    default:
      return <GTextarea value={JSON.stringify(d)} readOnly rows={3} />;
  }
}

function Dates({ start, end, onChange }: { start: string | null; end: string | null; onChange(s: string | null, e: string | null): void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:col-span-2">
      <GField label="Start date" optional>
        <GInput type="date" value={start ?? ""} onChange={(ev) => onChange(ev.target.value || null, end)} />
      </GField>
      <GField label="End date" optional>
        <GInput type="date" value={end ?? ""} onChange={(ev) => onChange(start, ev.target.value || null)} />
      </GField>
    </div>
  );
}
