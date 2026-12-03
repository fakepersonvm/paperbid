// OWNER: meta commands team. Events Manager: datasets (Meta Pixel + Conversions API + app + offline),
// connection setup, tracked events (event setup tool), settings, test events, diagnostics, offline
// uploads and custom conversions.
//
// Sources (verified 2026-11): see spec/events.ts header. Notably:
// - Browser and server events are deduplicated by event_name + event_id
//   https://developers.facebook.com/docs/marketing-api/conversions-api/deduplicate-pixel-and-server-events
// - Test events tool uses a test_event_code ("TEST12345") https://www.facebook.com/business/help/1624255387706033
// - Custom conversions: up to 100 per ad account; the rule can't be changed after creation (only the
//   name, description and default value), https://developers.facebook.com/docs/marketing-api/reference/custom-conversion/
import { z } from "zod";
import { defineCommand, type CommandDef, type Ctx, type SimState } from "../../core/types.ts";
import { hash } from "../../core/rng.ts";
import { newMetaId } from "../model.ts";
import {
  DATASET_CONNECTION_METHODS,
  PARTNER_INTEGRATIONS,
  META_STANDARD_EVENTS,
  STANDARD_EVENTS,
  MATCH_KEYS,
  CUSTOM_CONVERSION_LIMITS,
  CUSTOM_CONVERSION_RULE_OPERATORS,
  DATASET_STORAGE,
  DATASET_DIAGNOSTICS,
  type MetaMatchKey,
  type MetaStandardEvent,
} from "../spec/events.ts";
import type { MetaDataset } from "../types.ts";
import { zId, err, raise, failCustom, metaAccount, getBusiness, isValidUrl, DOMAIN_RE, normalizeDomain, fakeDigits } from "./shared.ts";
import { accountDate } from "../../core/clock.ts";

const matchKeyIds = MATCH_KEYS.map((m) => m.id) as [MetaMatchKey, ...MetaMatchKey[]];
const zMatchKey = z.enum(matchKeyIds);
const CUSTOM_EVENT_RE = /^[A-Za-z][A-Za-z0-9_ ]{0,49}$/;

function getDataset(state: SimState, ctx: Ctx, id: string): MetaDataset {
  const d = state.meta.datasets[id];
  if (!d) raise(err(ctx, "notFound", { id }, "datasetId"));
  return d;
}

const hasConn = (d: MetaDataset, methods: string[]) => d.connections.some((c) => methods.includes(c.method) && c.status === "active");
const BROWSER = ["pixel", "partner_integration"];
const SERVER = ["conversions_api", "conversions_api_gateway", "partner_integration"];

function usedByActiveAdSets(state: SimState, pred: (ev: NonNullable<(typeof state.meta.adSets)[string]["conversionEvent"]>) => boolean) {
  return Object.values(state.meta.adSets).filter((s) => s.publishedAt !== null && s.status === "ACTIVE" && s.conversionEvent && pred(s.conversionEvent));
}

