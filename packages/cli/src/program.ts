// The `paperbid` CLI. Every subcommand works on the same ~/.paperbid workspace as the local web
// app, REST API and MCP server. Human-friendly tables by default; --json for scripts.

import { readFileSync, writeFileSync } from "node:fs";
import { Command, CommanderError, Option } from "commander";
import { catalog, type AdAccount, type LogEntry, type Notification, type SimError } from "@paperbid/engine";
import {
  accessConfigFromEnv,
  advanceTime,
  assertSafeBind,
  buildOpenApi,
  createNewWorkspace,
  dataDir,
  describeCatalogEntry,
  exportWorkspace,
  formatHours,
  getNotifications,
  getState,
  importWorkspace,
  isLoopbackBindHost,
  listWorkspaces,
  removeWorkspace,
  runCommand,
  runQuery,
  searchCatalog,
  suggestNames,
  switchWorkspace,
  toErrorInfo,
} from "@paperbid/store";
import { buildPayload, CliError, parseAdvanceArg, parsePort, parsePositiveInt } from "./args.ts";
import { autoTable, cell, clean, colorsEnabled, kv, money, palette, pretty, safeJson, severityColor, simTime, statusColor, table, type Out, type Palette } from "./format.ts";
import { planServe, runServe } from "./serve.ts";

export const CLI_VERSION = "0.1.0";

export interface CliIO {
  stdout: Out;
  stderr: Out;
  env: Record<string, string | undefined>;
  /** Text piped on stdin (only read when a command asks for "-"). */
  readStdin(): string;
  /** Probe the local web server (status). Injected for tests. */
  probe?(url: string): Promise<boolean>;
}

export const defaultIO = (): CliIO => ({
  stdout: { write: (s) => void process.stdout.write(s), isTTY: !!process.stdout.isTTY },
  stderr: { write: (s) => void process.stderr.write(s), isTTY: !!process.stderr.isTTY },
  env: process.env,
  readStdin: () => readFileSync(0, "utf8"),
  probe: async (url) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(600) });
      return r.ok;
    } catch {
      return false;
    }
  },
});

interface GlobalOpts {
  json?: boolean;
  workspace?: string;
  dataDir?: string;
  color?: boolean;
}

interface Summary {
  id: string;
  name: string;
  now: string;
  startedAt: string;
  accounts: AdAccount[];
  unread: number;
  settings: { chaosLevel: number; reportingDelay: boolean; coaching: boolean };
}

const CHAOS = ["off", "realistic", "rough day", "chaos"];

