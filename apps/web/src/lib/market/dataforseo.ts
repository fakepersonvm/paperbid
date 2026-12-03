// OWNER: market team. Minimal DataForSEO v3 client for bring-your-own brands.
//
// CORS: DataForSEO answers preflights with `Access-Control-Allow-Origin: *` and allows the
// Authorization header (checked 2026-11-29 with an OPTIONS request to /v3/keywords_data/...), so the
// browser calls the API directly and credentials never touch our server. If a direct call fails at
// the network layer (privacy extensions, corporate proxies), we retry once through the stateless
// pass-through route /api/market/dataforseo, which forwards only ALLOWED_ENDPOINTS and never stores
// or logs credentials.
// Docs: https://docs.dataforseo.com/v3/ (verified 2026-11).

export const DATAFORSEO_BASE = "https://api.dataforseo.com/v3/";

/** Endpoints Paperbid uses (and the proxy forwards). Live-mode cost per task observed on 2026-11-29 (USD). */
export const ALLOWED_ENDPOINTS = {
  "keywords_data/google_ads/keywords_for_keywords/live": { costUsd: 0.09, label: "Keyword ideas (Google Ads)" },
  "keywords_data/google_ads/keywords_for_site/live": { costUsd: 0.09, label: "Keywords for site (Google Ads)" },
  "keywords_data/google_ads/search_volume/live": { costUsd: 0.09, label: "Search volume (Google Ads)" },
  "dataforseo_labs/google/competitors_domain/live": { costUsd: 0.0132, label: "Competitor domains (Labs)" },
  "dataforseo_labs/google/keyword_ideas/live": { costUsd: 0.0101, label: "Keyword ideas (Labs)" },
  "appendix/user_data": { costUsd: 0, label: "Account balance" },
} as const;

export type DataForSeoEndpoint = keyof typeof ALLOWED_ENDPOINTS;

export interface DataForSeoCreds {
  login: string;
  password: string;
}

export interface DataForSeoTask<T> {
  id: string;
  status_code: number;
  status_message: string;
  cost: number;
  result: T[] | null;
}

export interface DataForSeoResponse<T> {
  status_code: number;
  status_message: string;
  cost: number;
  tasks_count: number;
  tasks_error: number;
  tasks: DataForSeoTask<T>[];
}

export class DataForSeoError extends Error {
  readonly code: number | string;
  readonly endpoint: string;
  constructor(code: number | string, message: string, endpoint: string) {
    super(message);
    this.name = "DataForSeoError";
    this.code = code;
    this.endpoint = endpoint;
  }
}

export function isAllowedEndpoint(e: string): e is DataForSeoEndpoint {
  return Object.prototype.hasOwnProperty.call(ALLOWED_ENDPOINTS, e);
}

function basicAuth(creds: DataForSeoCreds): string {
  const raw = `${creds.login}:${creds.password}`;
  const bytes = new TextEncoder().encode(raw);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return "Basic " + btoa(bin);
}

/** Human-friendly messages for common DataForSEO status codes. */
export function describeStatus(code: number, fallback: string): string {
  switch (code) {
    case 40100:
      return "DataForSEO rejected your login or API password. Check them in Settings > API keys (use the API password from app.dataforseo.com, not your account password).";
    case 40200:
    case 40210:
      return "Your DataForSEO balance is too low for this request. Add funds at app.dataforseo.com.";
    case 40202:
      return "DataForSEO rate limit reached. Wait a minute and try again.";
    case 40501:
    case 40503:
      return `DataForSEO couldn't process the request: ${fallback}`;
    default:
      return fallback || `DataForSEO error ${code}`;
  }
}

export interface PostOptions {
  /** Force the server pass-through instead of a direct browser call. */
  viaProxy?: boolean;
  signal?: AbortSignal;
  /** Override fetch (tests). */
  fetchImpl?: typeof fetch;
}

/**
 * POST tasks to a DataForSEO endpoint and return the parsed response. Throws DataForSeoError on
 * auth/balance/API errors. Task-level errors are left in `tasks[i].status_code` for the caller.
 */
export async function dataForSeoPost<T>(endpoint: DataForSeoEndpoint, tasks: unknown[], creds: DataForSeoCreds, opts: PostOptions = {}): Promise<DataForSeoResponse<T>> {
  if (!isAllowedEndpoint(endpoint)) throw new DataForSeoError("endpoint_not_allowed", `Endpoint ${endpoint} is not allowed.`, endpoint);
  if (!creds.login || !creds.password) throw new DataForSeoError(40100, describeStatus(40100, ""), endpoint);
  const f = opts.fetchImpl ?? fetch;
  const headers = { Authorization: basicAuth(creds), "Content-Type": "application/json" };
  const body = JSON.stringify(tasks);
  const isGet = endpoint === "appendix/user_data";

  const direct = () => f(DATAFORSEO_BASE + endpoint, { method: isGet ? "GET" : "POST", headers, body: isGet ? undefined : body, signal: opts.signal, credentials: "omit", cache: "no-store" });
  const proxied = () => f("/api/market/dataforseo", { method: "POST", headers, body: JSON.stringify({ endpoint, tasks }), signal: opts.signal, credentials: "same-origin", cache: "no-store" });

  let res: Response;
  if (opts.viaProxy) res = await proxied();
  else {
    try {
      res = await direct();
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      // Network/CORS failure: fall back to the same-origin pass-through.
      res = await proxied();
    }
  }
  let json: DataForSeoResponse<T>;
  try {
    json = (await res.json()) as DataForSeoResponse<T>;
  } catch {
    throw new DataForSeoError(res.status, `DataForSEO returned an unexpected response (HTTP ${res.status}).`, endpoint);
  }
  if (!res.ok || json.status_code !== 20000) {
    const code = json?.status_code ?? res.status;
    throw new DataForSeoError(code, describeStatus(code, json?.status_message ?? res.statusText), endpoint);
  }
  return json;
}

/** First successful task result list, or throws with the task's message. */
export function firstResult<T>(r: DataForSeoResponse<T>, endpoint: string): T[] {
  const t = r.tasks[0];
  if (!t) throw new DataForSeoError("no_task", "DataForSEO returned no task.", endpoint);
  if (t.status_code !== 20000) throw new DataForSeoError(t.status_code, describeStatus(t.status_code, t.status_message), endpoint);
  return t.result ?? [];
}

/** Check credentials and balance (free endpoint). */
export async function checkDataForSeoAccount(creds: DataForSeoCreds, opts: PostOptions = {}): Promise<{ login: string; balance: number | null }> {
  const r = await dataForSeoPost<{ login: string; money?: { balance?: number } }>("appendix/user_data", [], creds, opts);
  const u = firstResult(r, "appendix/user_data")[0];
  return { login: u?.login ?? creds.login, balance: u?.money?.balance ?? null };
}
