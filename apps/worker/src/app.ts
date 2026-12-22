// /api/v1: read-only JSON over what ingestion stored. Every response says when it was produced and how
// fresh the data is; nothing is invented when the database is empty or missing.

import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  METRICS,
  RETENTION_HOURS,
  freshnessOf,
  type ApiError,
  type FloodAlertsResponse,
  type Freshness,
  type LatestResponse,
  type LightningResponse,
  type MetricId,
  type SourcesResponse,
} from "@sg-observatory/shared";
import { dbCheck, withDb } from "thebooleanjulian-bot-core/db";
import {
  STRIKE_HISTORY_LIMIT,
  floodMessages,
  hasDatabase,
  historySeriesJson,
  latestByStation,
  recentStrikes,
  runStatus,
  strikeHistoryJson,
  type Env,
  type RunStatusRow,
} from "./db";
import { cachedJson, loadDengue, loadFires, loadFlights, loadGrid, type CachePolicy } from "./live";
import { ALL_SOURCES } from "./sources";

/** Name of the single LiveHub Durable Object instance (hub.ts). */
export const HUB_NAME = "global";

type AppContext = Context<{ Bindings: Env }>;

const metricIds = Object.keys(METRICS) as [MetricId, ...MetricId[]];
const latestQuery = z.object({ metric: z.enum(metricIds) });
const lightningQuery = z.object({ minutes: z.coerce.number().int().min(1).max(180).default(30) });

const hours = z.coerce.number().int().min(1).max(RETENTION_HOURS).default(24);
const historyQuery = z.object({ metric: z.enum(metricIds), hours, series: z.string().regex(/^[\w-]{1,32}$/).optional() });
const hoursQuery = z.object({ hours });
const HOURS_ERROR = `hours must be an integer from 1 to ${RETENTION_HOURS}`;

/** A window ending now and starting on a whole minute, since history times are minutes after its start. */
function windowOf(h: number): { from: Date; to: Date } {
  const to = new Date();
  return { from: new Date(Math.floor(to.getTime() / 60_000) * 60_000 - h * 3600_000), to };
}

function errorBody(code: string, message: string): ApiError {
  return { error: { code, message } };
}

// Hono throws when executionCtx is read outside a real request (tests); bot-core then closes inline.
function ctxOf(c: AppContext): { waitUntil(promise: Promise<unknown>): void } | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