export function buildProgram(io: CliIO): Command {
  const program = new Command();
  let p: Palette = palette(false);
  let g: GlobalOpts = {};
  const out = (s: string) => io.stdout.write(s);
  const err = (s: string) => io.stderr.write(s);
  const emit = (data: unknown, human: () => string) => out(g.json ? safeJson(JSON.stringify(data, null, 2)) + "\n" : human());
  const ws = () => (g.workspace ? { workspaceId: g.workspace } : {});
  const fail = (e: SimError, extra?: string): never => {
    if (g.json) out(safeJson(JSON.stringify({ ok: false, error: e }, null, 2)) + "\n");
    else {
      const showTitle = e.title && !e.message.toLowerCase().startsWith(e.title.toLowerCase());
      err(`${p.red("Error")}${showTitle ? ` ${p.bold(clean(e.title))}` : ""}: ${clean(e.message)}${e.field ? p.dim(` [field: ${clean(e.field)}]`) : ""}${e.platformCode !== undefined ? p.dim(` (code ${clean(e.platformCode)})`) : ""}\n`);
      if (e.transient) err(p.yellow("This looks like a temporary platform error. Retrying usually works.\n"));
      if (extra) err(clean(extra, { multiline: true }));
    }
    throw new CliError("", e.transient ? 75 : 1);
  };

  program
    .name("paperbid")
    .description("Paper-trading simulator for paid media: simulated Meta Ads + Google Ads accounts with paper money.\nShares ~/.paperbid with the local web app, REST API and MCP server.")
    .version(CLI_VERSION, "-v, --version")
    .option("--json", "machine-readable JSON output")
    .option("-w, --workspace <id>", "target a workspace (default: the current one)")
    .option("--data-dir <dir>", "data directory (default: $PAPERBID_DATA_DIR or ~/.paperbid)")
    .option("--no-color", "disable colors")
    .showSuggestionAfterError(true)
    .configureOutput({ writeOut: out, writeErr: err })
    .exitOverride()
    .hook("preAction", (_this, action) => {
      g = action.optsWithGlobals<GlobalOpts>();
      if (g.dataDir) process.env.PAPERBID_DATA_DIR = g.dataDir;
      p = palette(g.color !== false && !g.json && colorsEnabled(io.stdout.isTTY, io.env));
    });

  program.addHelpText(
    "after",
    `
Examples:
  $ paperbid serve                          start the web app in local mode (http://localhost:4100)
  $ paperbid status                         clock, accounts, balances
  $ paperbid catalog --search campaign      find commands
  $ paperbid run brand.addFictional templateId=northloop
  $ paperbid run account.create platform=meta name="My shop" brandId=northloop
  $ paperbid advance 1d                     fast-forward one simulated day
  $ paperbid query workspace.activity limit=5
  $ paperbid mcp                            MCP server for Claude Code / Claude Desktop
`,
  );

  // ------------------------------------------------------------------ serve
  program
    .command("serve")
    .description("start the Paperbid web app in local mode (UI + REST API + OpenAPI + HTTP MCP endpoint)")
    .addOption(new Option("-p, --port <port>", "port").default(4100).argParser(parsePort))
    .option("-H, --host <host>", "interface to bind; anything but 127.0.0.1/localhost/::1 requires PAPERBID_API_TOKEN", "127.0.0.1")
    .option("--dev", "run the Next.js dev server (hot reload, dev overlay) instead of the production build")
    .option("--prod", "force a fresh production build before starting")
    .option("--dry-run", "print what would run")
    .action(async (o: { port: number; host: string; dev?: boolean; prod?: boolean; dryRun?: boolean }) => {
      try {
        assertSafeBind(o.host, io.env);
      } catch (e) {
        throw new CliError((e as Error).message);
      }
      let plan;
      try {
        plan = planServe({ port: o.port, host: o.host, dev: o.dev, rebuild: o.prod });
      } catch (e) {
        throw new CliError((e as Error).message);
      }
      if (o.dryRun) return emit(plan, () => pretty(plan));
      const cfg = accessConfigFromEnv(io.env);
      const loopback = isLoopbackBindHost(o.host);
      const shownHost = loopback ? (o.host.includes(":") ? `[${o.host.replace(/^\[|\]$/g, "")}]` : o.host) : "localhost";
      const base = `http://${shownHost}:${o.port}`;
      const rows: Array<[string, string]> = [
        ["Web app", cfg.token ? `${base}/api/v1/session?token=${encodeURIComponent(cfg.token)}` : base],
        ["REST API", `${base}/api/v1`],
        ["OpenAPI", `${base}/api/v1/openapi.json`],
        ["MCP (HTTP)", `${base}/api/mcp`],
        ["Meta compat", `${base}/api/compat/meta/v27.0`],
        ["Google compat", `${base}/api/compat/google/v26`],
        ["OAuth", `${base}/api/oauth/authorize (token: ${base}/api/oauth/token)`],
        ["Data", dataDir()],
      ];
      if (cfg.token) rows.push(["Auth", "PAPERBID_API_TOKEN is set: open the Web app link above once to sign the browser in; tools send Authorization: Bearer <token>."]);
      if (plan.mode === "dev") rows.push(["Mode", p.yellow("development server (--dev): dev overlay and source maps are exposed on this port")]);
      err(kv(rows, p) + p.dim("Ctrl+C to stop.\n"));
      if (!loopback && !cfg.hosts.length)
        err(p.yellow(`Note: only loopback Host names are accepted. Add the name other devices use (e.g. this machine's LAN IP) to PAPERBID_ALLOWED_HOSTS.\n`));
      const code = await runServe(plan, (s) => err(s + "\n"));
      if (code !== 0) throw new CliError(`web app exited with code ${code}`, code);
    });

  // ------------------------------------------------------------------ status
  program
    .command("status")
    .description("current workspace: sim clock, ad accounts, paper-money balances, notifications")
    .option("--port <port>", "web app port to probe", "4100")
    .action(async (o: { port: string }) => {
      const s = runQuery<Summary>("workspace.summary", {}, ws());
      const serverUp = io.probe ? await io.probe(`http://127.0.0.1:${o.port}/api/v1/health`) : false;
      const data = { ...s, dataDir: dataDir(), server: { url: `http://localhost:${o.port}`, running: serverUp } };
      emit(data, () => {
        let t = `${p.bold(clean(s.name))} ${p.dim(`(${clean(s.id)})`)}\n`;
        t += kv(
          [
            ["Sim clock", `${simTime(s.now)} ${p.dim(`(started ${simTime(s.startedAt)})`)}`],
            ["Accounts", String(s.accounts.length)],
            ["Notifications", s.unread ? p.yellow(`${s.unread} unread`) : "none unread"],
            ["Chaos", CHAOS[s.settings.chaosLevel] ?? String(s.settings.chaosLevel)],
            ["Web app", serverUp ? p.green(`running at http://localhost:${o.port}`) : p.dim("not running (paperbid serve)")],
            ["Data", dataDir()],
          ],
          p,
        );
        if (s.accounts.length) t += "\n" + accountsTable(s.accounts, p);
        else t += p.dim("\nNo ad accounts yet. Try: paperbid catalog --search account\n");
        return t;
      });
    });

  // ------------------------------------------------------------------ accounts
  program
    .command("accounts")
    .description("list simulated ad accounts with balances and spend")
    .addOption(new Option("--platform <platform>").choices(["meta", "google"]))
    .action((o: { platform?: string }) => {
      const s = runQuery<Summary>("workspace.summary", {}, ws());
      const list = s.accounts.filter((a) => !o.platform || a.platform === o.platform);
      emit(list, () => (list.length ? accountsTable(list, p) : p.dim("No ad accounts.\n")));
    });

  // ------------------------------------------------------------------ run
  program
    .command("run")
    .description("run an engine command, e.g. `paperbid run account.addFunds accountId=act_123 amount=500`")
    .argument("<type>", "command type (see `paperbid catalog --kind command`)")
    .argument("[fields...]", "payload as key=value (typed by the command schema), key:=<json>, a.b=nested, list=a,b")
    .option("--payload <json>", "payload as a JSON object (use - to read stdin)")
    .option("-f, --file <path>", "payload from a JSON file")
    .action((type: string, fields: string[], o: { payload?: string; file?: string }) => {
      const entry = describeCatalogEntry(type);
      if (!entry || entry.kind !== "command") {
        const sug = suggestNames(type, "command");
        fail({ code: "unknown_command", message: `Unknown command: ${type}` }, sug.length ? `Did you mean: ${sug.join(", ")}?\n` : "List commands with: paperbid catalog --kind command\n");
      }
      const payload = buildPayload({ pairs: fields, json: o.payload, file: o.file, schema: entry!.inputSchema, stdin: o.payload === "-" ? io.readStdin() : undefined });
      const r = runCommand({ type, payload }, { ...ws(), actor: "cli" });
      if (!r.ok) fail(r.error!, `Payload sent: ${JSON.stringify(payload)}\nSchema: paperbid catalog ${type}\n`);
      emit({ ok: true, data: r.data ?? null, now: r.state.now, seq: r.state.log.at(-1)?.seq }, () => {
        let t = `${p.green("ok")} ${clean(type)}${p.dim(` (#${r.state.log.at(-1)?.seq})`)}\n`;
        if (r.data !== undefined && r.data !== null) t += humanValue(r.data, p);
        return t;
      });
    });

  // ------------------------------------------------------------------ query
  program
    .command("query")
    .description("run a read-only engine query, e.g. `paperbid query workspace.activity limit=10`")
    .argument("<name>", "query name (see `paperbid catalog --kind query`)")
    .argument("[params...]", "params as key=value / key:=<json>")
    .option("--params <json>", "params as a JSON object")
    .action((name: string, params: string[], o: { params?: string }) => {
      const entry = describeCatalogEntry(name);
      if (!entry || entry.kind !== "query") {
        const sug = suggestNames(name, "query");
        fail({ code: "unknown_query", message: `Unknown query: ${name}` }, sug.length ? `Did you mean: ${sug.join(", ")}?\n` : "List queries with: paperbid catalog --kind query\n");
      }
      const payload = buildPayload({ pairs: params, json: o.params, schema: entry!.inputSchema });
      const data = runQuery(name, payload, ws());
      emit(data, () => humanValue(data, p));
    });

  // ------------------------------------------------------------------ scenario
  // Shortcuts for the scenario.* commands and queries (same as `paperbid run scenario.start scenarioId=...`).
  const scCmd = program.command("scenario").alias("scenarios").description("guided scenarios: list, start, hint, submit, grade");
  const scRun = (type: string, payload: Record<string, unknown> = {}) => {
    const r = runCommand({ type, payload }, { ...ws(), actor: "cli" });
    if (!r.ok) fail(r.error!);
    emit({ ok: true, data: r.data ?? null, now: r.state.now }, () => `${p.green("ok")} ${clean(type)}\n${r.data !== undefined && r.data !== null ? humanValue(r.data, p) : ""}`);
  };
  scCmd
    .command("ls")
    .alias("list")
    .description("scenario library (filter by platform, difficulty or text)")
    .addOption(new Option("--platform <platform>").choices(["meta", "google"]))
    .addOption(new Option("--difficulty <level>").choices(["beginner", "intermediate", "advanced"]))
    .option("-q, --query <text>", "search titles, skills and summaries")
    .action((o: { platform?: string; difficulty?: string; query?: string }) => {
      const list = runQuery<Array<{ id: string; title: string; platforms: string[]; difficulty: string; timeLimitDays: number }>>("scenario.catalog", { ...(o.platform ? { platform: o.platform } : {}), ...(o.difficulty ? { difficulty: o.difficulty } : {}), ...(o.query ? { q: o.query } : {}) }, ws());
      emit(list, () => (list.length ? autoTable(list.map((s) => ({ id: s.id, title: s.title, platforms: s.platforms.join(", "), difficulty: s.difficulty, days: s.timeLimitDays })), p) : p.dim("No scenarios match.\n")));
    });
  scCmd
    .command("show")
    .alias("get")
    .description("a scenario's brief, goals and rubric")
    .argument("<id>", "scenario id (see `paperbid scenario ls`)")
    .action((id: string) => {
      const data = runQuery("scenario.get", { scenarioId: id }, ws());
      emit(data, () => humanValue(data, p));
    });
  scCmd
    .command("start")
    .description("build the scenario's world in the current workspace (use an empty workspace, or --force)")
    .argument("<id>", "scenario id (see `paperbid scenario ls`)")
    .option("--seed <n>", "world seed override", parsePositiveInt)
    .option("--force", "replace everything in the current workspace")
    .action((id: string, o: { seed?: number; force?: boolean }) => scRun("scenario.start", { scenarioId: id, ...(o.seed !== undefined ? { seed: o.seed } : {}), ...(o.force ? { force: true } : {}) }));
  scCmd
    .command("status")
    .description("the running scenario: goals so far, time left, hints used")
    .action(() => {
      const data = runQuery("scenario.status", {}, ws());
      emit(data, () => humanValue(data, p));
    });
  scCmd.command("hint").description("reveal the next hint (some cost points)").action(() => scRun("scenario.hint"));
  scCmd.command("submit").description("submit the scenario for grading now").action(() => scRun("scenario.submit"));
  scCmd.command("abandon").description("stop the scenario without a grade").action(() => scRun("scenario.abandon"));
  scCmd
    .command("grade")
    .description("the grade report of the submitted scenario")
    .action(() => {
      const data = runQuery("scenario.grade", {}, ws());
      emit(data, () => humanValue(data, p));
    });

  // ------------------------------------------------------------------ advance
  program
    .command("advance")
    .description("fast-forward the sim clock: hours or 6h / 1d / 1w / 2d12h (default 1d)")
    .argument("[duration]", "how long", "1d")
    .action((d: string) => {
      const hours = parseAdvanceArg(d);
      const before = new Map(Object.values(getState(ws()).accounts).map((a) => [a.id, a.amountSpent]));
      const r = advanceTime(hours, ws());
      const accounts = Object.values(r.state.accounts).map((a) => ({ ...a, spentInPeriod: a.amountSpent - (before.get(a.id) ?? 0) }));
      emit({ from: r.from, to: r.to, hours: r.hours, accounts, notifications: r.notifications }, () => {
        let t = `${p.bold("Advanced")} ${formatHours(r.hours)}: ${simTime(r.from)} ${p.dim("->")} ${p.bold(simTime(r.to))}\n`;
        if (accounts.length)
          t +=
            "\n" +
            table(
              accounts,
              [
                { header: "Account", get: (a) => `${clean(a.name)} ${p.dim(clean(a.id))}` },
                { header: "Platform", get: (a) => clean(a.platform) },
                { header: "Status", get: (a) => statusColor(a.status, p) },
                { header: "Spent (period)", get: (a) => money(a.spentInPeriod), align: "right" },
                { header: "Balance", get: (a) => money(a.balance), align: "right" },
              ],
              p,
            );
        if (r.notifications.length) t += "\n" + notificationsText(r.notifications.slice(0, 15), p) + (r.notifications.length > 15 ? p.dim(`...and ${r.notifications.length - 15} more (paperbid notifications)\n`) : "");
        return t;
      });
    });

  // ------------------------------------------------------------------ catalog
  program
    .command("catalog")
    .description("list engine commands and queries, or describe one with its fields")
    .argument("[name]", "describe one command/query")
    .option("-s, --search <words>", "filter by words in name/description")
    .addOption(new Option("-k, --kind <kind>").choices(["command", "query"]))
    .option("--system <system>", "workspace, market, chaos, meta, google, scenarios")
    .action((name: string | undefined, o: { search?: string; kind?: "command" | "query"; system?: string }) => {
      if (name) {
        const e = describeCatalogEntry(name);
        if (!e) {
          const sug = suggestNames(name);
          fail({ code: "not_found", message: `No command or query named ${name}.` }, sug.length ? `Did you mean: ${sug.join(", ")}?\n` : "");
        }
        return emit(e, () => describeText(e!.kind, e!.name, e!.description, e!.inputSchema, p));
      }
      const list = searchCatalog({ search: o.search, kind: o.kind, system: o.system });
      emit(list, () =>
        list.length
          ? table(
              list,
              [
                { header: "Kind", get: (e) => (e.kind === "command" ? p.cyan("command") : p.green("query")) },
                { header: "Name", get: (e) => p.bold(clean(e.name)) },
                { header: "Description", get: (e) => truncate(clean(e.description), 90) },
              ],
              p,
            ) + p.dim(`${list.length} of ${catalog().length}. Details: paperbid catalog <name>\n`)
          : p.dim("Nothing matches.\n"),
      );
    });

  // ------------------------------------------------------------------ workspaces
  const wsCmd = program.command("workspaces").alias("ws").description("manage workspaces (independent sandboxes)");
  const listWs = () => {
    const list = listWorkspaces();
    emit(list, () =>
      list.length
        ? table(
            list,
            [
              { header: "", get: (w) => (w.current ? p.green("*") : " ") },
              { header: "Id", get: (w) => clean(w.id) },
              { header: "Name", get: (w) => p.bold(clean(w.name)) },
              { header: "Sim clock", get: (w) => simTime(w.now) },
              { header: "Accounts", get: (w) => String(w.accounts), align: "right" },
              { header: "Seed", get: (w) => String(w.seed), align: "right" },
            ],
            p,
          )
        : p.dim("No workspaces yet. Create one: paperbid workspaces new \"My sandbox\"\n"),
    );
  };
  wsCmd.action(listWs);
  wsCmd.command("ls").alias("list").description("list workspaces (* = current)").action(listWs);
  wsCmd
    .command("new")
    .alias("create")
    .description("create a workspace and make it current")
    .argument("[name]", "workspace name")
    .option("--seed <n>", "random seed (same seed + same commands = same world)", parsePositiveInt)
    .option("--start <iso>", "sim start time, e.g. 2026-12-01T09:00:00Z")
    .option("--id <id>", "explicit id")
    .option("--no-activate", "do not switch to it")
    .action((name: string | undefined, o: { seed?: number; start?: string; id?: string; activate: boolean }) => {
      const s = createNewWorkspace({ name, seed: o.seed, start: o.start, id: o.id, activate: o.activate });
      emit({ id: s.id, name: s.name, seed: s.seed, now: s.now, current: o.activate }, () => `${p.green("Created")} ${p.bold(clean(s.name))} ${p.dim(`(${clean(s.id)}, seed ${s.seed})`)}${o.activate ? " and switched to it" : ""}\n`);
    });
  wsCmd
    .command("use")
    .alias("switch")
    .description("switch the current workspace (the web app follows)")
    .argument("<id>")
    .action((id: string) => {
      const s = switchWorkspace(id);
      emit({ current: s.id, name: s.name }, () => `Now using ${p.bold(clean(s.name))} ${p.dim(`(${clean(s.id)})`)}\n`);
    });
  wsCmd
    .command("rm")
    .alias("delete")
    .description("delete a workspace (permanent)")
    .argument("<id>")
    .option("-y, --yes", "confirm deletion")
    .action((id: string, o: { yes?: boolean }) => {
      if (!o.yes) throw new CliError(`This permanently deletes workspace ${id}. Re-run with --yes to confirm (tip: paperbid export first).`);
      const r = removeWorkspace(id);
      emit(r, () => `${p.red("Deleted")} ${clean(id)}${r.current ? p.dim(`. Current workspace: ${clean(r.current)}`) : p.dim(". No workspaces left; a new one is created on next use.")}\n`);
    });

  // ------------------------------------------------------------------ export / import
  program
    .command("export")
    .description("export the workspace as JSON (to a file, or stdout)")
    .argument("[file]", "output file (default: stdout)")
    .action((file: string | undefined) => {
      const env = exportWorkspace(ws());
      const text = JSON.stringify(env, null, 2) + "\n";
      if (!file || file === "-") return out(text);
      writeFileSync(file, text);
      emit({ ok: true, path: file, bytes: Buffer.byteLength(text), workspaceId: env.state.id }, () => `${p.green("Exported")} ${clean(env.state.name)} to ${clean(file)} ${p.dim(`(${Math.round(Buffer.byteLength(text) / 1024)} KB)`)}\n`);
    });
  program
    .command("import")
    .description("import a workspace export; if its id is taken it gets a fresh id unless --overwrite")
    .argument("<file>", "export file (- for stdin)")
    .option("--new-id <id>", "import under a different id")
    .option("--overwrite", "replace an existing workspace with the same id")
    .option("--no-activate", "do not switch to it")
    .action((file: string, o: { newId?: string; overwrite?: boolean; activate: boolean }) => {
      let input: unknown;
      try {
        input = JSON.parse(file === "-" ? io.readStdin() : readFileSync(file, "utf8"));
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        throw new CliError(`Can't read ${clean(file)}: ${code === "ENOENT" ? "no such file" : e instanceof SyntaxError ? "not a Paperbid export (invalid JSON)" : clean((e as Error).message)}`);
      }
      const env = input as { state?: { id?: unknown }; id?: unknown } | null;
      const originalId = env?.state?.id ?? env?.id;
      const s = importWorkspace(input, { newId: o.newId, activate: o.activate, onConflict: o.overwrite ? "overwrite" : "rename" });
      const renamed = typeof originalId === "string" && !o.newId && originalId !== s.id;
      emit({ ok: true, id: s.id, name: s.name, now: s.now, ...(renamed ? { renamedFrom: originalId } : {}) }, () =>
        `${p.green("Imported")} ${p.bold(clean(s.name))} ${p.dim(`(${clean(s.id)})`)}\n` +
        (renamed ? p.yellow(`Workspace ${clean(originalId)} already exists, so this copy got a new id. Use --overwrite to replace it instead.\n`) : ""),
      );
    });

  // ------------------------------------------------------------------ notifications / activity
  program
    .command("notifications")
    .alias("inbox")
    .description("platform notifications, newest first")
    .option("-u, --unread", "only unread")
    .addOption(new Option("--platform <platform>").choices(["meta", "google", "system"]))
    .option("-n, --limit <n>", "how many", parsePositiveInt, 30)
    .option("--mark-read", "mark the listed notifications read")
    .action((o: { unread?: boolean; platform?: string; limit: number; markRead?: boolean }) => {
      const list = getNotifications({ ...ws(), unreadOnly: o.unread, platform: o.platform, limit: o.limit });
      if (o.markRead && list.length) runCommand({ type: "notifications.markRead", payload: { ids: list.map((n) => n.id) } }, { ...ws(), actor: "cli" });
      emit(list, () => (list.length ? notificationsText(list, p) : p.dim(o.unread ? "No unread notifications.\n" : "No notifications.\n")));
    });
  program
    .command("activity")
    .description("change history: every command from the UI, API, CLI and MCP (newest first)")
    .option("-n, --limit <n>", "how many", parsePositiveInt, 25)
    .addOption(new Option("--platform <platform>").choices(["meta", "google"]))
    .option("--failed", "only rejected attempts")
    .action((o: { limit: number; platform?: string; failed?: boolean }) => {
      const rows = runQuery<LogEntry[]>("workspace.activity", { limit: o.failed ? 1000 : o.limit, platform: o.platform }, ws());
      const list = (o.failed ? rows.filter((r) => !r.ok) : rows).slice(0, o.limit);
      emit(list, () =>
        list.length
          ? table(
              list,
              [
                { header: "#", get: (l) => String(l.seq), align: "right" },
                { header: "Sim time", get: (l) => simTime(l.at) },
                { header: "By", get: (l) => clean(l.actor) },
                { header: "Command", get: (l) => p.bold(clean(l.type)) },
                { header: "Result", get: (l) => (l.ok ? p.green("ok") : p.red(truncate(clean(l.error?.message ?? "failed"), 70))) },
              ],
              p,
            )
          : p.dim("No activity yet.\n"),
      );
    });

  // ------------------------------------------------------------------ openapi / mcp
  program
    .command("openapi")
    .description("print the OpenAPI 3.1 spec for the local REST API (for Composio, Postman, codegen)")
    .option("--server-url <url>", "base URL in the spec", "http://localhost:4100")
    .option("-o, --output <file>", "write to a file")
    .action((o: { serverUrl: string; output?: string }) => {
      const doc = buildOpenApi(catalog(), { serverUrl: o.serverUrl, version: CLI_VERSION, tokenRequired: !!io.env.PAPERBID_API_TOKEN });
      const text = JSON.stringify(doc, null, 2) + "\n";
      if (o.output) {
        writeFileSync(o.output, text);
        err(`Wrote ${o.output}\n`);
      } else out(text);
    });
  program
    .command("mcp")
    .description("run the MCP server (stdio by default) for Claude Code, Claude Desktop and other MCP clients")
    .option("--http", "serve Streamable HTTP instead of stdio")
    .option("--port <port>", "HTTP port", parsePort, 4101)
    .option("--host <host>", "HTTP interface; anything but loopback requires PAPERBID_API_TOKEN", "127.0.0.1")
    .addOption(new Option("--tools <mode>", "core tools, or all (one tool per command/query)").choices(["core", "all"]))
    .action(async (o: { http?: boolean; port: number; host: string; tools?: "core" | "all" }) => {
      if (o.http) {
        try {
          assertSafeBind(o.host, io.env);
        } catch (e) {
          throw new CliError((e as Error).message);
        }
      }
      const { runMcp } = await import("@paperbid/mcp/main");
      await runMcp({ http: o.http, port: o.port, host: o.host, tools: o.tools });
    });

  return program;
}

// ------------------------------------------------------------------ rendering helpers

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 3) + "..." : s);

