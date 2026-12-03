// OWNER: api-compat. Google Ads API version served by Paperbid's compat endpoints.
//
// Source: Google Ads API release notes https://developers.google.com/google-ads/api/docs/release-notes
// (verified 2026-11-29): v26 released 2026-10-14 (latest minor v26.2, 2026-11-11). Minor versions
// (v26.1, v26.2) are backwards-compatible and share the "v26" URL path. Earlier majors still in the
// sunset window are accepted so existing scripts keep working; the response shapes are v26's.

export const GOOGLE_ADS_API_VERSION = "v26";
export const GOOGLE_ADS_API_MINOR = "v26.2";
/** Majors accepted in the URL (/api/compat/google/{version}/...). */
export const GOOGLE_ADS_ACCEPTED_VERSIONS = ["v23", "v24", "v25", "v26"] as const;
/** Majors past their sunset (each major lives roughly a year; v23 shipped 2026-01-28 so v22 and older
 * are treated as sunset). Calls get 501 UNIMPLEMENTED like the real API. Approximate: check the
 * official deprecation schedule https://developers.google.com/google-ads/api/docs/sunset-dates. */
export const GOOGLE_ADS_SUNSET_VERSIONS = ["v16", "v17", "v18", "v19", "v20", "v21", "v22"] as const;
export const GOOGLE_ADS_VERSION_SOURCE = "https://developers.google.com/google-ads/api/docs/release-notes";
/** search: fixed page size since v17 (page_size was removed). */
export const GOOGLE_ADS_SEARCH_PAGE_SIZE = 10_000;
