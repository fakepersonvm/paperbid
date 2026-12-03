// OWNER: meta ui-create. Test events > Server events: a Conversions API payload the learner can edit
// (like Meta's Graph API Explorer / Payload Helper) and submit to meta.dataset.sendEvents with the
// dataset's test_event_code.
// Sources (checked 2026-11-30): "Test your server events using the test events tool"
// https://www.facebook.com/business/help/1624255387706033 (Test events tab > Server events: open the
// Graph API Explorer with the test code and click Submit; test activity stays for 24 hours);
// Conversions API parameters https://developers.facebook.com/docs/marketing-api/conversions-api/parameters
// (event_name, event_time in Unix seconds, action_source, event_source_url and client_user_agent for
// website events, user_data with at least one customer information parameter, custom_data, event_id).

export interface CapiPayloadInput {
  eventName: string;
  url: string;
  value: number | null;
  currency?: string;
  eventId: string;
  testEventCode: string | null;
  /** Sim clock (ISO). */
  now: string;
}

/** A valid website event payload: { data: [event], test_event_code }. Customer info uses TEST-NET IPs. */
export function capiTestPayload(p: CapiPayloadInput): Record<string, unknown> {
  const sec = Math.floor(Date.parse(p.now) / 1000);
  const event: Record<string, unknown> = {
    event_name: p.eventName,
    event_time: sec,
    action_source: "website",
    event_source_url: p.url,
    ...(p.eventId ? { event_id: p.eventId } : {}),
    user_data: {
      client_ip_address: "203.0.113.10",
      client_user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      fbp: `fb.1.${sec * 1000}.1098115397`,
    },
    ...(p.value !== null ? { custom_data: { value: p.value, currency: p.currency ?? "USD" } } : {}),
  };
  return { data: [event], ...(p.testEventCode ? { test_event_code: p.testEventCode } : {}) };
}

export type ParsedCapi = { ok: true; data: unknown[]; testEventCode?: string } | { ok: false; message: string };

/** Parse the editor's JSON into meta.dataset.sendEvents arguments, with Graph-style messages for shape errors. */
export function parseCapiPayload(text: string): ParsedCapi {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, message: "(#100) The payload isn't valid JSON." };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "(#100) The payload must be a JSON object with a data array." };
  const b = body as { data?: unknown; test_event_code?: unknown };
  if (!Array.isArray(b.data) || b.data.length === 0) return { ok: false, message: "(#100) The parameter data is required and must be a non-empty array of events." };
  if (b.test_event_code !== undefined && typeof b.test_event_code !== "string") return { ok: false, message: "(#100) test_event_code must be a string." };
  return { ok: true, data: b.data, ...(typeof b.test_event_code === "string" ? { testEventCode: b.test_event_code } : {}) };
}
