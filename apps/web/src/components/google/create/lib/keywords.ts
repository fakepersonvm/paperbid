// Keyword box parsing: one keyword per line, Google notation (broad, "phrase", [exact]).
// OWNER: google ui-create.
import { parseKeywordNotation, validateKeywordText, normalizeKeyword, GOOGLE_ERRORS, formatErrorMessage, type KeywordMatchType } from "./engine.ts";

export interface ParsedKeyword {
  line: number;
  raw: string;
  text: string;
  matchType: KeywordMatchType;
  error: string | null;
  duplicate: boolean;
}

/** Parse the multi-line keyword editor. Commas are invalid characters in Google keywords, so each line is one keyword. */
export function parseKeywordBox(input: string): ParsedKeyword[] {
  const out: ParsedKeyword[] = [];
  const seen = new Set<string>();
  input.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const { text, matchType } = parseKeywordNotation(raw);
    const v = validateKeywordText(text);
    const key = `${matchType}:${normalizeKeyword(text)}`;
    const duplicate = seen.has(key);
    seen.add(key);
    out.push({
      line: i + 1,
      raw: raw.trim(),
      text: normalizeKeyword(text),
      matchType,
      error: v ? formatErrorMessage(GOOGLE_ERRORS[v.key].message, v.params) : null,
      duplicate,
    });
  });
  return out;
}

/** Valid, de-duplicated keywords ready for google.keyword.add / campaign.create. */
export function keywordsForPayload(input: string): Array<{ text: string; matchType: KeywordMatchType }> {
  return parseKeywordBox(input)
    .filter((k) => !k.error && !k.duplicate)
    .map((k) => ({ text: k.text, matchType: k.matchType }));
}

export function formatNotation(text: string, matchType: KeywordMatchType): string {
  return matchType === "EXACT" ? `[${text}]` : matchType === "PHRASE" ? `"${text}"` : text;
}
