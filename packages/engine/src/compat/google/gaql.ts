// OWNER: api-compat. Google Ads Query Language (GAQL) lexer + parser (pure, no state).
//
// Grammar (subset of the official one, https://developers.google.com/google-ads/api/docs/query/grammar,
// verified 2026-11):
//   Query      -> SelectClause FromClause WhereClause? OrderByClause? LimitClause? ParametersClause?
//   Select     -> SELECT FieldName (, FieldName)*
//   From       -> FROM ResourceName
//   Where      -> WHERE Condition (AND Condition)*            (GAQL has no OR)
//   Condition  -> FieldName Operator Value
//   Operator   -> = | != | > | >= | < | <= | IN | NOT IN | LIKE | NOT LIKE | CONTAINS ANY | CONTAINS ALL |
//                 CONTAINS NONE | IS NULL | IS NOT NULL | DURING | BETWEEN | REGEXP_MATCH | NOT REGEXP_MATCH
//   Value      -> Literal | LiteralList | Number | NumberList | String | StringList | Function(date range)
//   OrderBy    -> ORDER BY Ordering (, Ordering)*   Ordering -> FieldName (ASC | DESC)?
//   Limit      -> LIMIT PositiveInteger
//   Parameters -> PARAMETERS Literal = Value (, Literal = Value)*
// Keywords are case-insensitive. Errors carry the real QueryError enum name
// (https://developers.google.com/google-ads/api/reference/rpc/v26/QueryErrorEnum.QueryError).

export type GaqlOperator =
  | "="
  | "!="
  | ">"
  | ">="
  | "<"
  | "<="
  | "IN"
  | "NOT IN"
  | "LIKE"
  | "NOT LIKE"
  | "CONTAINS ANY"
  | "CONTAINS ALL"
  | "CONTAINS NONE"
  | "IS NULL"
  | "IS NOT NULL"
  | "DURING"
  | "BETWEEN"
  | "REGEXP_MATCH"
  | "NOT REGEXP_MATCH";

export type GaqlScalar = { kind: "string"; value: string } | { kind: "number"; value: number; raw: string } | { kind: "literal"; value: string };

export type GaqlValue = GaqlScalar | { kind: "list"; items: GaqlScalar[] } | { kind: "between"; from: GaqlScalar; to: GaqlScalar } | { kind: "none" };

export interface GaqlCondition {
  field: string;
  operator: GaqlOperator;
  value: GaqlValue;
}

export interface GaqlOrdering {
  field: string;
  direction: "ASC" | "DESC";
}

export interface GaqlQuery {
  select: string[];
  from: string;
  where: GaqlCondition[];
  orderBy: GaqlOrdering[];
  limit: number | null;
  parameters: Record<string, string>;
}

/** A query error with the Google Ads API QueryError enum name. */
export class GaqlError extends Error {
  readonly code: string;
  /** Character offset in the query, when known. */
  readonly position: number | null;
  /** GoogleAdsFailure errorCode key: "queryError", or e.g. "changeEventError" for change_event rules. */
  readonly kind: string;
  constructor(code: string, message: string, position: number | null = null, kind = "queryError") {
    super(message);
    this.code = code;
    this.position = position;
    this.kind = kind;
  }
}

type TokKind = "ident" | "string" | "number" | "op" | "comma" | "lparen" | "rparen" | "eof";
interface Tok {
  kind: TokKind;
  text: string;
  /** Uppercased text for identifiers (keyword matching). */
  upper: string;
  pos: number;
}

const OPS = ["!=", ">=", "<=", "=", ">", "<"];

