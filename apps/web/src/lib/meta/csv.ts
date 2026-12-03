// CSV files the Meta UI saves (Export table data, Ads Reporting, Activity history, Leads Center
// downloads). Built in the browser and saved with a temporary link (no new windows).
//
// Text cells that a spreadsheet would run as a formula (starting with = + - @, tab or carriage return)
// get a leading apostrophe, the OWASP "CSV injection" guard, the same rule as the compat export route
// (apps/web/src/app/api/compat/_lib/compat.ts). Numbers, and numeric text such as "-12.5", stay as is.
// Source: https://owasp.org/www-community/attacks/CSV_Injection

const FORMULA_START = /^[=+\-@\t\r]/;
const NUMERIC = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?%?$/i;

/** One CSV cell: formula-neutralized, then quoted when it holds a comma, quote or line break. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v === "string" && FORMULA_START.test(s) && !NUMERIC.test(s.trim())) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

export function downloadCsv(filename: string, rows: unknown[][]) {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
