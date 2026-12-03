// Core MCP tools: generic access to everything the engine can do, generated from its catalog.

import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve as resolvePath, sep } from "node:path";
import { z } from "zod";
import { catalog } from "@paperbid/engine";
import {
  advanceTime,
  createNewWorkspace,
  currentWorkspaceId,
  dataDir,
  describeCatalogEntry,
  exportWorkspace,
  formatHours,
  getNotifications,
  importWorkspace,
  listWorkspaces,
  MAX_BATCH,
  OpError,
  runBatch,
  runCommand,
  runQuery,
  searchCatalog,
  suggestNames,
  switchWorkspace,
} from "@paperbid/store";
import { defineTool, type ToolContext, type ToolDef } from "./types.ts";

const workspaceId = z.string().optional().describe("Workspace id. Omit to use the current workspace.");

/** Inline exports up to this size; bigger ones must go to a file (stdio) or REST. */
const MAX_INLINE_EXPORT = 400_000;

/** Largest export file import_workspace reads from disk. */
const MAX_IMPORT_FILE = 64 * 1024 * 1024;

function realish(p: string): string {
  // Real path of the nearest existing ancestor + the not-yet-existing rest (symlinks resolved).
  let existing = p;
  const rest: string[] = [];
  while (!existsSync(existing)) {
    const up = dirname(existing);
    if (up === existing) break;
    rest.unshift(basename(existing));
    existing = up;
  }
  return join(realpathSync(existing), ...rest);
}

/** Folders the stdio server may read/write: the launch directory, the Paperbid data dir, and any
 * listed in PAPERBID_MCP_FILE_ROOTS (separated by the OS path delimiter). The launch directory only
 * counts when it is a project-like folder: MCP clients often start servers in `/` (Claude Desktop on
 * macOS) or in the home folder, and either would let a prompt-injected model reach every .json file
 * the user owns (app configs, other projects' package.json). */
export function fileRoots(env: Record<string, string | undefined> = process.env, cwd: string = /*turbopackIgnore: true*/ process.cwd(), home: string = homedir()): string[] {
  const extra = (env.PAPERBID_MCP_FILE_ROOTS ?? "").split(delimiter).map((x) => x.trim()).filter(Boolean);
  const roots = [...(isBroadFolder(cwd, home) ? [] : [cwd]), dataDir(), ...extra].map((r) => resolvePath(r));
  return [...new Set(roots.map((r) => (existsSync(r) ? realpathSync(r) : r)))];
}

/** The filesystem root, the home folder, or a folder above it (too broad to be a launch-folder root). */
export function isBroadFolder(dir: string, home: string = homedir()): boolean {
  const real = (p: string) => (existsSync(p) ? realpathSync(p) : resolvePath(p));
  const d = real(dir);
  const h = real(home);
  return d === dirname(d) || d === h || h.startsWith(d.endsWith(sep) ? d : d + sep);
}

/** Validate a tool `path`. Only .json files inside fileRoots() (after resolving symlinks). Model
 * input can come from workspace text (ad copy, imported workspaces), so paths are never trusted. */
export function safeFilePath(p: string, ctx: ToolContext): string {
  if (!ctx.allowFileAccess) throw new OpError("forbidden", "File paths are only available on the local stdio server (`paperbid mcp`). Over HTTP use GET /api/v1/workspaces/{id}.", 403, "path");
  if (typeof p !== "string" || !p.trim() || p.includes("\0")) throw new OpError("invalid_parameter", "Invalid parameter: path is required.", 400, "path");
  if (!/\.json$/i.test(p)) throw new OpError("invalid_parameter", "Invalid parameter: path must be a .json file, e.g. ./my-workspace.paperbid.json.", 400, "path");
  const abs = resolvePath(/*turbopackIgnore: true*/ process.cwd(), p);
  const real = realish(abs);
  const roots = fileRoots();
  if (!roots.some((r) => real === r || real.startsWith(r.endsWith(sep) ? r : r + sep)))
    throw new OpError("forbidden", `path must be inside ${roots.join(" or ")}. Set PAPERBID_MCP_FILE_ROOTS to allow other folders.`, 403, "path");
  return real;
}

