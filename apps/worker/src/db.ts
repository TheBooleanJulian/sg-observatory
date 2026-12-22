// Postgres access. Connections come from thebooleanjulian-bot-core/db (Hyperdrive in production,
// env.SQL in tests). All SQL for the sg_observatory schema lives here.

import type postgres from "postgres";
import type { LightningStrike, MetricId, NormalisedObservation, Station } from "@sg-observatory/shared";
import type { StrikeRow } from "./normalise";

export type Sql = postgres.Sql;

export interface Env {
  HYPERDRIVE?: Hyperdrive;
  DATAGOV_API_KEY?: string;
  LIVE_HUB?: DurableObjectNamespace;
  /** Tests only: a ready postgres client used instead of Hyperdrive. */
  SQL?: Sql;
}

export function hasDatabase(env: Env): boolean {
  return Boolean(env.SQL || env.HYPERDRIVE?.connectionString);
}

const iso = (v: unknown): string => (v instanceof Date ? v : new Date(String(v))).toISOString();

export async function upsertStations(sql: Sql, stations: Station[], seenAt: string): Promise<void> {
  if (stations.length === 0) return;
  const rows = stations.map((s) => ({
    network: "nea",
    external_id: s.externalId,
    name: s.name,
    lat: s.lat,
    lon: s.lon,
    first_seen: seenAt,
    last_seen: seenAt,
  }));
  await sql`
    insert into sg_observatory.stations ${sql(rows)}
    on conflict (network, external_id, lat, lon) do update
      set last_seen = greatest(stations.last_seen, excluded.last_seen), name = excluded.name`;
}

/** Inserts new readings; repeats of the same (source, series, metric, time) are skipped. Returns rows written. */
export async function insertObservations(sql: Sql, observations: NormalisedObservation[]): Promise<number> {
  if (observations.length === 0) return 0;
  const rows = observations.map((o) => ({
    source_id: o.sourceId,
    series_key: o.stationExternalId ?? o.regionId ?? "national",
    station_external_id: o.stationExternalId ?? null,
    region_id: o.regionId ?? null,
    metric: o.metric,
    value: o.value,
    unit: o.unit,
    observed_at: o.observedAt,
    fetched_at: o.fetchedAt,
    status: o.status,
    quality: o.quality,
    lat: o.location?.lat ?? null,
    lon: o.location?.lon ?? null,
    metadata: JSON.stringify(o.metadata),
  }));
  const result = await sql`insert into sg_observatory.observations ${sql(rows)} on conflict do nothing`;
  return result.count;
}

export async function insertStrikes(sql: Sql, strikes: StrikeRow[], fetchedAt: string): Promise<number> {
  if (strikes.length === 0) return 0;
  const rows = strikes.map((s) => ({
    observed_at: s.observedAt,
    lat: s.lat,
    lon: s.lon,
    type: s.type,
    description: s.text,
    record_at: s.recordAt,
    fetched_at: fetchedAt,
  }));
  const result = await sql`insert into sg_observatory.lightning_strikes ${sql(rows)} on conflict do nothing`;
  return result.count;
}

export interface RunRecord {
  sourceId: string;
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  httpStatus: number | null;
  durationMs: number;
  rowsReceived: number;
  rowsWritten: number;
  rowsRejected: number;
  error: string | null;
}

export async function recordRun(sql: Sql, r: RunRecord): Promise<void> {
  await sql`
    insert into sg_observatory.ingestion_runs ${sql({
      source_id: r.sourceId,
      started_at: r.startedAt,
      finished_at: r.finishedAt,
      ok: r.ok,
      http_status: r.httpStatus,
      duration_ms: r.durationMs,
      rows_received: r.rowsReceived,
      rows_written: r.rowsWritten,
      rows_rejected: r.rowsRejected,
      error: r.error,
    })}`;
}

/** Deletes everything older than the retention window. Returns rows deleted per table. */
export async function pruneOlderThan(sql: Sql, hours: number): Promise<Record<string, number>> {
  const [obs, strikes, runs] = await Promise.all([
    sql`delete from sg_observatory.observations where observed_at < now() - make_interval(hours => ${hours})`,
    sql`delete from sg_observatory.lightning_strikes where observed_at < now() - make_interval(hours => ${hours})`,
    sql`delete from sg_observatory.ingestion_runs where started_at < now() - make_interval(hours => ${hours})`,
  ]);
  return { observations: obs.count, lightning_strikes: strikes.count, ingestion_runs: runs.count };
}

export interface LatestRow {
  stationExternalId: string;
  stationName: string;
  lat: number;
  lon: number;
  value: number;
  unit: string;
  observedAt: string;
}

/** Each station's newest reading of one metric within the last 24 h. Stations with nothing newer are absent. */
export async function latestByStation(sql: Sql, metric: MetricId): Promise<LatestRow[]> {
  const rows = await sql`
    select distinct on (o.series_key)
      o.station_external_id, coalesce(s.name, o.station_external_id) as name,
      o.lat, o.lon, o.value, o.unit, o.observed_at
    from sg_observatory.observations o
    left join lateral (
      select st.name from sg_observatory.stations st
      where st.network = 'nea' and st.external_id = o.station_external_id
      order by st.last_seen desc limit 1
    ) s on true
    where o.metric = ${metric}
      and o.observed_at > now() - interval '24 hours'
      and o.station_external_id is not null and o.lat is not null and o.lon is not null
    order by o.series_key, o.observed_at desc`;
  return rows.map((r) => ({
    stationExternalId: String(r.station_external_id),
    stationName: String(r.name),
    lat: Number(r.lat),
    lon: Number(r.lon),
    value: Number(r.value),
    unit: String(r.unit),
    observedAt: iso(r.observed_at),
  }));
}

export async function recentStrikes(sql: Sql, minutes: number): Promise<LightningStrike[]> {
  const rows = await sql`
    select observed_at, lat, lon, type, description
    from sg_observatory.lightning_strikes
    where observed_at > now() - make_interval(mins => ${minutes})
    order by observed_at desc
    limit 5000`;
  return rows.map((r) => ({
    observedAt: iso(r.observed_at),
    lat: Number(r.lat),
    lon: Number(r.lon),
    type: String(r.type),
    text: String(r.description),
  }));
}

export interface RunStatusRow {
  sourceId: string;
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastError: string | null;
  lastSuccessAt: string | null;
}

export async function runStatus(sql: Sql): Promise<Map<string, RunStatusRow>> {
  const [last, success] = await Promise.all([
    sql`select distinct on (source_id) source_id, started_at, ok, error
        from sg_observatory.ingestion_runs order by source_id, started_at desc`,
    sql`select distinct on (source_id) source_id, finished_at
        from sg_observatory.ingestion_runs where ok order by source_id, started_at desc`,
  ]);
  const out = new Map<string, RunStatusRow>();
  for (const r of last) {
    out.set(String(r.source_id), {
      sourceId: String(r.source_id),
      lastRunAt: iso(r.started_at),
      lastOk: Boolean(r.ok),
      lastError: r.error == null ? null : String(r.error),
      lastSuccessAt: null,
    });
  }
  for (const r of success) {
    const row = out.get(String(r.source_id));
    if (row) row.lastSuccessAt = iso(r.finished_at);
  }
  return out;
}