export function tokenize(query: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = query.length;
  while (i < n) {
    const c = query[i]!;
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (c === "," || c === "(" || c === ")") {
      out.push({ kind: c === "," ? "comma" : c === "(" ? "lparen" : "rparen", text: c, upper: c, pos: i });
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      const start = i;
      i++;
      let s = "";
      let closed = false;
      while (i < n) {
        const d = query[i]!;
        if (d === "\\") {
          const e = query[i + 1];
          if (e === undefined) break;
          if (!"\\'\"%_*?+.[](){}^$|".includes(e)) throw new GaqlError("BAD_ESCAPE_SEQUENCE", `Error in query: invalid escape sequence \\${e}.`, i);
          // Keep regex/LIKE escapes for the matcher; unescape quotes and backslashes.
          s += e === "'" || e === '"' ? e : `\\${e}`;
          i += 2;
          continue;
        }
        if (d === "\n") throw new GaqlError("PROHIBITED_NEWLINE_IN_STRING", "Error in query: newline characters are not allowed in strings.", i);
        if (d === c) {
          closed = true;
          i++;
          break;
        }
        s += d;
        i++;
      }
      if (!closed) throw new GaqlError("STRING_NOT_TERMINATED", "Error in query: string is not terminated.", start);
      out.push({ kind: "string", text: s, upper: s, pos: start });
      continue;
    }
    const op = OPS.find((o) => query.startsWith(o, i));
    if (op) {
      out.push({ kind: "op", text: op, upper: op, pos: i });
      i += op.length;
      continue;
    }
    if (/[0-9]/.test(c) || ((c === "-" || c === "+") && /[0-9.]/.test(query[i + 1] ?? ""))) {
      const start = i;
      i++;
      while (i < n && /[0-9.eE]/.test(query[i]!)) i++;
      const text = query.slice(start, i);
      if (Number.isNaN(Number(text))) throw new GaqlError("BAD_NUMBER", `Error in query: invalid number ${text}.`, start);
      out.push({ kind: "number", text, upper: text, pos: start });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_.]/.test(query[i]!)) i++;
      const text = query.slice(start, i);
      out.push({ kind: "ident", text, upper: text.toUpperCase(), pos: start });
      continue;
    }
    if (c.charCodeAt(0) > 127) throw new GaqlError("BAD_SYMBOL", `Error in query: unexpected symbol '${c}'.`, i);
    throw new GaqlError("UNEXPECTED_INPUT", `Error in query: unexpected input ${c}.`, i);
  }
  out.push({ kind: "eof", text: "", upper: "", pos: n });
  return out;
}

const CLAUSE_KEYWORDS = new Set(["SELECT", "FROM", "WHERE", "ORDER", "LIMIT", "PARAMETERS", "AND"]);
const FIELD_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;

