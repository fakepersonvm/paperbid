// Activity-log payload sanitizing now lives in the engine (core/sanitize.ts) so browser mode is
// covered too: apply() sanitizes every new log entry. Re-exported here for existing store callers.
export { formatBytes, LOG_LIMITS, sanitizeLogValue, sanitizeLogEntry, sanitizeLogTail, sanitizeLog } from "@paperbid/engine";
