// @paperbid/store: everything local mode needs on the server side (Node only).
//   files.ts    workspace files in ~/.paperbid, lock-protected read-modify-write
//   lock.ts     cross-process lock file
//   ops.ts      high-level operations shared by the REST API, CLI and MCP server
//   duration.ts "1d" / "1w" / "36h" parsing for advance
//   coerce.ts   string -> typed values guided by catalog JSON Schemas (CLI key=value, REST ?query)
//   access.ts   bearer token / session cookie / Origin / Host checks for the local HTTP surfaces
//   body.ts     size-limited request body reading (413 payload_too_large)
//   sanitize.ts activity-log payload sanitizing (blobs and huge strings shortened before saving)
//   schema.ts   catalog JSON Schemas in input mode (fields with defaults are optional)
//   openapi.ts  OpenAPI 3.1 document generated from the engine catalog
// OWNER: api team. Never import from client components.
export * from "./files.ts";
export { acquireLock, acquireLockAsync, touchLock, withLockAt, withLockAtAsync, LockTimeoutError, type LockOptions } from "./lock.ts";
export * from "./ops.ts";
export * from "./duration.ts";
export * from "./coerce.ts";
export * from "./access.ts";
export * from "./body.ts";
export * from "./sanitize.ts";
export * from "./schema.ts";
export * from "./openapi.ts";
