// Shared between the Worker (which writes these) and the web app (which reads them over /api/v1).
// Nothing here is data: it describes what real data looks like once a connector has normalised it.

export type ObservationStatus = "observed" | "forecast" | "estimated";
export type ObservationQuality = "ok" | "suspect";
export type Freshness = "fresh" | "delayed" | "stale" | "unavailable";

export interface NormalisedObservation {
  sourceId: string; // "datagov.air-temperature"
  stationExternalId?: string; // "S109"; absent for regional or national values
  regionId?: string; // "north" … for PSI / PM2.5 (phase 3)
  metric: MetricId;
  value: number; // SI where practical: m/s for wind, °C, mm, %
  unit: string;
  observedAt: string; // source timestamp, ISO 8601 with offset
  fetchedAt: string; // our clock
  status: ObservationStatus;
  quality: ObservationQuality;
  location?: { lat: number; lon: number };
  metadata: Record<string, unknown>; // readingType, raw value, original unit
}

export interface Station {
  externalId: string;
  name: string;
  lat: number;
  lon: number;
}

export interface LightningStrike {
  observedAt: string;
  lat: number;
  lon: number;
  type: string; // "C" cloud-to-cloud, "G" cloud-to-ground (G still to be confirmed against a real record)
  text: string;
}

export type MetricId =
  | "air_temperature"
  | "rainfall_5min"
  | "relative_humidity"
  | "wind_speed"
  | "wind_direction"
  | "wbgt"
  | "uv_index"
  | "psi_24h"
  | "pm25_1h";

/** What one value describes. A region or national value is never drawn as if a station had measured it. */
export type MetricScope = "station" | "region" | "national";

export interface MetricDefinition {
  id: MetricId;
  label: string;
  unit: string;
  scope: MetricScope;
  /** Decimal places the source justifies. */
  digits: number;
  /** How often the source publishes a new value, in seconds. Drives freshness. */
  cadenceSeconds: number;
  /** How late the source normally publishes a value after its timestamp, in seconds. Not counted as delay. */
  publishLagSeconds?: number;
}

export const METRICS: Record<MetricId, MetricDefinition> = {
  air_temperature: { id: "air_temperature", label: "Air temperature", unit: "°C", scope: "station", digits: 1, cadenceSeconds: 60 },
  // Observed 2026-12-21/22: 5-min totals appear 6–11 min after their timestamp.
  rainfall_5min: { id: "rainfall_5min", label: "Rainfall (5-min total)", unit: "mm", scope: "station", digits: 1, cadenceSeconds: 300, publishLagSeconds: 600 },
  relative_humidity: { id: "relative_humidity", label: "Relative humidity", unit: "%", scope: "station", digits: 0, cadenceSeconds: 60 },
  wind_speed: { id: "wind_speed", label: "Wind speed (10-min mean)", unit: "m/s", scope: "station", digits: 1, cadenceSeconds: 60 },
  wind_direction: { id: "wind_direction", label: "Wind direction (from)", unit: "°", scope: "station", digits: 0, cadenceSeconds: 60 },
  // Phase 3. Lags observed 2026-12-21/22: WBGT appears ~10 min after its timestamp, the hourly values ~15 min.
  wbgt: { id: "wbgt", label: "Heat stress (WBGT)", unit: "°C", scope: "station", digits: 1, cadenceSeconds: 900, publishLagSeconds: 900 },
  // Published for 07:00–19:00 only, so the last value goes stale every night. That is the truth, not a fault.
  uv_index: { id: "uv_index", label: "UV index", unit: "", scope: "national", digits: 0, cadenceSeconds: 3600, publishLagSeconds: 1200 },
  psi_24h: { id: "psi_24h", label: "PSI (24-hour)", unit: "", scope: "region", digits: 0, cadenceSeconds: 3600, publishLagSeconds: 1200 },
  pm25_1h: { id: "pm25_1h", label: "PM2.5 (1-hour)", unit: "µg/m³", scope: "region", digits: 0, cadenceSeconds: 3600, publishLagSeconds: 1200 },
};

export function isMetricId(value: string): value is MetricId {
  return Object.hasOwn(METRICS, value);
}

/**
 * Fresh within 2× the source cadence, delayed up to 4×, stale after that, unavailable after 24 h
 * (docs/DATA_SOURCES.md, "Freshness thresholds"). We poll every 5 minutes, so the effective cadence is
 * never shorter than the poll interval.
 */
export function freshnessOf(
  observedAt: string | null | undefined,
  cadenceSeconds: number,
  now: Date,
  pollSeconds = 300,
  publishLagSeconds = 0,
): Freshness {
  if (!observedAt) return "unavailable";
  const t = Date.parse(observedAt);
  if (!Number.isFinite(t)) return "unavailable";
  const rawAgeS = (now.getTime() - t) / 1000;
  if (rawAgeS > 24 * 3600) return "unavailable";
  const ageS = rawAgeS - publishLagSeconds;
  const c = Math.max(cadenceSeconds, pollSeconds);
  if (ageS <= 2 * c) return "fresh";
  if (ageS <= 4 * c) return "delayed";
  return "stale";
}

// ── API responses (/api/v1) ────────────────────────────────────────────────────────────────────────

export interface ApiError {
  error: { code: string; message: string };
}

export interface LatestReading {
  /** Station id, region id ("north") or "national", depending on the metric's scope. */
  stationExternalId: string;
  stationName: string;
  /** A region's point is a label anchor, not a monitoring site. National values have none. */
  lat: number | null;
  lon: number | null;
  value: number;
  unit: string;
  observedAt: string;
  freshness: Freshness;
  /** The source's own category, when it sends one (WBGT heat stress). */
  category?: string;
}

export interface LatestResponse {
  metric: MetricId;
  label: string;
  unit: string;
  fetchedAt: string;
  /** Newest observedAt across the readings; null when there are none. */
  observedAt: string | null;
  freshness: Freshness;
  readings: LatestReading[];
}

export interface LightningResponse {
  fetchedAt: string;
  windowMinutes: number;
  strikes: LightningStrike[];
}

export interface SourceStatus {
  id: string;
  label: string;
  agency: string;
  licence: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  freshness: Freshness;
}

export interface SourcesResponse {
  fetchedAt: string;
  database: "connected" | "not-configured" | "error";
  sources: SourceStatus[];
}

/** How long raw observations, strikes and run records are kept (decided 2026-12-22). */
export const RETENTION_HOURS = 72;

// ── Live updates (/api/v1/stream, Server-Sent Events) ─────────────────────────────────────────────

export type SourceKind = "station" | "lightning" | "region" | "wbgt" | "uv" | "flood";

/** Sent after every ingestion batch. It says what changed; clients re-fetch the data themselves. */
export interface LiveUpdateEvent {
  at: string;
  sources: { sourceId: string; kind: SourceKind; metric: MetricId | null; ok: boolean; written: number }[];
}