export const eventsCommands: CommandDef[] = [
  defineCommand({
    type: "meta.dataset.create",
    description: "Create a dataset in Events Manager (the Meta Pixel and Conversions API share one dataset id). Optionally connect ad accounts; it becomes the default dataset for accounts that don't have one. Returns {id}.",
    schema: z.object({ businessId: zId, name: z.string().min(1).max(100), websiteUrl: z.string().optional(), accountIds: z.array(zId).optional() }),
    handler(draft, p, ctx) {
      const b = getBusiness(draft, p.businessId, ctx);
      if (b.datasetIds.length >= 100) failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: "This business portfolio has reached the limit of 100 datasets." });
      if (p.websiteUrl && !isValidUrl(p.websiteUrl)) raise(err(ctx, "urlInvalid", {}, "websiteUrl"));
      for (const [i, a] of (p.accountIds ?? []).entries()) if (!b.adAccountIds.includes(a)) raise(err(ctx, "wrongAccount", { kind: "ad account" }, `accountIds.${i}`));
      const id = newMetaId(draft, ctx, "dataset");
      const accountIds = [...new Set(p.accountIds ?? [])];
      draft.meta.datasets[id] = {
        id,
        businessId: b.id,
        name: p.name.trim(),
        accountIds,
        createdAt: ctx.now,
        connections: [],
        websiteUrl: p.websiteUrl ?? null,
        trackedEvents: [],
        settings: { automaticAdvancedMatching: true, automaticAdvancedMatchingKeys: ["em", "ph", "fn", "ln", "ct", "st", "zp", "country", "external_id"], firstPartyCookies: true, coreSetup: false, trafficPermissions: { allow: [], block: [] } },
        eventStats: [],
        emq: {},
        testEvents: { active: false, testEventCode: null, startedAt: null, received: [] },
        diagnostics: [],
        lastReceivedAt: null,
        capiTokenGenerated: false,
      };
      b.datasetIds.push(id);
      for (const a of accountIds) {
        const s = draft.meta.accounts[a];
        if (s && !s.defaultDatasetId) s.defaultDatasetId = id;
      }
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.dataset.connectAccount",
    description: "Connect a dataset to an ad account in the same business portfolio so its ad sets can optimize for and report its events.",
    schema: z.object({ datasetId: zId, accountId: zId }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      const { settings } = metaAccount(draft, ctx, p.accountId);
      if (settings.businessId !== d.businessId) raise(err(ctx, "wrongAccount", { kind: "dataset" }, "accountId"));
      if (!d.accountIds.includes(p.accountId)) d.accountIds.push(p.accountId);
      settings.defaultDatasetId ??= d.id;
      return { datasetId: d.id, accountIds: d.accountIds };
    },
  }),

  defineCommand({
    type: "meta.dataset.disconnectAccount",
    description: "Disconnect a dataset from an ad account. Not allowed while active ad sets in that account optimize for its events.",
    schema: z.object({ datasetId: zId, accountId: zId }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      const { settings } = metaAccount(draft, ctx, p.accountId);
      if (!d.accountIds.includes(p.accountId)) raise(err(ctx, "datasetNotConnected", {}, "accountId"));
      if (usedByActiveAdSets(draft, (ev) => ev.datasetId === d.id).some((s) => s.accountId === p.accountId))
        failCustom(ctx, { code: "in_use", title: "Dataset in use", message: "Active ad sets in this ad account optimize for events from this dataset. Change or turn off those ad sets first.", field: "datasetId" });
      d.accountIds = d.accountIds.filter((a) => a !== p.accountId);
      if (settings.defaultDatasetId === d.id) settings.defaultDatasetId = Object.values(draft.meta.datasets).find((x) => x.accountIds.includes(p.accountId))?.id ?? null;
      return { datasetId: d.id, accountIds: d.accountIds };
    },
  }),

  defineCommand({
    type: "meta.dataset.setupConnection",
    description:
      "Connect data to a dataset ('Connect data' in Events Manager): pixel (website code, needs the website URL), conversions_api (manual setup: generates a simulated access token), conversions_api_gateway, partner_integration (detail = one of the partner names), offline_upload, app_sdk (detail = app id). The connection becomes active.",
    schema: z.object({ datasetId: zId, method: z.enum(DATASET_CONNECTION_METHODS), detail: z.string().max(500).optional() }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      let detail: string | null = p.detail ?? null;
      let accessToken: string | undefined;
      if (p.method === "pixel") {
        detail = detail ?? d.websiteUrl;
        if (!detail || !isValidUrl(detail)) raise(err(ctx, "urlRequired", {}, "detail"));
        d.websiteUrl ??= detail;
        if (!d.trackedEvents.some((e) => e.eventName === "PageView")) d.trackedEvents.push({ eventName: "PageView", browser: true, server: false, deduplication: false, sendsValue: false, matchKeys: ["client_ip_address", "client_user_agent", "fbp", "fbc"] });
      } else if (p.method === "partner_integration") {
        if (!detail || !(PARTNER_INTEGRATIONS as readonly string[]).includes(detail))
          failCustom(ctx, { title: "Choose a partner", message: `Choose a partner integration: ${PARTNER_INTEGRATIONS.join(", ")}.`, field: "detail" });
      } else if (p.method === "conversions_api") {
        accessToken = `EAAPAPERBID${fakeDigits(draft.seed, `capi:${d.id}`, 24)}`;
        d.capiTokenGenerated = true;
      } else if (p.method === "app_sdk") {
        const app = detail ? draft.meta.apps[detail] : undefined;
        if (!app || app.businessId !== d.businessId) raise(err(ctx, "appRequired", {}, "detail"));
        app.datasetId = d.id;
      }
      const existing = d.connections.find((c) => c.method === p.method);
      if (existing) Object.assign(existing, { status: "active", setUpAt: ctx.now, detail });
      else d.connections.push({ method: p.method, status: "active", setUpAt: ctx.now, detail });
      ctx.ref(d.id);
      return { datasetId: d.id, method: p.method, status: "active", ...(accessToken ? { accessToken, note: "Simulated token. It only works inside Paperbid." } : {}) };
    },
  }),

  defineCommand({
    type: "meta.dataset.removeConnection",
    description: "Turn off a connection method on a dataset (it becomes inactive and stops sending events).",
    schema: z.object({ datasetId: zId, method: z.enum(DATASET_CONNECTION_METHODS) }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      const c = d.connections.find((x) => x.method === p.method);
      if (!c) raise(err(ctx, "notFound", { id: p.method }, "method"));
      c.status = "inactive";
      return { datasetId: d.id, method: p.method, status: "inactive" };
    },
  }),

  defineCommand({
    type: "meta.dataset.setTrackedEvents",
    description:
      "Event setup: which events the website sends and how. For each event: browser (pixel) and/or server (Conversions API), deduplication (event_id sent on both), whether it sends value/currency, and the customer information parameters (match keys) it includes. Browser events need a pixel connection, server events need a Conversions API connection. Drives what delivery generates and event match quality.",
    schema: z.object({
      datasetId: zId,
      events: z
        .array(
          z.object({
            eventName: z.string().min(1).max(50).describe("Standard event (Purchase, Lead, AddToCart, ...) or a custom event name."),
            browser: z.boolean().default(true),
            server: z.boolean().default(false),
            deduplication: z.boolean().default(false),
            sendsValue: z.boolean().optional(),
            matchKeys: z.array(zMatchKey).default([]),
          }),
        )
        .max(100),
    }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      const seen = new Set<string>();
      const warnings: string[] = [];
      const events = p.events.map((e, i) => {
        if (seen.has(e.eventName)) failCustom(ctx, { title: "Duplicate event", message: `${e.eventName} is listed more than once.`, field: `events.${i}.eventName` });
        seen.add(e.eventName);
        const standard = (META_STANDARD_EVENTS as readonly string[]).includes(e.eventName);
        if (!standard && !CUSTOM_EVENT_RE.test(e.eventName))
          failCustom(ctx, { title: "Invalid event name", message: "Custom event names must start with a letter and can only contain letters, numbers, spaces and underscores (up to 50 characters).", field: `events.${i}.eventName` });
        if (!e.browser && !e.server) failCustom(ctx, { title: "Choose a source", message: "Send each event from the browser, the server or both.", field: `events.${i}` });
        if (e.browser && !hasConn(d, BROWSER)) failCustom(ctx, { title: "Set up the Meta Pixel", message: "Set up the Meta Pixel (or a partner integration) before you send browser events.", field: `events.${i}.browser` });
        if (e.server && !hasConn(d, SERVER)) failCustom(ctx, { title: "Set up the Conversions API", message: "Set up the Conversions API (or a partner integration) before you send server events.", field: `events.${i}.server` });
        const sendsValue = e.sendsValue ?? (standard ? STANDARD_EVENTS[e.eventName as MetaStandardEvent].hasValue : false);
        if (e.browser && e.server && !e.deduplication) warnings.push(`${e.eventName}: browser and server events without event_id will be counted twice.`);
        if (e.eventName === "Purchase" && !sendsValue) warnings.push("Purchase: send value and currency so you can use value optimization and ROAS reporting.");
        return { eventName: e.eventName, browser: e.browser, server: e.server, deduplication: e.browser && e.server ? e.deduplication : false, sendsValue, matchKeys: [...new Set(e.matchKeys)] };
      });
      d.trackedEvents = events;
      ctx.ref(d.id);
      return { datasetId: d.id, events: events.length, warnings };
    },
  }),

  defineCommand({
    type: "meta.dataset.updateSettings",
    description: "Dataset settings: automatic advanced matching (and which keys), first-party cookies, core setup, and traffic permissions (allow / block lists of domains that can send events).",
    schema: z.object({
      datasetId: zId,
      name: z.string().min(1).max(100).optional(),
      websiteUrl: z.string().nullable().optional(),
      automaticAdvancedMatching: z.boolean().optional(),
      automaticAdvancedMatchingKeys: z.array(zMatchKey).optional(),
      firstPartyCookies: z.boolean().optional(),
      coreSetup: z.boolean().optional(),
      trafficPermissions: z.object({ allow: z.array(z.string()).max(100).optional(), block: z.array(z.string()).max(100).optional() }).optional(),
    }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      if (p.name) d.name = p.name.trim();
      if (p.websiteUrl !== undefined) {
        if (p.websiteUrl && !isValidUrl(p.websiteUrl)) raise(err(ctx, "urlInvalid", {}, "websiteUrl"));
        d.websiteUrl = p.websiteUrl;
      }
      const s = d.settings;
      if (p.automaticAdvancedMatching !== undefined) s.automaticAdvancedMatching = p.automaticAdvancedMatching;
      if (p.automaticAdvancedMatchingKeys) s.automaticAdvancedMatchingKeys = [...new Set(p.automaticAdvancedMatchingKeys)];
      if (p.firstPartyCookies !== undefined) s.firstPartyCookies = p.firstPartyCookies;
      if (p.coreSetup !== undefined) s.coreSetup = p.coreSetup;
      if (p.trafficPermissions) {
        const norm = (l: string[] | undefined, key: string) =>
          l?.map((x, i) => {
            const dm = normalizeDomain(x);
            if (!DOMAIN_RE.test(dm)) raise(err(ctx, "domainInvalid", {}, `trafficPermissions.${key}.${i}`));
            return dm;
          });
        const allow = norm(p.trafficPermissions.allow, "allow") ?? s.trafficPermissions.allow;
        const block = norm(p.trafficPermissions.block, "block") ?? s.trafficPermissions.block;
        if (allow.some((x) => block.includes(x))) failCustom(ctx, { title: "Conflicting domains", message: "A domain can't be on both the allow list and the block list.", field: "trafficPermissions" });
        s.trafficPermissions = { allow, block };
      }
      return { datasetId: d.id, settings: s };
    },
  }),

  defineCommand({
    type: "meta.dataset.testEvents.start",
    description: "Open the Test events tool: generates a test_event_code (e.g. TEST12345). While it's open, events sent with meta.dataset.testEvents.send (and simulated site traffic) appear in real time.",
    schema: z.object({ datasetId: zId }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      d.testEvents.active = true;
      d.testEvents.testEventCode ??= `TEST${String(10000 + (hash(draft.seed, d.id, "test") % 90000))}`;
      d.testEvents.startedAt = ctx.now;
      return { testEventCode: d.testEvents.testEventCode };
    },
  }),

  defineCommand({
    type: "meta.dataset.testEvents.stop",
    description: "Close the Test events tool (received test events stay visible).",
    schema: z.object({ datasetId: zId }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      d.testEvents.active = false;
      return { active: false };
    },
  }),

  defineCommand({
    type: "meta.dataset.testEvents.send",
    description:
      "Send a test event (browser = Meta Pixel, server = Conversions API with the test_event_code). Pass parameters such as value, currency, content_ids and event_id. A browser and a server event with the same event name and event_id are deduplicated. Returns warnings like missing value/currency on Purchase or missing event_id.",
    schema: z.object({
      datasetId: zId,
      eventName: z.string().min(1).max(50),
      source: z.enum(["browser", "server"]),
      url: z.string().optional(),
      parameters: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
      matchKeys: z.array(zMatchKey).optional(),
      testEventCode: z.string().optional(),
    }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      if (!d.testEvents.active) failCustom(ctx, { title: "Open the Test events tool", message: "Open the Test events tool before sending test events.", field: "datasetId" });
      if (p.source === "browser" && !hasConn(d, BROWSER)) failCustom(ctx, { title: "No browser connection", message: "Set up the Meta Pixel to send browser events.", field: "source" });
      if (p.source === "server") {
        if (!hasConn(d, SERVER)) failCustom(ctx, { title: "No server connection", message: "Set up the Conversions API to send server events.", field: "source" });
        if (p.testEventCode !== undefined && p.testEventCode !== d.testEvents.testEventCode)
          failCustom(ctx, { title: "Invalid test event code", message: "Invalid parameter: test_event_code doesn't match this dataset's current test code.", field: "testEventCode" });
      }
      const standard = (META_STANDARD_EVENTS as readonly string[]).includes(p.eventName);
      if (!standard && !CUSTOM_EVENT_RE.test(p.eventName)) failCustom(ctx, { title: "Invalid event name", message: "Custom event names can only contain letters, numbers, spaces and underscores.", field: "eventName" });
      if (p.url && !isValidUrl(p.url)) raise(err(ctx, "urlInvalid", {}, "url"));
      const warnings: string[] = [];
      if (p.parameters.value !== undefined && (typeof p.parameters.value !== "number" || p.parameters.value < 0)) failCustom(ctx, { title: "Invalid value", message: "The value parameter must be a positive number.", field: "parameters.value" });
      if (p.parameters.currency !== undefined && !/^[A-Z]{3}$/.test(String(p.parameters.currency))) failCustom(ctx, { title: "Invalid currency", message: "currency must be a 3-letter ISO 4217 code, like USD.", field: "parameters.currency" });
      if (p.eventName === "Purchase" && (p.parameters.value === undefined || p.parameters.currency === undefined)) warnings.push(DATASET_DIAGNOSTICS.missing_value.body);
      const tracked = d.trackedEvents.find((e) => e.eventName === p.eventName);
      if (tracked?.browser && tracked.server && p.parameters.event_id === undefined) warnings.push(DATASET_DIAGNOSTICS.missing_dedup_keys.body);
      if (!tracked) warnings.push(`${p.eventName} isn't set up on this dataset yet. Add it with event setup so your ads can use it.`);
      const matchKeys = p.matchKeys ?? tracked?.matchKeys ?? (p.source === "browser" ? (["client_ip_address", "client_user_agent", "fbp"] as MetaMatchKey[]) : []);
      if (p.source === "server" && !matchKeys.some((k) => k === "em" || k === "ph" || k === "external_id" || k === "fbc")) warnings.push(DATASET_DIAGNOSTICS.low_emq.body);
      const eventId = p.parameters.event_id;
      const twin =
        eventId !== undefined
          ? d.testEvents.received.find((r) => r.eventName === p.eventName && r.source !== p.source && r.parameters.event_id === eventId && !r.deduplicated)
          : undefined;
      if (twin) twin.deduplicated = true;
      const ev = { id: `tev_${ctx.nextId("meta:id:testEvent")}`, at: ctx.now, eventName: p.eventName, source: p.source, url: p.url ?? null, parameters: p.parameters, matchKeys, deduplicated: !!twin };
      d.testEvents.received.unshift(ev);
      if (d.testEvents.received.length > DATASET_STORAGE.testEventsKept) d.testEvents.received.length = DATASET_STORAGE.testEventsKept;
      d.lastReceivedAt = ctx.now;
      return { received: ev, deduplicated: !!twin, warnings };
    },
  }),

  defineCommand({
    type: "meta.dataset.dismissDiagnostic",
    description: "Dismiss a dataset diagnostic in Events Manager (it reappears if the problem happens again later).",
    schema: z.object({ datasetId: zId, code: z.string() }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      const diag = d.diagnostics.find((x) => x.code === p.code);
      if (!diag) raise(err(ctx, "notFound", { id: p.code }, "code"));
      diag.dismissed = true;
      return { code: p.code, dismissed: true };
    },
  }),

  defineCommand({
    type: "meta.dataset.uploadOfflineEvents",
    description: "Upload offline events (in-store purchases, phone orders, qualified leads) to a dataset: an event name, the number of rows and the total value. Events show in Events Manager today; delivery matches and attributes them to ads over the next days.",
    schema: z.object({ datasetId: zId, eventName: z.enum(META_STANDARD_EVENTS), rows: z.number().int().min(1).max(1_000_000), totalValue: z.number().min(0).max(1_000_000_000).default(0), matchKeys: z.array(zMatchKey).min(1).default(["em", "ph"]) }),
    handler(draft, p, ctx) {
      const d = getDataset(draft, ctx, p.datasetId);
      if (!d.connections.some((c) => c.method === "offline_upload")) d.connections.push({ method: "offline_upload", status: "active", setUpAt: ctx.now, detail: null });
      const today = accountDate(draft, d.accountIds[0], ctx.now);
      const row = d.eventStats.find((r) => r.date === today && r.eventName === p.eventName);
      if (row) {
        row.server += p.rows;
        row.value += p.totalValue;
      } else d.eventStats.push({ date: today, eventName: p.eventName, browser: 0, server: p.rows, deduplicated: 0, fromAds: 0, value: p.totalValue });
      d.lastReceivedAt = ctx.now;
      const matchRate = Math.min(0.85, 0.25 + p.matchKeys.reduce((a, k) => a + (MATCH_KEYS.find((m) => m.id === k)?.weight ?? 0), 0) / 10);
      ctx.ref(d.id);
      return { uploaded: p.rows, estimatedMatchRate: Math.round(matchRate * 100) / 100 };
    },
  }),

  defineCommand({
    type: "meta.customConversion.create",
    description:
      "Create a custom conversion: a base event (a standard event or all_url_traffic) filtered by URL or parameter rules, optimized as a standard event category, with an optional default value. Up to 100 per ad account. Rules can't be edited later. Returns {id}.",
    schema: z.object({
      accountId: zId,
      datasetId: zId,
      name: z.string().min(1).max(100),
      description: z.string().max(500).optional(),
      baseEvent: z.union([z.enum(META_STANDARD_EVENTS), z.literal("all_url_traffic")]),
      rules: z.array(z.object({ operator: z.enum(CUSTOM_CONVERSION_RULE_OPERATORS), field: z.string().min(1).max(100).default("url"), value: z.string().min(1).max(1000) })).min(1).max(10),
      category: z.enum(META_STANDARD_EVENTS),
      defaultValue: z.number().min(0).nullable().optional(),
      actionSource: z.enum(["website", "offline", "app"]).default("website"),
    }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      const d = getDataset(draft, ctx, p.datasetId);
      if (!d.accountIds.includes(p.accountId)) raise(err(ctx, "datasetNotConnected", {}, "datasetId"));
      if (Object.values(draft.meta.customConversions).filter((c) => c.accountId === p.accountId && c.status !== "archived").length >= CUSTOM_CONVERSION_LIMITS.perAdAccount)
        raise(err(ctx, "customConversionLimit", {}, "accountId"));
      p.rules.forEach((r, i) => {
        const urlRule = r.operator.startsWith("url_");
        if (p.baseEvent === "all_url_traffic" && !urlRule) failCustom(ctx, { title: "Invalid rule", message: "Custom conversions based on all URL traffic can only use URL rules.", field: `rules.${i}.operator` });
        if (r.operator === "event_param_greater_than" && Number.isNaN(Number(r.value))) failCustom(ctx, { title: "Invalid rule", message: "Enter a number for 'is greater than'.", field: `rules.${i}.value` });
      });
      const id = newMetaId(draft, ctx, "customConversion");
      const share = 0.15 + (hash(draft.seed, JSON.stringify(p.rules), p.baseEvent) % 700) / 1000;
      draft.meta.customConversions[id] = {
        id,
        accountId: p.accountId,
        datasetId: d.id,
        name: p.name.trim(),
        description: p.description ?? "",
        actionSource: p.actionSource,
        baseEvent: p.baseEvent,
        rules: p.rules.map((r) => ({ operator: r.operator, field: r.operator.startsWith("url_") ? "url" : r.field, value: r.value })),
        category: p.category,
        defaultValue: p.defaultValue ?? null,
        status: "active",
        createdAt: ctx.now,
        lastFiredAt: null,
        matchShare: Math.round(share * 1000) / 1000,
      };
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.customConversion.update",
    description: "Edit a custom conversion's name, description or default value, or make it inactive/active. The rules and base event can't be changed after creation: create a new custom conversion instead.",
    schema: z.object({
      customConversionId: zId,
      name: z.string().min(1).max(100).optional(),
      description: z.string().max(500).optional(),
      defaultValue: z.number().min(0).nullable().optional(),
      status: z.enum(["active", "inactive"]).optional(),
      rules: z.unknown().optional(),
      baseEvent: z.unknown().optional(),
    }),
    handler(draft, p, ctx) {
      const c = draft.meta.customConversions[p.customConversionId];
      if (!c || c.status === "archived") raise(err(ctx, "notFound", { id: p.customConversionId }, "customConversionId"));
      if (p.rules !== undefined || p.baseEvent !== undefined)
        failCustom(ctx, { title: "Rules can't be edited", message: "You can't change the rule of a custom conversion after it's created. Create a new custom conversion instead.", field: p.rules !== undefined ? "rules" : "baseEvent" });
      if (p.name) c.name = p.name.trim();
      if (p.description !== undefined) c.description = p.description;
      if (p.defaultValue !== undefined) c.defaultValue = p.defaultValue;
      if (p.status) {
        if (p.status === "inactive" && usedByActiveAdSets(draft, (ev) => ev.customConversionId === c.id).length)
          failCustom(ctx, { code: "in_use", title: "Custom conversion in use", message: "Active ad sets optimize for this custom conversion. Change those ad sets first.", field: "status" });
        c.status = p.status;
      }
      return { id: c.id };
    },
  }),

  defineCommand({
    type: "meta.customConversion.delete",
    description: "Delete (archive) a custom conversion. Not allowed while active ad sets optimize for it.",
    schema: z.object({ customConversionId: zId }),
    handler(draft, p, ctx) {
      const c = draft.meta.customConversions[p.customConversionId];
      if (!c || c.status === "archived") raise(err(ctx, "notFound", { id: p.customConversionId }, "customConversionId"));
      if (usedByActiveAdSets(draft, (ev) => ev.customConversionId === c.id).length)
        failCustom(ctx, { code: "in_use", title: "Custom conversion in use", message: "Active ad sets optimize for this custom conversion. Change those ad sets first.", field: "customConversionId" });
      c.status = "archived";
      return { deleted: c.id };
    },
  }),
];
