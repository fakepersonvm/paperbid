// Size-limited request body reading for the local HTTP surfaces. Content-Length alone is not
// enough (chunked bodies have none, and clients can lie), so bytes are counted while streaming
// and the read stops as soon as the limit is passed.

import { OpError } from "./ops.ts";
import { formatBytes } from "./sanitize.ts";

/** JSON bodies for /api/v1 commands, queries and MCP messages (commands may carry image data URLs). */
export const MAX_JSON_BODY = 8 * 1024 * 1024;
/** Workspace imports (PUT /api/v1/workspaces). */
export const MAX_IMPORT_BODY = 64 * 1024 * 1024;
/** Graph / Google Ads compat bodies (multipart image uploads). */
export const MAX_COMPAT_BODY = 8 * 1024 * 1024;

export class BodyTooLargeError extends OpError {
  readonly limit: number;
  constructor(limit: number) {
    super("payload_too_large", `Request body is larger than ${formatBytes(limit)}.`, 413);
    this.limit = limit;
  }
}

/** Read the whole body, refusing anything over `limit` bytes (BodyTooLargeError, 413). */
export async function readBodyLimited(req: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > limit) throw new BodyTooLargeError(limit);
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError(limit);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** Body as UTF-8 text, size-limited. */
export async function readTextLimited(req: Request, limit: number): Promise<string> {
  return new TextDecoder().decode(await readBodyLimited(req, limit));
}
