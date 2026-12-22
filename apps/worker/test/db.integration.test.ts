// Runs only with TEST_DATABASE_URL (see scripts/db-local.mjs). Exercises the real SQL: ingestion of the captured
// samples into the migrated schema, dedup on re-run, run records, and the API reading it back.
// With LIVE_DATAGOV=1 it also does one real ingestion from data.gov.sg.
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { pruneOlderThan } from "../src/db";
import { runSource, runSources } from "../src/ingest";
import { ALL_SOURCES, LIGHTNING_SOURCE, STATION_SOURCES } from "../src/sources";
import { sampleFetch } from "./samples";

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

  it.skipIf(!live)("ingests live data from data.gov.sg", async () => {
    const runs = await runSources([STATION_SOURCES[0]!, LIGHTNING_SOURCE], { sql });
    for (const r of runs) expect(r, `${r.sourceId}: ${r.error}`).toMatchObject({ ok: true });
    const body = (await (await app.request("/api/v1/observations/latest?metric=air_temperature", {}, env)).json()) as any;
    expect(body.readings.length).toBeGreaterThan(0);
    expect(body.freshness).not.toBe("unavailable");
    console.log(`live: ${body.readings.length} stations, newest ${body.observedAt}, ${body.freshness}`);
  }, 60_000);
});