function newest(isoTimes: string[]): string | null {
  let best: string | null = null;
  for (const t of isoTimes) if (best === null || Date.parse(t) > Date.parse(best)) best = t;
  return best;
}

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.use("/api/*", async (c, next) => {
    await next();
    if (!c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "public, max-age=30");
  });

  app.get("/api/v1/health", async (c) => {
    let database: SourcesResponse["database"] = "not-configured";
    if (hasDatabase(c.env)) {
      const result = await dbCheck(c.env, ctxOf(c));
      if (result !== "ok") console.error(`health: ${result}`);
      database = result === "ok" ? "connected" : "error";
    }
    c.header("cache-control", "no-store");
    return c.json({ status: "ok", database, time: new Date().toISOString() });
  });

  app.get("/api/v1/sources", async (c) => {
    const now = new Date();
    let database: SourcesResponse["database"] = "not-configured";
    let status = new Map<string, RunStatusRow>();
    if (hasDatabase(c.env)) {
      try {
        status = await withDb(c.env, ctxOf(c), runStatus);
        database = "connected";
      } catch (err) {
        console.error(`sources: ${(err as Error).message}`);
        database = "error";
      }
    }
    const body: SourcesResponse = {
      fetchedAt: now.toISOString(),
      database,
      sources: ALL_SOURCES.map((s) => {
        const st = status.get(s.id);
        return {
          id: s.id,
          label: s.label,
          agency: s.agency,
          licence: s.licence,
          lastRunAt: st?.lastRunAt ?? null,
          lastSuccessAt: st?.lastSuccessAt ?? null,
          lastError: st && !st.lastOk ? st.lastError : null,
          freshness: freshnessOf(st?.lastSuccessAt, s.pollSeconds, now, s.pollSeconds),
        };
      }),
    };
    return c.json(body);
  });

  app.get("/api/v1/observations/latest", async (c) => {
    const q = latestQuery.safeParse(c.req.query());
    if (!q.success) return c.json(errorBody("bad_request", `metric must be one of: ${metricIds.join(", ")}`), 400);
    if (!hasDatabase(c.env)) return c.json(errorBody("db_unavailable", "No database is configured yet"), 503);
    const def = METRICS[q.data.metric];
    const now = new Date();
    const rows = await withDb(c.env, ctxOf(c), (sql) => latestByStation(sql, def.id));
    const observedAt = newest(rows.map((r) => r.observedAt));
    const body: LatestResponse = {
      metric: def.id,
      label: def.label,
      unit: def.unit,
      fetchedAt: now.toISOString(),
      observedAt,
      freshness: freshnessOf(observedAt, def.cadenceSeconds, now, 300, def.publishLagSeconds),
      readings: rows.map((r) => ({ ...r, freshness: freshnessOf(r.observedAt, def.cadenceSeconds, now, 300, def.publishLagSeconds) as Freshness })),
    };
    return c.json(body);
  });

  app.get("/api/v1/lightning", async (c) => {
    const q = lightningQuery.safeParse(c.req.query());
    if (!q.success) return c.json(errorBody("bad_request", "minutes must be an integer from 1 to 180"), 400);
    if (!hasDatabase(c.env)) return c.json(errorBody("db_unavailable", "No database is configured yet"), 503);
    const strikes = await withDb(c.env, ctxOf(c), (sql) => recentStrikes(sql, q.data.minutes));
    const body: LightningResponse = { fetchedAt: new Date().toISOString(), windowMinutes: q.data.minutes, strikes };
    return c.json(body);
  });

  app.get("/api/v1/flood-alerts", async (c) => {
    const q = hoursQuery.safeParse(c.req.query());
    if (!q.success) return c.json(errorBody("bad_request", HOURS_ERROR), 400);
    if (!hasDatabase(c.env)) return c.json(errorBody("db_unavailable", "No database is configured yet"), 503);
    const messages = await withDb(c.env, ctxOf(c), (sql) => floodMessages(sql, q.data.hours));
    const body: FloodAlertsResponse = { fetchedAt: new Date().toISOString(), hours: q.data.hours, messages };
    return c.json(body);
  });

  // History. The series arrive from Postgres as JSON text and are passed through unparsed.
  const HISTORY_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=60" };

  app.get("/api/v1/history", async (c) => {
    const q = historyQuery.safeParse(c.req.query());
    if (!q.success) return c.json(errorBody("bad_request", `metric must be one of: ${metricIds.join(", ")}; ${HOURS_ERROR}`), 400);
    if (!hasDatabase(c.env)) return c.json(errorBody("db_unavailable", "No database is configured yet"), 503);
    const { from, to } = windowOf(q.data.hours);
    const series = await withDb(c.env, ctxOf(c), (sql) => historySeriesJson(sql, q.data.metric, from, q.data.series ?? null));
    const head = JSON.stringify({ metric: q.data.metric, from: from.toISOString(), to: to.toISOString() });
    return c.body(`${head.slice(0, -1)},"series":${series}}`, 200, HISTORY_HEADERS);
  });

  app.get("/api/v1/history/lightning", async (c) => {
    const q = hoursQuery.safeParse(c.req.query());
    if (!q.success) return c.json(errorBody("bad_request", HOURS_ERROR), 400);
    if (!hasDatabase(c.env)) return c.json(errorBody("db_unavailable", "No database is configured yet"), 503);
    const { from, to } = windowOf(q.data.hours);
    const { body, count } = await withDb(c.env, ctxOf(c), (sql) => strikeHistoryJson(sql, from));
    const head = JSON.stringify({ from: from.toISOString(), to: to.toISOString(), truncated: count >= STRIKE_HISTORY_LIMIT });
    return c.body(`${head.slice(0, -1)},"strikes":${body}}`, 200, HISTORY_HEADERS);
  });

  // Fetched on demand, cached at the edge and never stored (live.ts).
  const live = (path: string, policy: CachePolicy, browserSeconds: number, load: (env: Env) => Promise<unknown>) =>
    app.get(`/api/v1/${path}`, async (c) => {
      const cache = typeof caches === "undefined" ? undefined : (caches as unknown as { default: Cache }).default;
      try {
        const body = await cachedJson(cache, path, policy, () => load(c.env));
        return c.body(body, 200, { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${browserSeconds}` });
      } catch {
        c.header("cache-control", "no-store");
        return c.json(errorBody("source_unavailable", "The source is not answering"), 503);
      }
    });
  // The free adsb.lol key allows 1,000 requests a day: at one per 30 s, over 8 hours of viewing.
  live("flights", { freshSeconds: 29, staleSeconds: 90, pauseSeconds: 120 }, 5, (env) => loadFlights(fetch, env.ADSB_LOL_API_KEY));
  live("forecast-grid", { freshSeconds: 3 * 3600, staleSeconds: 24 * 3600, pauseSeconds: 60 }, 900, () => loadGrid(fetch));
  live("dengue", { freshSeconds: 3 * 3600, staleSeconds: 3 * 86400, pauseSeconds: 60 }, 900, (env) => loadDengue(fetch, env.DATAGOV_API_KEY));
  live("fires", { freshSeconds: 1800, staleSeconds: 12 * 3600, pauseSeconds: 60 }, 600, () => loadFires(fetch));

  // Live updates. The Durable Object holds the stream; the response is re-wrapped so headers stay mutable.
  app.get("/api/v1/stream", async (c) => {
    if (!c.env.LIVE_HUB) return c.json(errorBody("stream_unavailable", "Live updates are not configured"), 503);
    const stub = c.env.LIVE_HUB.get(c.env.LIVE_HUB.idFromName(HUB_NAME));
    const res = await stub.fetch(new Request("https://hub/connect", c.req.raw));
    return new Response(res.body, { status: res.status, headers: new Headers(res.headers) });
  });

  app.notFound((c) => c.json(errorBody("not_found", "No such route"), 404));

  app.onError((err, c) => {
    console.error(`api: ${err.message}`);
    return c.json(errorBody("internal", "Internal error"), 500);
  });

  return app;
}
