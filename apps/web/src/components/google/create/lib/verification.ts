// Financial services verification (Billing > Advertiser verification): form model, validation and the
// google.verification.submitFinancialServices payload. Pure TypeScript, unit tested in lib.test.ts. OWNER: google ui-create.
//
// Source: https://support.google.com/adspolicy/answer/10770884 (Financial services verification, verified 2026-11-30):
// advertisers promoting financial services (loans, credit, investments, insurance, financial advice) must be verified
// in each targeted country that requires it (UK, EU/EEA countries, Australia, New Zealand, India, Singapore, South
// Korea, Taiwan, Thailand, Indonesia, Malaysia, Brazil, Turkiye; not the US or Canada). The 3-day review is a sim choice.

import type { GoogleCustomer } from "./engine.ts";

/** Countries that require Financial services verification (subset of the engine's policy list with display names). */
export const FSV_COUNTRIES: ReadonlyArray<{ code: string; name: string }> = [
  { code: "GB", name: "United Kingdom" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
  { code: "ES", name: "Spain" },
  { code: "IT", name: "Italy" },
  { code: "NL", name: "Netherlands" },
  { code: "IE", name: "Ireland" },
  { code: "SE", name: "Sweden" },
  { code: "PL", name: "Poland" },
  { code: "NO", name: "Norway" },
  { code: "AU", name: "Australia" },
  { code: "NZ", name: "New Zealand" },
  { code: "IN", name: "India" },
  { code: "SG", name: "Singapore" },
  { code: "KR", name: "South Korea" },
  { code: "TW", name: "Taiwan" },
  { code: "TH", name: "Thailand" },
  { code: "ID", name: "Indonesia" },
  { code: "MY", name: "Malaysia" },
  { code: "BR", name: "Brazil" },
  { code: "TR", name: "Turkiye" },
];

export const countryName = (code: string): string => FSV_COUNTRIES.find((c) => c.code === code)?.name ?? (code === "US" ? "United States" : code);

export interface FsvForm {
  legalName: string;
  regulator: string;
  licenseNumber: string;
  countries: string[];
}

export type FsvStatus = "NOT_STARTED" | "UNDER_REVIEW" | "VERIFIED";

export interface FsvView {
  status: FsvStatus;
  label: string;
  tone: "grey" | "yellow" | "green";
  legalName: string | null;
  countries: string[];
  resolvesAt: string | null;
  canSubmit: boolean;
}

/** Status card content for the account's Financial services verification. */
export function fsvView(customer: Pick<GoogleCustomer, "financialServicesVerification"> | null | undefined): FsvView {
  const v = customer?.financialServicesVerification;
  if (!v) return { status: "NOT_STARTED", label: "Not started", tone: "grey", legalName: null, countries: [], resolvesAt: null, canSubmit: true };
  if (v.status === "UNDER_REVIEW") return { status: "UNDER_REVIEW", label: "Under review", tone: "yellow", legalName: v.legalName, countries: v.countries, resolvesAt: v.resolvesAt, canSubmit: false };
  return { status: "VERIFIED", label: "Verified", tone: "green", legalName: v.legalName, countries: v.countries, resolvesAt: null, canSubmit: false };
}

/** Field errors, keyed like the engine's `field` paths. */
export function fsvErrors(f: FsvForm): Partial<Record<keyof FsvForm, string>> {
  const out: Partial<Record<keyof FsvForm, string>> = {};
  if (!f.legalName.trim()) out.legalName = "Enter the legal name of the regulated business";
  else if (f.legalName.trim().length > 200) out.legalName = "Use 200 characters or fewer";
  if (!f.regulator.trim()) out.regulator = "Enter the authority that licenses your business";
  else if (f.regulator.trim().length > 200) out.regulator = "Use 200 characters or fewer";
  if (!f.licenseNumber.trim()) out.licenseNumber = "Enter your license or registration number";
  else if (f.licenseNumber.trim().length > 100) out.licenseNumber = "Use 100 characters or fewer";
  if (!f.countries.length) out.countries = "Select at least one country where you want to show financial services ads";
  return out;
}

export function fsvPayload(customerId: string, f: FsvForm): { customerId: string; legalName: string; regulator: string; licenseNumber: string; countries: string[] } {
  return { customerId, legalName: f.legalName.trim(), regulator: f.regulator.trim(), licenseNumber: f.licenseNumber.trim(), countries: [...new Set(f.countries)] };
}