function accountsTable(accounts: AdAccount[], p: Palette): string {
  return table(
    accounts,
    [
      { header: "Account", get: (a) => p.bold(clean(a.name)) },
      { header: "Id", get: (a) => p.dim(clean(a.id)) },
      { header: "Platform", get: (a) => (a.platform === "meta" ? "Meta Ads (simulated)" : "Google Ads (simulated)") },
      { header: "Status", get: (a) => statusColor(a.status, p) },
      { header: "Balance", get: (a) => safeMoney(a.balance, a.currency), align: "right" },
      { header: "Spent", get: (a) => safeMoney(a.amountSpent, a.currency), align: "right" },
      { header: "Spending limit", get: (a) => (a.spendCap === null ? p.dim("none") : safeMoney(a.spendCap, a.currency)), align: "right" },
    ],
    p,
  );
}

/** money() with an imported workspace's currency code that Intl may reject. */
function safeMoney(n: number, currency: string): string {
  try {
    return money(n, currency);
  } catch {
    return money(n);
  }
}

function notificationsText(list: Notification[], p: Palette): string {
  return (
    list
      .map((n) => {
        const head = `${n.read ? " " : p.cyan("*")} ${p.dim(simTime(n.at))}  ${severityColor(n.severity, p)}  ${p.dim(clean(n.platform))}  ${p.bold(clean(n.title))}`;
        return n.body ? `${head}\n    ${clean(n.body, { multiline: true }).replace(/\n/g, "\n    ")}` : head;
      })
      .join("\n") + "\n"
  );
}