export function parseGaql(query: string): GaqlQuery {
  if (typeof query !== "string" || !query.trim()) throw new GaqlError("EXPECTED_SELECT", "Error in query: query is empty; it must start with SELECT.", 0);
  const toks = tokenize(query);
  let p = 0;
  const peek = () => toks[p]!;
  const next = () => toks[p++]!;
  const isKw = (t: Tok, kw: string) => t.kind === "ident" && t.upper === kw;
  const expectKw = (kw: string, code: string) => {
    const t = next();
    if (!isKw(t, kw)) {
      if (t.kind === "eof") throw new GaqlError("UNEXPECTED_END_OF_QUERY", `Error in query: unexpected end of query, expected ${kw}.`, t.pos);
      throw new GaqlError(code, `Error in query: expected ${kw} but found ${t.text}.`, t.pos);
    }
  };
  const field = (): string => {
    const t = next();
    if (t.kind === "eof") throw new GaqlError("UNEXPECTED_END_OF_QUERY", "Error in query: unexpected end of query.", t.pos);
    if (t.kind !== "ident" || CLAUSE_KEYWORDS.has(t.upper)) throw new GaqlError("BAD_FIELD_NAME", `Error in query: invalid field name '${t.text}'.`, t.pos);
    if (!FIELD_RE.test(t.text)) throw new GaqlError("BAD_FIELD_NAME", `Error in query: invalid field name '${t.text}'. Field names are lowercase snake_case, e.g. campaign.name.`, t.pos);
    return t.text;
  };

  expectKw("SELECT", "EXPECTED_SELECT");
  const select: string[] = [field()];
  while (peek().kind === "comma") {
    next();
    select.push(field());
  }
  if (peek().kind === "eof") throw new GaqlError("EXPECTED_FROM", "Error in query: expected FROM clause.", peek().pos);
  expectKw("FROM", "EXPECTED_FROM");
  const fromTok = next();
  if (fromTok.kind !== "ident" || !/^[a-z][a-z0-9_]*$/.test(fromTok.text)) throw new GaqlError("BAD_RESOURCE_TYPE_IN_FROM_CLAUSE", `Error in query: invalid resource type '${fromTok.text}' in FROM clause.`, fromTok.pos);
  const from = fromTok.text;

  const where: GaqlCondition[] = [];
  if (isKw(peek(), "WHERE")) {
    next();
    where.push(condition());
    while (isKw(peek(), "AND")) {
      next();
      where.push(condition());
    }
    if (isKw(peek(), "OR")) throw new GaqlError("UNEXPECTED_INPUT", "Error in query: OR is not supported in GAQL. Combine conditions with AND, or use IN.", peek().pos);
  }

  const orderBy: GaqlOrdering[] = [];
  if (isKw(peek(), "ORDER")) {
    next();
    expectKw("BY", "EXPECTED_BY");
    do {
      if (peek().kind === "comma") next();
      const f = field();
      let direction: "ASC" | "DESC" = "ASC";
      if (isKw(peek(), "ASC") || isKw(peek(), "DESC")) direction = next().upper as "ASC" | "DESC";
      orderBy.push({ field: f, direction });
    } while (peek().kind === "comma");
  }

  let limit: number | null = null;
  if (isKw(peek(), "LIMIT")) {
    next();
    const t = next();
    if (t.kind !== "number" || !/^\d+$/.test(t.text)) throw new GaqlError("BAD_LIMIT_VALUE", `Error in query: invalid LIMIT value '${t.text}'.`, t.pos);
    limit = Number(t.text);
    if (limit < 1) throw new GaqlError("LIMIT_VALUE_TOO_LOW", "Error in query: LIMIT must be at least 1.", t.pos);
  }

  const parameters: Record<string, string> = {};
  if (isKw(peek(), "PARAMETERS")) {
    next();
    do {
      if (peek().kind === "comma") next();
      const name = next();
      if (name.kind !== "ident") throw new GaqlError("BAD_PARAMETER_NAME", `Error in query: invalid parameter name '${name.text}'.`, name.pos);
      const eq = next();
      if (eq.text !== "=") throw new GaqlError("UNEXPECTED_INPUT", `Error in query: expected = after ${name.text}.`, eq.pos);
      const v = next();
      if (v.kind === "eof") throw new GaqlError("UNEXPECTED_END_OF_QUERY", "Error in query: unexpected end of query.", v.pos);
      const key = name.text.toLowerCase();
      if (!["include_drafts", "omit_unselected_resource_names"].includes(key)) throw new GaqlError("BAD_PARAMETER_NAME", `Error in query: unknown parameter '${name.text}'. Supported: include_drafts, omit_unselected_resource_names.`, name.pos);
      if (!["TRUE", "FALSE"].includes(v.upper)) throw new GaqlError("BAD_PARAMETER_VALUE", `Error in query: parameter ${key} must be true or false.`, v.pos);
      parameters[key] = v.upper.toLowerCase();
    } while (peek().kind === "comma");
  }

  const end = peek();
  if (end.kind !== "eof") throw new GaqlError("UNEXPECTED_INPUT", `Error in query: unexpected input ${end.text}.`, end.pos);
  return { select, from, where, orderBy, limit, parameters };

  function scalar(): GaqlScalar {
    const t = next();
    if (t.kind === "string") return { kind: "string", value: t.text };
    if (t.kind === "number") return { kind: "number", value: Number(t.text), raw: t.text };
    if (t.kind === "ident" && !CLAUSE_KEYWORDS.has(t.upper)) return { kind: "literal", value: t.text };
    if (t.kind === "eof") throw new GaqlError("UNEXPECTED_END_OF_QUERY", "Error in query: unexpected end of query, expected a value.", t.pos);
    throw new GaqlError("BAD_VALUE", `Error in query: invalid value '${t.text}'.`, t.pos);
  }

  function list(): { kind: "list"; items: GaqlScalar[] } {
    const open = next();
    if (open.kind !== "lparen") throw new GaqlError("EXPECTED_LIST", `Error in query: expected a list like ('A', 'B') but found ${open.text || "end of query"}.`, open.pos);
    const items: GaqlScalar[] = [];
    if (peek().kind === "rparen") {
      next();
      throw new GaqlError("PROHIBITED_EMPTY_LIST_IN_CONDITION", "Error in query: lists in conditions can't be empty.", open.pos);
    }
    items.push(scalar());
    while (peek().kind === "comma") {
      next();
      items.push(scalar());
    }
    const close = next();
    if (close.kind !== "rparen") throw new GaqlError("UNEXPECTED_INPUT", `Error in query: expected ) but found ${close.text || "end of query"}.`, close.pos);
    const kinds = new Set(items.map((x) => (x.kind === "literal" ? "literal" : x.kind)));
    if (kinds.size > 1) throw new GaqlError("PROHIBITED_VALUE_COMBINATION_IN_LIST", "Error in query: all values in a list must have the same type.", open.pos);
    return { kind: "list", items };
  }

  function condition(): GaqlCondition {
    const f = field();
    const t = next();
    let operator: GaqlOperator;
    if (t.kind === "op") operator = t.text as GaqlOperator;
    else if (t.kind === "ident") {
      const u = t.upper;
      if (u === "NOT") {
        const t2 = next();
        if (t2.upper === "IN") operator = "NOT IN";
        else if (t2.upper === "LIKE") operator = "NOT LIKE";
        else if (t2.upper === "REGEXP_MATCH") operator = "NOT REGEXP_MATCH";
        else throw new GaqlError("BAD_OPERATOR", `Error in query: invalid operator NOT ${t2.text}.`, t2.pos);
      } else if (u === "IS") {
        const t2 = next();
        if (t2.upper === "NULL") operator = "IS NULL";
        else if (t2.upper === "NOT" && isKw(peek(), "NULL")) {
          next();
          operator = "IS NOT NULL";
        } else throw new GaqlError("BAD_OPERATOR", `Error in query: invalid operator IS ${t2.text}.`, t2.pos);
      } else if (u === "CONTAINS") {
        const t2 = next();
        if (t2.upper === "ANY" || t2.upper === "ALL" || t2.upper === "NONE") operator = `CONTAINS ${t2.upper}` as GaqlOperator;
        else throw new GaqlError("BAD_OPERATOR", `Error in query: invalid operator CONTAINS ${t2.text}. Use CONTAINS ANY, CONTAINS ALL or CONTAINS NONE.`, t2.pos);
      } else if (["IN", "LIKE", "DURING", "BETWEEN", "REGEXP_MATCH"].includes(u)) operator = u as GaqlOperator;
      else throw new GaqlError("BAD_OPERATOR", `Error in query: invalid operator ${t.text}.`, t.pos);
    } else if (t.kind === "eof") throw new GaqlError("UNEXPECTED_END_OF_QUERY", "Error in query: unexpected end of query, expected an operator.", t.pos);
    else throw new GaqlError("BAD_OPERATOR", `Error in query: invalid operator ${t.text}.`, t.pos);

    let value: GaqlValue;
    switch (operator) {
      case "IS NULL":
      case "IS NOT NULL":
        value = { kind: "none" };
        break;
      case "IN":
      case "NOT IN":
      case "CONTAINS ANY":
      case "CONTAINS ALL":
      case "CONTAINS NONE":
        value = list();
        break;
      case "BETWEEN": {
        const a = peek();
        if (a.kind === "eof" || isKw(a, "AND")) throw new GaqlError("EXPECTED_VALUE_WITH_BETWEEN_OPERATOR", "Error in query: BETWEEN needs two values, e.g. BETWEEN '2026-11-01' AND '2026-11-30'.", a.pos);
        const from = scalar();
        if (!isKw(peek(), "AND")) throw new GaqlError("EXPECTED_AND", "Error in query: expected AND between the two BETWEEN values.", peek().pos);
        next();
        if (peek().kind === "eof") throw new GaqlError("EXPECTED_VALUE_WITH_BETWEEN_OPERATOR", "Error in query: BETWEEN needs two values.", peek().pos);
        const to = scalar();
        if (from.kind !== to.kind) throw new GaqlError("PROHIBITED_VALUE_COMBINATION_WITH_BETWEEN_OPERATOR", "Error in query: both BETWEEN values must have the same type.", a.pos);
        value = { kind: "between", from, to };
        break;
      }
      case "DURING": {
        const v = next();
        if (v.kind !== "ident") throw new GaqlError("INVALID_VALUE_WITH_DURING_OPERATOR", `Error in query: invalid value '${v.text}' with DURING operator. Use a date range literal such as LAST_30_DAYS.`, v.pos);
        value = { kind: "literal", value: v.upper };
        break;
      }
      default: {
        if (peek().kind === "lparen") throw new GaqlError("EXPECTED_SINGLE_VALUE", `Error in query: operator ${operator} expects a single value, not a list.`, peek().pos);
        value = scalar();
        if ((operator === "LIKE" || operator === "NOT LIKE" || operator === "REGEXP_MATCH" || operator === "NOT REGEXP_MATCH") && value.kind !== "string")
          throw new GaqlError(operator.includes("LIKE") ? "INVALID_VALUE_WITH_LIKE_OPERATOR" : "INVALID_STRING_VALUE", `Error in query: ${operator} needs a quoted string value.`, t.pos);
      }
    }
    return { field: f, operator, value };
  }
}

/** Date range literals accepted by DURING (Google Ads API "Date ranges"). */
export const DURING_LITERALS = [
  "TODAY",
  "YESTERDAY",
  "LAST_7_DAYS",
  "LAST_BUSINESS_WEEK",
  "THIS_MONTH",
  "LAST_MONTH",
  "LAST_14_DAYS",
  "LAST_30_DAYS",
  "THIS_WEEK_SUN_TODAY",
  "THIS_WEEK_MON_TODAY",
  "LAST_WEEK_SUN_SAT",
  "LAST_WEEK_MON_SUN",
] as const;
export type DuringLiteral = (typeof DURING_LITERALS)[number];

/** Convert a GAQL LIKE pattern (% any, _ one char, \ escapes) to a RegExp. LIKE is case-sensitive in GAQL. */
export function likeToRegExp(pattern: string): RegExp {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === "\\" && i + 1 < pattern.length) {
      re += pattern[i + 1]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      i++;
    } else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "s");
}

/** Scalar value as a JS value. */
export const scalarValue = (s: GaqlScalar): string | number => (s.kind === "number" ? s.value : s.value);