/** A file that already holds a Paperbid export (safe to replace). */
function isPaperbidExportFile(p: string): boolean {
  try {
    if (statSync(p).size > MAX_IMPORT_FILE) return false;
    const v = JSON.parse(readFileSync(p, "utf8")) as { paperbid?: unknown; schemaVersion?: unknown } | null;
    return !!v && typeof v === "object" && (v.paperbid === "workspace" || (typeof v.schemaVersion === "number" && v.schemaVersion >= 1));
  } catch {
    return false;
  }
}

/** Read an export file without ever echoing its content (no JSON.parse error text). */
function readExportFile(p: string): unknown {
  let st;
  try {
    st = statSync(p);
  } catch {
    throw new OpError("not_found", `No file at ${p}.`, 404, "path");
  }
  if (!st.isFile()) throw new OpError("invalid_parameter", "Invalid parameter: path is not a file.", 400, "path");
  if (st.size > MAX_IMPORT_FILE) throw new OpError("payload_too_large", "That file is too large to be a Paperbid export.", 413, "path");
  try {
    return JSON.parse(readFileSync(p, "utf8")) as unknown;
  } catch {
    throw new OpError("invalid_state", "Not a Paperbid export (invalid JSON).", 400, "path");
  }
}

function summary(id?: string) {
  const s = runQuery<{
    id: string;
    name: string;
    now: string;
    accounts: Array<{ id: string; platform: string; name: string; status: string; balance: number; amountSpent: number; spendCap: number | null }>;
    unread: number;
    settings: unknown;
  }>("workspace.summary", {}, { workspaceId: id });
  return s;
}

const commandNames = () => catalog().filter((e) => e.kind === "command").map((e) => e.name);
const queryNames = () => catalog().filter((e) => e.kind === "query").map((e) => e.name);

