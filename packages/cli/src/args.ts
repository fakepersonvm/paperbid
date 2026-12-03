// Argument parsing helpers (pure, unit-tested).

import { readFileSync } from "node:fs";
import { pairsToPayload, parseDuration } from "@paperbid/store";

export class CliError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

export interface PayloadInput {
  /** key=value / key:=json pairs. */
  pairs?: string[];
  /** --payload '{"a":1}' (or "-" to read stdin text passed in `stdin`). */
  json?: string;
  /** --file payload.json */
  file?: string;
  stdin?: string;
  /** JSON Schema used to coerce key=value pairs. */
  schema?: unknown;
}

function parseJsonObject(text: string, what: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new CliError(`${what} is not valid JSON: ${(e as Error).message}`);
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new CliError(`${what} must be a JSON object.`);
  return v as Record<string, unknown>;
}

/** Merge --file, --payload and key=value pairs (in that order; later wins). */
export function buildPayload(input: PayloadInput): Record<string, unknown> {
  let base: Record<string, unknown> = {};
  if (input.file) base = { ...base, ...parseJsonObject(readFileSync(input.file, "utf8"), `--file ${input.file}`) };
  if (input.json !== undefined) {
    const text = input.json === "-" ? (input.stdin ?? "") : input.json;
    base = { ...base, ...parseJsonObject(text, "--payload") };
  }
  try {
    return pairsToPayload(input.pairs ?? [], input.schema, base);
  } catch (e) {
    throw new CliError((e as Error).message);
  }
}

/** "advance 6" / "advance 1d" / "advance 1w" / "advance 2d12h". */
export function parseAdvanceArg(arg: string | undefined): number {
  try {
    return parseDuration(arg ?? "1d");
  } catch (e) {
    throw new CliError((e as Error).message);
  }
}

export function parsePort(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new CliError(`Invalid port: ${v}`);
  return n;
}

export function parsePositiveInt(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new CliError(`Expected a positive whole number, got ${v}`);
  return n;
}
