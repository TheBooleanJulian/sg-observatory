import { METRICS, freshnessOf, type LatestReading, type LatestResponse, type LightningResponse, type MetricId } from "./observations";

/** Stored readings of one metric. Times are minutes after `from`, so 72 h of 92 stations stays small. */
export interface HistorySeries {
  id: string;
  name: string;
  lat: number | null;
  lon: number | null;
  /** [minutes after from, value], oldest first. Gaps are gaps: nothing is filled in. */
  points: [number, number][];
}

export interface HistoryResponse {
  metric: MetricId;
  from: string;
  to: string;
  series: HistorySeries[];
}

export interface StrikeHistoryResponse {
  from: string;
  to: string;
  /** True when the window held more strikes than the limit; the oldest are then missing. */
  truncated: boolean;
  /** [minutes after from, lat, lon, type], oldest first. */
  strikes: [number, number, number, string][];
}

/** Index of the last point at or before `minute`, or -1. */
export function lastAt(points: readonly (readonly [number, ...unknown[]])[], minute: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]![0] <= minute) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** What /observations/latest would have answered at `at`: real stored readings, with freshness judged at that moment. */
export function latestAt(h: HistoryResponse, at: Date): LatestResponse {
  const def = METRICS[h.metric];
  const from = Date.parse(h.from);
  const minute = (at.getTime() - from) / 60_000;
  const fresh = (iso: string | null) => freshnessOf(iso, def.cadenceSeconds, at, 300, def.publishLagSeconds);
  const readings: LatestReading[] = [];
  let newest = -1;
  for (const s of h.series) {
    const point = s.points[lastAt(s.points, minute)];
    if (!point) continue;
    newest = Math.max(newest, point[0]);
    const observedAt = new Date(from + point[0] * 60_000).toISOString();
    readings.push({ stationExternalId: s.id, stationName: s.name, lat: s.lat, lon: s.lon, value: point[1], unit: def.unit, observedAt, freshness: fresh(observedAt) });
  }
  const observedAt = newest < 0 ? null : new Date(from + newest * 60_000).toISOString();
  return { metric: h.metric, label: def.label, unit: def.unit, fetchedAt: at.toISOString(), observedAt, freshness: fresh(observedAt), readings };
}

/** The strikes in the `windowMinutes` before `at`, newest first, as /lightning would have answered. */
export function strikesAt(h: StrikeHistoryResponse, at: Date, windowMinutes: number): LightningResponse {
  const from = Date.parse(h.from);
  const minute = (at.getTime() - from) / 60_000;
  const strikes = h.strikes
    .slice(lastAt(h.strikes, minute - windowMinutes) + 1, lastAt(h.strikes, minute) + 1)
    .reverse()
    .map(([m, lat, lon, type]) => ({
      observedAt: new Date(from + m * 60_000).toISOString(),
      lat,
      lon,
      type,
      text: type === "C" ? "Cloud to Cloud" : type === "G" ? "Cloud to Ground" : type,
    }));
  return { fetchedAt: at.toISOString(), windowMinutes, strikes };
}
