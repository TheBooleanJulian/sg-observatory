// Runs only with TEST_DATABASE_URL (see scripts/db-local.mjs). Exercises the real SQL: ingestion of the captured
// samples into the migrated schema, dedup on re-run, run records, and the API reading it back.
// With LIVE_DATAGOV=1 it also does one real ingestion from data.gov.sg.
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activeFloodAlerts, latestAt } from "@sg-observatory/shared";
import { createApp } from "../src/app";
import { pruneOlderThan } from "../src/db";
import { runSource, runSources } from "../src/ingest";
import { ALL_SOURCES, FLOOD_SOURCE, STATION_SOURCES } from "../src/sources";
import { floodSample, sampleFetch } from "./samples";

const url = process.env.TEST_DATABASE_URL;
const live = process.env.LIVE_DATAGOV === "1";

describe.skipIf(!url)("Postgres integration", () => {
  const sql = postgres(url ?? "", { max: 2, fetch_types: false, onnotice: () => {} });
  const env = { SQL: sql };
  const app = createApp();
  // Pretend "now" is just after the samples were captured, so they count as the last 24 h.
  const capturedNow = () => new Date("2026-12-21T00:30:00Z");

  beforeAll(async () => {
    await sql`truncate sg_observatory.observations, sg_observatory.stations, sg_observatory.lightning_strikes, sg_observatory.ingestion_runs`;
  });
  afterAll(async () => {
    await sql.end();
  });

  it("ingests every sample source and records a run for each", async () => {
    const runs = await runSources(ALL_SOURCES, { sql, fetchImpl: sampleFetch(), now: capturedNow });
    for (const r of runs) expect(r, r.sourceId).toMatchObject({ ok: true, error: null });
    const temp = runs.find((r) => r.sourceId === "datagov.air-temperature")!;
    expect(temp.written).toBe(temp.received - temp.rejected);
    expect(runs.find((r) => r.sourceId === "datagov.lightning")!.written).toBe(27);
    const [{ n }] = await sql`select count(*)::int as n from sg_observatory.ingestion_runs where ok`;
    expect(n).toBe(ALL_SOURCES.length);
  });

  it("skips duplicates on a second run", async () => {
    const again = await runSources(ALL_SOURCES, { sql, fetchImpl: sampleFetch(), now: capturedNow });
    for (const r of again) expect(r.written, r.sourceId).toBe(0);
  });

  it("records a failed run with its HTTP status", async () => {
    const bad = (async () => new Response("{}", { status: 404 })) as typeof fetch;
    const r = await runSource(STATION_SOURCES[0]!, { sql, fetchImpl: bad, sleep: async () => {} });
    expect(r.ok).toBe(false);
    const [row] = await sql`select ok, http_status, error from sg_observatory.ingestion_runs order by id desc limit 1`;
    expect(row).toMatchObject({ ok: false, http_status: 404 });
  });

  it("stores station locations once per position", async () => {
    const [{ n }] = await sql`select count(*)::int as n from sg_observatory.stations where external_id = 'S109'`;
    expect(n).toBe(1);
  });

  it("serves the stored readings through the API, with the real values", async () => {
    // The samples are from 2026-12-21 08:24 SGT; the API judges freshness against the real clock, so this
    // checks content, and only checks freshness where the clock makes it predictable.
    const res = await app.request("/api/v1/observations/latest?metric=air_temperature", {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    const ageH = (Date.now() - Date.parse("2026-12-21T00:24:00Z")) / 3600_000;
    if (ageH < 24) {
      const s109 = body.readings.find((r: any) => r.stationExternalId === "S109");
      expect(s109).toMatchObject({ value: 27, unit: "°C", stationName: "Ang Mo Kio Avenue 5", lat: 1.3793, lon: 103.85 });
      expect(s109.observedAt).toBe("2026-12-21T00:24:00.000Z");
    } else {
      expect(body.readings).toEqual([]);
      expect(body.freshness).toBe("unavailable");
    }
  });

  it("reports source status from the run table", async () => {
    const body = (await (await app.request("/api/v1/sources", {}, env)).json()) as any;
    expect(body.database).toBe("connected");
    const temp = body.sources.find((s: any) => s.id === "datagov.air-temperature");
    expect(temp.lastRunAt).not.toBeNull();
    expect(temp.lastError).toMatch(/HTTP 404/); // the failed run above is the latest
    expect(temp.lastSuccessAt).not.toBeNull();
  });

  it("prunes rows older than the retention window and keeps newer ones", async () => {
    await sql`insert into sg_observatory.observations
      (source_id, series_key, station_external_id, metric, value, unit, observed_at, fetched_at, status, quality)
      values ('test.old', 'S1', 'S1', 'air_temperature', 1, '°C', now() - interval '73 hours', now(), 'observed', 'ok'),
             ('test.old', 'S1', 'S1', 'air_temperature', 2, '°C', now() - interval '71 hours', now(), 'observed', 'ok')`;
    const deleted = await pruneOlderThan(sql, 72);
    expect(deleted.observations).toBeGreaterThanOrEqual(1);
    const left = await sql`select value from sg_observatory.observations where source_id = 'test.old'`;
    expect(left.map((r) => r.value)).toEqual([2]);
    await sql`delete from sg_observatory.observations where source_id = 'test.old'`;
  });

  it("stores metadata as a JSON object, not as a string holding JSON", async () => {
    const rows = await sql`select distinct jsonb_typeof(metadata) as t from sg_observatory.observations`;
    expect(rows.map((r) => r.t)).toEqual(["object"]);
  });

  describe("history and phase 3 routes", () => {
    const get = async (path: string) => {
      const res = await app.request(`/api/v1/${path}`, {}, env);
      expect(res.status, path).toBe(200);
      return (await res.json()) as any;
    };
    const minutesAgo = (m: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 - m * 60_000);

    beforeAll(async () => {
      const row = (metric: string, key: string, value: number, m: number, extra: Record<string, unknown> = {}) => ({
        source_id: "test.history", series_key: key, metric, value, unit: "x", observed_at: minutesAgo(m).toISOString(), fetched_at: new Date().toISOString(),
        status: "observed", quality: "ok", lat: 1.3, lon: 103.8, metadata: sql.json({}), ...extra,
      });
      const rows = [
        row("air_temperature", "S109", 27.5, 30), row("air_temperature", "S109", 28.1, 10), row("air_temperature", "S109", 26, 200),
        row("air_temperature", "S50", 29, 20),
        row("psi_24h", "north", 48, 40),
        row("uv_index", "national", 6, 40, { lat: null, lon: null }),
        row("wbgt", "S124", 31.5, 12, { metadata: sql.json({ category: "Moderate" }) }),
      ];
      await sql`insert into sg_observatory.observations ${sql(rows)}`;
      await sql`insert into sg_observatory.lightning_strikes (observed_at, lat, lon, type, description, record_at, fetched_at)
        values (${minutesAgo(25).toISOString()}, 1.31, 103.81, 'C', 'Cloud to Cloud', now(), now()),
               (${minutesAgo(5).toISOString()}, 1.32, 103.82, 'G', 'Cloud to Ground', now(), now())`;
      const recent = structuredClone(floodSample()) as any;
      recent.data.records = [recent.data.records[1]]; // the alert, without its cancellation
      recent.data.records[0].datetime = minutesAgo(15).toISOString();
      await runSource(FLOOD_SOURCE, { sql, fetchImpl: sampleFetch({ "/weather/flood-alerts": recent }) });
    });

    it("returns stored points as minutes after the window start, oldest first", async () => {
      const h = await get("history?metric=air_temperature&hours=1");
      const s109 = h.series.find((s: any) => s.id === "S109");
      expect(s109).toMatchObject({ name: "Ang Mo Kio Avenue 5", lat: 1.3, lon: 103.8 });
      expect(s109.points).toEqual([[30, 27.5], [50, 28.1]]);
      expect(latestAt(h, minutesAgo(15)).readings.find((r) => r.stationExternalId === "S109")).toMatchObject({ value: 27.5 });
    });

    it("limits history to one series on request", async () => {
      const h = await get("history?metric=air_temperature&hours=1&series=S50");
      expect(h.series.map((s: any) => s.id)).toEqual(["S50"]);
      expect((await get("history?metric=air_temperature&hours=1&series=none")).series).toEqual([]);
    });

    it("serves regional and national values with a readable name", async () => {
      expect((await get("observations/latest?metric=psi_24h")).readings[0]).toMatchObject({ stationExternalId: "north", stationName: "North", value: 48 });
      const uv = (await get("observations/latest?metric=uv_index")).readings.find((r: any) => r.value === 6);
      expect(uv ?? { lat: null }).toMatchObject({ lat: null });
      expect((await get("history?metric=uv_index&hours=1")).series[0]).toMatchObject({ id: "national", lat: null });
      expect((await get("observations/latest?metric=wbgt")).readings.find((r: any) => r.stationExternalId === "S124").category).toBe("Moderate");
    });

    it("returns strike history oldest first", async () => {
      const h = await get("history/lightning?hours=1");
      expect(h.truncated).toBe(false);
      expect(h.strikes).toEqual([[35, 1.31, 103.81, "C"], [55, 1.32, 103.82, "G"]]);
    });

    it("round-trips a flood alert, active until cancelled", async () => {
      const { messages } = await get("flood-alerts");
      expect(messages[0]).toMatchObject({ msgType: "Alert", lat: 1.32025, severity: "Severe" });
      expect(activeFloodAlerts(messages, new Date())).toHaveLength(1);
    });
  });

  it.skipIf(!live)("ingests live data from data.gov.sg", async () => {
    const runs = await runSources(ALL_SOURCES, { sql, gapMs: 1_500 });
    for (const r of runs) expect(r, `${r.sourceId}: ${r.error}`).toMatchObject({ ok: true });
    const body = (await (await app.request("/api/v1/observations/latest?metric=air_temperature", {}, env)).json()) as any;
    expect(body.readings.length).toBeGreaterThan(0);
    expect(body.freshness).not.toBe("unavailable");
    console.log(`live: ${body.readings.length} stations, newest ${body.observedAt}, ${body.freshness}`);
  }, 60_000);
});