export function coreTools(): ToolDef[] {
  const cmdNames = commandNames();
  const qNames = queryNames();
  return [
    defineTool({
      name: "workspace_summary",
      title: "Workspace summary",
      description:
        "Start here. Shows the current Paperbid workspace: simulated clock, ad accounts (Meta Ads (simulated) / Google Ads (simulated)) with paper-money balances and amount spent, unread notifications and settings. Paperbid is a paper-trading simulator: nothing here spends real money.",
      schema: z.object({ workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const s = summary(a.workspaceId);
        const unread = getNotifications({ workspaceId: a.workspaceId, unreadOnly: true, limit: 5 }).map((n) => ({ at: n.at, platform: n.platform, severity: n.severity, title: n.title }));
        return {
          ...s,
          latestUnread: unread,
          catalog: { commands: cmdNames.length, queries: qNames.length },
          nextSteps: s.accounts.length
            ? "Use catalog to find commands (e.g. search 'campaign'), run_command to make changes, advance_time to let delivery happen, run_query to read reporting."
            : "No ad accounts yet. Use catalog with search 'brand' and 'account' to add a brand and create an ad account (account.create).",
        };
      },
    }),
    defineTool({
      name: "catalog",
      title: "Search commands and queries",
      description:
        "Discover what the simulator can do. Every action a learner can take in the simulated Meta Ads Manager or Google Ads UI is an engine command (e.g. meta.campaign.create, google.keyword.add); every report is a query (e.g. meta.insights). Pass `search` to filter (words match names and descriptions), or `name` to get the full JSON Schema for one command/query before calling run_command or run_query.",
      schema: z.object({
        search: z.string().optional().describe("Words to match, e.g. 'campaign budget' or 'keyword'."),
        name: z.string().optional().describe("Exact command/query name to describe with its full input schema."),
        kind: z.enum(["command", "query"]).optional(),
        system: z.string().optional().describe("workspace, market, chaos, meta, google, scenarios"),
        limit: z.number().int().positive().max(500).default(60),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        if (a.name) {
          const e = describeCatalogEntry(a.name);
          if (!e) return { ok: false, error: { code: "not_found", message: `No command or query named ${a.name}.`, suggestions: suggestNames(a.name) } };
          return e;
        }
        const all = searchCatalog({ search: a.search, kind: a.kind, system: a.system });
        return {
          total: all.length,
          entries: all.slice(0, a.limit).map((e) => ({ kind: e.kind, name: e.name, system: e.system, description: e.description })),
          hint: "Call catalog with {name} for the input schema of one entry.",
        };
      },
    }),
    defineTool({
      name: "run_command",
      title: "Run a command",
      description:
        "Make a change in the simulated ad platforms: create/edit campaigns, ad sets, ads, keywords, budgets, accounts and more. `type` is a command name from the catalog; `payload` must match that command's input schema (use catalog {name} to see it). Rejections come back exactly like the real platform's error (e.g. '(#100) Invalid parameter' or 'BUDGET_ERROR'), with the field at fault. Unknown payload fields are rejected (check the schema with catalog {name}). If the error has transient:true (simulated platform hiccup), retry the same command unchanged after error.retryAfterSeconds; any other error means the payload or account state must change first.",
      schema: z.object({
        type: z.enum(cmdNames.length ? (cmdNames as [string, ...string[]]) : ["workspace.rename"]).describe("Command name, e.g. account.create"),
        payload: z.record(z.string(), z.unknown()).default({}).describe("Command payload (see catalog)."),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const r = runCommand({ type: a.type, payload: a.payload }, { actor: "mcp", workspaceId: a.workspaceId });
        const seq = r.state.log.at(-1)?.seq;
        if (!r.ok) return { ok: false, error: r.error, now: r.state.now, seq, retry: r.error?.transient ? `transient:true means retry: run the same command again unchanged${r.error.retryAfterSeconds ? ` after about ${r.error.retryAfterSeconds}s` : ""}.` : undefined };
        return { ok: true, data: r.data ?? null, now: r.state.now, workspaceId: r.state.id, seq };
      },
    }),
    defineTool({
      name: "run_batch",
      title: "Run several commands",
      description: `Run up to ${MAX_BATCH} commands in order (e.g. build a whole campaign: campaign, ad sets, ads). With atomic=true it is all-or-nothing: the first rejection stops the batch and nothing is saved. Payloads cannot reference ids created earlier in the same batch; when you need a new id, run the creating command first. A result whose error has transient:true can be retried unchanged (after error.retryAfterSeconds); other errors need a changed payload.`,
      schema: z.object({
        commands: z.array(z.object({ type: z.string(), payload: z.record(z.string(), z.unknown()).default({}) })).min(1).max(MAX_BATCH),
        atomic: z.boolean().default(false),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const r = runBatch(a.commands, { atomic: a.atomic, actor: "mcp", workspaceId: a.workspaceId });
        return { ok: r.ok, atomic: r.atomic, committed: r.committed, applied: r.applied, failed: r.failed, results: r.results, now: r.state.now };
      },
    }),
    defineTool({
      name: "run_query",
      title: "Run a query",
      description:
        "Read data without changing anything: reporting (insights, search terms), entity lists, recommendations, diagnostics. `name` is a query from the catalog; `params` must match its input schema. Note that reporting has realistic delays and attribution lag, so very recent hours may not be complete yet.",
      schema: z.object({
        name: z.enum(qNames.length ? (qNames as [string, ...string[]]) : ["workspace.summary"]).describe("Query name, e.g. workspace.summary"),
        params: z.record(z.string(), z.unknown()).default({}),
        workspaceId,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        return runQuery(a.name, a.params, { workspaceId: a.workspaceId });
      },
    }),
    defineTool({
      name: "advance_time",
      title: "Fast-forward the clock",
      description:
        "Move the simulated clock forward so ads deliver, learning phases progress, budgets pace, billing runs and reports fill in. Accepts hours (e.g. 6) or a duration like '6h', '1d', '1w', '2d12h' (max 120 days). Returns the new time, spend per account and the notifications raised meanwhile (rejections, learning limited, payment issues...).",
      schema: z.object({
        duration: z.union([z.string(), z.number().int().positive()]).default("1d").describe("Hours or '6h' / '1d' / '1w'."),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      handler(a) {
        const before = summary(a.workspaceId).accounts;
        const r = advanceTime(a.duration, { workspaceId: a.workspaceId });
        const spentBefore = new Map(before.map((x) => [x.id, x.amountSpent]));
        return {
          from: r.from,
          to: r.to,
          advanced: formatHours(r.hours),
          accounts: Object.values(r.state.accounts).map((x) => ({
            id: x.id,
            platform: x.platform,
            name: x.name,
            status: x.status,
            spentInPeriod: Math.round((x.amountSpent - (spentBefore.get(x.id) ?? 0)) * 100) / 100,
            balance: Math.round(x.balance * 100) / 100,
          })),
          notifications: r.notifications.slice(0, 25).map((n) => ({ at: n.at, platform: n.platform, severity: n.severity, title: n.title, body: n.body })),
          moreNotifications: Math.max(0, r.notifications.length - 25),
        };
      },
    }),
    defineTool({
      name: "notifications",
      title: "Notifications",
      description: "Platform notifications (ad rejected, learning limited, payment failed, budget reached...), newest first. Set markRead to clear the unread badge.",
      schema: z.object({
        unreadOnly: z.boolean().default(false),
        platform: z.enum(["meta", "google", "system"]).optional(),
        limit: z.number().int().positive().max(300).default(30),
        markRead: z.boolean().default(false),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
      handler(a) {
        const list = getNotifications({ workspaceId: a.workspaceId, unreadOnly: a.unreadOnly, platform: a.platform, limit: a.limit });
        if (a.markRead && list.length) runCommand({ type: "notifications.markRead", payload: { ids: list.map((n) => n.id) } }, { actor: "mcp", workspaceId: a.workspaceId });
        return { notifications: list };
      },
    }),
    defineTool({
      name: "activity",
      title: "Activity history",
      description: "Change history (every command anyone ran: UI, API, CLI, MCP), newest first, including rejected attempts and their errors.",
      schema: z.object({
        limit: z.number().int().positive().max(1000).default(50),
        platform: z.enum(["meta", "google"]).optional(),
        failedOnly: z.boolean().default(false),
        workspaceId,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const rows = runQuery<Array<{ ok: boolean }>>("workspace.activity", { limit: a.failedOnly ? 1000 : a.limit, platform: a.platform }, { workspaceId: a.workspaceId });
        return { entries: (a.failedOnly ? rows.filter((r) => !r.ok) : rows).slice(0, a.limit) };
      },
    }),
    defineTool({
      name: "list_workspaces",
      title: "List workspaces",
      description: "List simulator workspaces (independent sandboxes, each with its own clock, accounts and seed). The current one is marked.",
      schema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler() {
        return { current: currentWorkspaceId(), workspaces: listWorkspaces() };
      },
    }),
    defineTool({
      name: "switch_workspace",
      title: "Switch workspace",
      description: "Make another workspace current. This also switches what the Paperbid web app, REST API and CLI show.",
      schema: z.object({ id: z.string() }),
      annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
      handler(a) {
        const s = switchWorkspace(a.id);
        return { current: s.id, name: s.name, now: s.now };
      },
    }),
    defineTool({
      name: "create_workspace",
      title: "Create workspace",
      description: "Create a fresh workspace (and make it current). Same seed + same commands = same simulated world, so pass a seed to reproduce a run.",
      schema: z.object({
        name: z.string().min(1).max(100).optional(),
        seed: z.number().int().positive().optional(),
        start: z.string().optional().describe("Sim start time, ISO 8601, e.g. 2026-12-01T09:00:00Z"),
        activate: z.boolean().default(true),
      }),
      annotations: { readOnlyHint: false, openWorldHint: false },
      handler(a) {
        const s = createNewWorkspace({ name: a.name, seed: a.seed, start: a.start, activate: a.activate });
        return { id: s.id, name: s.name, seed: s.seed, now: s.now, current: a.activate };
      },
    }),
    defineTool({
      name: "export_workspace",
      title: "Export workspace",
      description:
        "Export a workspace as a portable JSON envelope {paperbid:'workspace', exportedAt, state} (the same file `paperbid export` and GET /api/v1/workspaces/{id} produce). With `path` (local stdio server only) it is written to disk: the path must end in .json and sit inside the folder the server was started in or the Paperbid data folder (or PAPERBID_MCP_FILE_ROOTS); an existing file is only replaced if it is already a Paperbid export. Without a path, small workspaces are returned inline.",
      schema: z.object({
        workspaceId,
        path: z.string().optional().describe("File to write, e.g. ./my-workspace.paperbid.json"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      handler(a, ctx) {
        const env = exportWorkspace({ workspaceId: a.workspaceId });
        const text = JSON.stringify(env, null, 2);
        if (a.path) {
          const p = safeFilePath(a.path, ctx);
          if (existsSync(p)) {
            if (!statSync(p).isFile()) throw new OpError("invalid_parameter", "Invalid parameter: path is a folder.", 400, "path");
            if (!isPaperbidExportFile(p))
              throw new OpError("conflict", `${p} exists and is not a Paperbid export, so it won't be replaced. Pick another file name.`, 409, "path");
          }
          mkdirSync(dirname(p), { recursive: true });
          writeFileSync(p, text);
          return { ok: true, path: p, bytes: Buffer.byteLength(text), workspaceId: env.state.id };
        }
        if (text.length > MAX_INLINE_EXPORT)
          return {
            ok: false,
            error: {
              code: "too_large",
              message: `This workspace export is ${Math.round(text.length / 1024)} KB, too large to return inline. Pass a path (stdio server) or use \`paperbid export\` / GET /api/v1/workspaces/${env.state.id}.`,
            },
          };
        return env;
      },
    }),
    defineTool({
      name: "import_workspace",
      title: "Import workspace",
      description:
        "Import a workspace export (envelope or bare state) from `path` (local stdio server only; a .json file inside the launch folder or the Paperbid data folder) or inline `data`. If a workspace with the same id exists, the import gets a fresh id and an '(imported)' name, so nothing is replaced unless overwrite is true.",
      schema: z.object({
        path: z.string().optional(),
        data: z.record(z.string(), z.unknown()).optional().describe("Export JSON (envelope or bare state)."),
        newId: z.string().optional(),
        overwrite: z.boolean().default(false).describe("Replace an existing workspace with the same id."),
        activate: z.boolean().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      handler(a, ctx) {
        if (!a.path && !a.data) throw new OpError("invalid_parameter", "Pass either path or data.", 400, "path");
        const input = a.path ? readExportFile(safeFilePath(a.path, ctx)) : a.data;
        const originalId = ((input as { state?: { id?: unknown }; id?: unknown } | null)?.state?.id ?? (input as { id?: unknown } | null)?.id) as unknown;
        const s = importWorkspace(input, { newId: a.newId, activate: a.activate, onConflict: a.overwrite ? "overwrite" : "rename" });
        return { ok: true, id: s.id, name: s.name, now: s.now, ...(typeof originalId === "string" && originalId !== s.id && !a.newId ? { renamedFrom: originalId } : {}) };
      },
    }),
  ];
}