function humanValue(v: unknown, p: Palette): string {
  if (Array.isArray(v)) {
    if (!v.length) return p.dim("(no rows)\n");
    if (v.every((r) => r && typeof r === "object" && !Array.isArray(r))) return autoTable(v as Array<Record<string, unknown>>, p) + p.dim(`${v.length} rows. Use --json for full data.\n`);
    return v.map((x) => cell(x)).join("\n") + "\n";
  }
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>);
    if (entries.length && entries.every(([, x]) => x === null || typeof x !== "object")) return kv(entries.map(([k, x]) => [k, cell(x)]), p);
    return pretty(v);
  }
  return cell(v) + "\n";
}

function describeText(kind: string, name: string, description: string, schema: unknown, p: Palette): string {
  const s = (schema ?? {}) as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
  let t = `${p.bold(clean(name))} ${p.dim(`(${kind})`)}\n${clean(description, { multiline: true })}\n`;
  const props = Object.entries(s.properties ?? {});
  if (!props.length) return t + p.dim("\nNo fields.\n");
  const typeOf = (x: Record<string, unknown>): string => {
    if (Array.isArray(x.enum)) return x.enum.map((e) => JSON.stringify(e)).join(" | ");
    if (x.const !== undefined) return JSON.stringify(x.const);
    if (Array.isArray(x.anyOf)) return (x.anyOf as Array<Record<string, unknown>>).map(typeOf).join(" | ");
    if (x.type === "array") return `${typeOf((x.items ?? {}) as Record<string, unknown>)}[]`;
    return String(x.type ?? "any");
  };
  t +=
    "\n" +
    table(
      props,
      [
        { header: "Field", get: ([k]) => p.bold(k) },
        { header: "Type", get: ([, x]) => truncate(typeOf(x), 50) },
        { header: "Required", get: ([k, x]) => ((s.required ?? []).includes(k) && x.default === undefined ? p.yellow("yes") : p.dim("no")) },
        { header: "Default", get: ([, x]) => (x.default === undefined ? "" : JSON.stringify(x.default)) },
        { header: "Notes", get: ([, x]) => truncate(String(x.description ?? constraint(x)), 60) },
      ],
      p,
    );
  t += p.dim(`\nExample: paperbid ${kind === "command" ? "run" : "query"} ${name} ${props.slice(0, 2).map(([k]) => `${k}=...`).join(" ")}\n`);
  return t;
}

