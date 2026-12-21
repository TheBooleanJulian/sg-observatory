// Source payload → normalised rows. Schemas follow docs/API_SCHEMAS.md (families A and C).
// Rules: a station missing from readings is missing, not zero; impossible values are rejected;
// a unit we don't expect stops the run instead of being converted by guesswork.

import { z } from "zod";
import type { LightningStrike, MetricId, NormalisedObservation, Station } from "@sg-observatory/shared";
import type { StationSource } from "./sources";
import { SourceError } from "./datagov";

const stationPayload = z.object({
  code: z.literal(0),
  data: z.object({
    stations: z.array(
      z.object({
        id: z.string().min(1),
        name: z.string(),
        location: z.object({ latitude: z.number(), longitude: z.number() }),
      }),
    ),
    readings: z.array(
      z.object({
        timestamp: z.string(),
        data: z.array(z.object({ stationId: z.string(), value: z.unknown() })),
      }),
    ),
    readingType: z.string(),
    readingUnit: z.string(),
  }),
});

export interface StationBatch {
  stations: Station[];
  observations: NormalisedObservation[];
  received: number;
  rejected: number;
}

type Verdict = "ok" | "suspect" | "reject";

/** Physical plausibility. Rejects the impossible; flags the merely unusual for Singapore. */
export function checkValue(metric: MetricId, v: number): Verdict {
  switch (metric) {
    case "air_temperature":
      if (v < -10 || v > 60) return "reject";
      return v < 18 || v > 40 ? "suspect" : "ok";
    case "relative_humidity":
      if (v < 0 || v > 100) return "reject";
      return v < 20 ? "suspect" : "ok";
    case "rainfall_5min":
      if (v < 0) return "reject";
      return v > 50 ? "suspect" : "ok"; // >50 mm in 5 min would be far beyond Singapore's records
    case "wind_speed":
      if (v < 0) return "reject";
      return v > 40 ? "suspect" : "ok"; // m/s
    case "wind_direction":
      return v < 0 || v > 360 ? "reject" : "ok";
  }
}

const isValidCoord = (lat: number, lon: number) =>
  Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

export function normaliseStationPayload(body: unknown, src: StationSource, fetchedAt: string): StationBatch {
  const parsed = stationPayload.safeParse(body);
  if (!parsed.success) throw new SourceError(`unexpected payload: ${parsed.error.issues[0]?.message ?? "invalid"}`, null);
  const { stations: rawStations, readings, readingType, readingUnit } = parsed.data.data;
  if (readingUnit !== src.expectedUnit) {
    throw new SourceError(`unit changed: expected "${src.expectedUnit}", got "${readingUnit}"`, null);
  }

  const stations = new Map<string, Station>();
  for (const s of rawStations) {
    if (!isValidCoord(s.location.latitude, s.location.longitude)) continue;
    stations.set(s.id, { externalId: s.id, name: s.name || s.id, lat: s.location.latitude, lon: s.location.longitude });
  }

  const observations: NormalisedObservation[] = [];
  let received = 0;
  let rejected = 0;
  for (const reading of readings) {
    if (!Number.isFinite(Date.parse(reading.timestamp))) {
      received += reading.data.length;
      rejected += reading.data.length;
      continue;
    }
    for (const d of reading.data) {
      received++;
      const station = stations.get(d.stationId);
      const raw = d.value;
      if (!station || typeof raw !== "number" || !Number.isFinite(raw)) {
        rejected++;
        continue;
      }
      const value = src.convert ? src.convert(raw) : raw;
      const verdict = checkValue(src.metric, value);
      if (verdict === "reject") {
        rejected++;
        continue;
      }
      const metadata: Record<string, unknown> = { readingType };
      if (src.convert) Object.assign(metadata, { rawValue: raw, rawUnit: readingUnit });
      observations.push({
        sourceId: src.id,
        stationExternalId: station.externalId,
        metric: src.metric,
        value,
        unit: src.unit,
        observedAt: reading.timestamp,
        fetchedAt,
        status: "observed",
        quality: verdict,
        location: { lat: station.lat, lon: station.lon },
        metadata,
      });
    }
  }
  return { stations: [...stations.values()], observations, received, rejected };
}

const lightningPayload = z.object({
  code: z.literal(0),
  data: z.object({
    records: z.array(
      z.object({
        datetime: z.string(),
        item: z.object({
          readings: z.array(
            z.object({
              location: z.object({ latitude: z.union([z.string(), z.number()]), longitude: z.union([z.string(), z.number()]) }),
              type: z.string(),
              text: z.string(),
              datetime: z.string(),
            }),
          ),
        }),
      }),
    ),
  }),
});

export interface StrikeRow extends LightningStrike {
  recordAt: string;
}

export interface LightningBatch {
  strikes: StrikeRow[];
  received: number;
  rejected: number;
}

export function normaliseLightningPayload(body: unknown): LightningBatch {
  const parsed = lightningPayload.safeParse(body);
  if (!parsed.success) throw new SourceError(`unexpected payload: ${parsed.error.issues[0]?.message ?? "invalid"}`, null);
  const strikes: StrikeRow[] = [];
  let received = 0;
  let rejected = 0;
  for (const record of parsed.data.data.records) {
    for (const r of record.item.readings) {
      received++;
      // Numbers arrive as strings here; Number("") is 0, so empty strings are refused explicitly.
      const lat = typeof r.location.latitude === "string" && r.location.latitude.trim() === "" ? NaN : Number(r.location.latitude);
      const lon = typeof r.location.longitude === "string" && r.location.longitude.trim() === "" ? NaN : Number(r.location.longitude);
      if (!isValidCoord(lat, lon) || !Number.isFinite(Date.parse(r.datetime))) {
        rejected++;
        continue;
      }
      strikes.push({ observedAt: r.datetime, lat, lon, type: r.type, text: r.text, recordAt: record.datetime });
    }
  }
  return { strikes, received, rejected };
}