function constraint(x: Record<string, unknown>): string {
  const parts: string[] = [];
  if (x.minLength !== undefined) parts.push(`min length ${x.minLength}`);
  if (x.maxLength !== undefined) parts.push(`max length ${x.maxLength}`);
  if (x.minimum !== undefined) parts.push(`>= ${x.minimum}`);
  if (x.exclusiveMinimum !== undefined) parts.push(`> ${x.exclusiveMinimum}`);
  if (x.maximum !== undefined) parts.push(`<= ${x.maximum}`);
  return parts.join(", ");
}

/** Run the CLI; resolves with the process exit code. */
export async function main(argv: string[], io: CliIO = defaultIO()): Promise<number> {
  const program = buildProgram(io);
  const p = palette(colorsEnabled(io.stderr.isTTY, io.env) && !argv.includes("--no-color"));
  const json = argv.includes("--json");
  try {
    await program.parseAsync(argv, { from: "user" });
    return 0;
  } catch (e) {
    if (e instanceof CommanderError) {
      if (e.code === "commander.helpDisplayed" || e.code === "commander.version" || e.code === "commander.help") return 0;
      return e.exitCode || 1;
    }
    if (e instanceof CliError) {
      if (e.message) io.stderr.write(`${p.red("Error")}: ${clean(e.message, { multiline: true })}\n`);
      return e.exitCode;
    }
    const { error } = toErrorInfo(e);
    if (json) io.stdout.write(safeJson(JSON.stringify({ ok: false, error }, null, 2)) + "\n");
    else io.stderr.write(`${p.red("Error")}${error.title && !error.message.startsWith(error.title) ? ` ${clean(error.title)}` : ""}: ${clean(error.message)}${error.field ? p.dim(` [field: ${clean(error.field)}]`) : ""}\n`);
    return error.code === "store_locked" ? 75 : 1;
  }
}

