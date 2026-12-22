// Source payload → normalised rows. Schemas follow docs/API_SCHEMAS.md (families A to D).
// Rules: a station missing from readings is missing, not zero; impossible values are rejected;
// a unit we don't expect stops the run instead of being converted by guesswork.

import { z } from "zod";
import { METRICS, type FloodMessage, type LightningStrike, type MetricId, type NormalisedObservation, type Station } from "@sg-observatory/shared";
import type { RegionSource, StationSource, UvSource, WbgtSource } from "./sources";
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
    case "wbgt":
      if (v < 0 || v > 60) return "reject";
      return v < 18 || v > 38 ? "suspect" : "ok";
    case "uv_index":
      if (v < 0 || v > 30) return "reject";
      return v > 16 ? "suspect" : "ok";
    case "psi_24h":
    case "pm25_1h":
      if (v < 0 || v > 2000) return "reject";
      return v > 500 ? "suspect" : "ok";
  }
}

const isValidCoord = (lat: number, lon: number) =>
  Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

/** Family C sends numbers as strings. Number("") is 0, so empty strings are refused explicitly. */
const toNumber = (v: unknown): number =>
  typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;

const isTime = (v: string) => Number.isFinite(Date.parse(v));

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new SourceError(`unexpected payload: ${parsed.error.issues[0]?.message ?? "invalid"}`, null);
  return parsed.data;
}

export function normaliseStationPayload(body: unknown, src: StationSource, fetchedAt: string): StationBatch {
  const { stations: rawStations, readings, readingType, readingUnit } = parse(stationPayload, body).data;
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
  const strikes: StrikeRow[] = [];
  let received = 0;
  let rejected = 0;
  for (const record of parse(lightningPayload, body).data.records) {
    for (const r of record.item.readings) {
      received++;
      const lat = toNumber(r.location.latitude);
      const lon = toNumber(r.location.longitude);
      if (!isValidCoord(lat, lon) || !Number.isFinite(Date.parse(r.datetime))) {
        rejected++;
        continue;
      }
      strikes.push({ observedAt: r.datetime, lat, lon, type: r.type, text: r.text, recordAt: record.datetime });
    }
  }
  return { strikes, received, rejected };
}

// ── WBGT: stations, but in the family C envelope ──────────────────────────────────────────────────

const wbgtPayload = z.object({
  code: z.literal(0),
  data: z.object({
    records: z.array(
      z.object({
        datetime: z.string(),
        item: z.object({
          readings: z.array(
            z.object({
              station: z.object({ id: z.string().min(1), name: z.string(), townCenter: z.string().optional() }),
              location: z.object({ latitude: z.unknown(), longitude: z.unknown() }),
              wbgt: z.unknown(),
              heatStress: z.string().optional(),
            }),
          ),
        }),
      }),
    ),
  }),
});

export function normaliseWbgtPayload(body: unknown, src: WbgtSource, fetchedAt: string): StationBatch {
  const stations = new Map<string, Station>();
  const observations: NormalisedObservation[] = [];
  let received = 0;
  let rejected = 0;
  for (const record of parse(wbgtPayload, body).data.records) {
    for (const r of record.item.readings) {
      received++;
      const lat = toNumber(r.location.latitude);
      const lon = toNumber(r.location.longitude);
      const value = toNumber(r.wbgt);
      const verdict = Number.isFinite(value) ? checkValue(src.metric, value) : "reject";
      if (verdict === "reject" || !isValidCoord(lat, lon) || !isTime(record.datetime)) {
        rejected++;
        continue;
      }
      // townCenter is the recognisable name ("Bishan Stadium"); name is the street.
      stations.set(r.station.id, { externalId: r.station.id, name: r.station.townCenter || r.station.name || r.station.id, lat, lon });
      observations.push({
        sourceId: src.id,
        stationExternalId: r.station.id,
        metric: src.metric,
        value,
        unit: "°C",
        observedAt: record.datetime,
        fetchedAt,
        status: "observed",
        quality: verdict,
        location: { lat, lon },
        metadata: r.heatStress ? { category: r.heatStress } : {},
      });
    }
  }
  return { stations: [...stations.values()], observations, received, rejected };
}

// ── PSI and PM2.5: family B, one value per region ─────────────────────────────────────────────────

const regionPayload = z.object({
  code: z.literal(0),
  data: z.object({
    regionMetadata: z.array(z.object({ name: z.string(), labelLocation: z.object({ latitude: z.number(), longitude: z.number() }) })),
    items: z.array(z.object({ timestamp: z.string(), readings: z.record(z.string(), z.record(z.string(), z.unknown())) })),
  }),
});

export interface ObservationBatch {
  observations: NormalisedObservation[];
  received: number;
  rejected: number;
}

export function normaliseRegionPayload(body: unknown, src: RegionSource, fetchedAt: string): ObservationBatch {
  const { regionMetadata, items } = parse(regionPayload, body).data;
  const observations: NormalisedObservation[] = [];
  let received = 0;
  let rejected = 0;
  for (const item of items) {
    const values = item.readings[src.readingKey];
    if (!values) throw new SourceError(`unexpected payload: no "${src.readingKey}" readings`, null);
    for (const region of regionMetadata) {
      if (!(region.name in values)) continue; // missing is missing, not zero
      received++;
      const value = values[region.name];
      const verdict = typeof value === "number" && Number.isFinite(value) ? checkValue(src.metric, value) : "reject";
      if (verdict === "reject" || !isTime(item.timestamp)) {
        rejected++;
        continue;
      }
      observations.push({
        sourceId: src.id,
        regionId: region.name,
        metric: src.metric,
        value: value as number,
        unit: METRICS[src.metric].unit,
        observedAt: item.timestamp,
        fetchedAt,
        status: "observed",
        quality: verdict,
        location: { lat: region.labelLocation.latitude, lon: region.labelLocation.longitude }, // a label anchor
        metadata: {},
      });
    }
  }
  return { observations, received, rejected };
}

// ── UV index: family D, one national value per hour ───────────────────────────────────────────────

const uvPayload = z.object({
  code: z.literal(0),
  data: z.object({ records: z.array(z.object({ index: z.array(z.object({ hour: z.string(), value: z.unknown() })) })) }),
});

export function normaliseUvPayload(body: unknown, src: UvSource, fetchedAt: string): ObservationBatch {
  const observations: NormalisedObservation[] = [];
  let received = 0;
  let rejected = 0;
  for (const { hour, value } of parse(uvPayload, body).data.records.flatMap((r) => r.index)) {
    received++;
    const verdict = typeof value === "number" && Number.isFinite(value) ? checkValue(src.metric, value) : "reject";
    if (verdict === "reject" || !isTime(hour)) {
      rejected++;
      continue;
    }
    observations.push({ sourceId: src.id, metric: src.metric, value: value as number, unit: "", observedAt: hour, fetchedAt, status: "observed", quality: verdict, metadata: {} });
  }
  return { observations, received, rejected };
}

// ── PUB flood alerts: CAP 1.2 messages in the family C envelope ───────────────────────────────────

const floodPayload = z.object({
  code: z.literal(0),
  data: z.object({
    records: z.array(
      z.object({
        datetime: z.string(),
        item: z.object({
          identifier: z.string().optional(),
          msgType: z.string().optional(),
          status: z.string().optional(),
          references: z.string().optional(),
          readings: z.array(z.record(z.string(), z.unknown())),
        }),
      }),
    ),
  }),
});

export interface FloodBatch {
  messages: FloodMessage[];
  received: number;
  rejected: number;
}

const text = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

export function normaliseFloodPayload(body: unknown): FloodBatch {
  const messages: FloodMessage[] = [];
  let received = 0;
  let rejected = 0;
  for (const { datetime, item } of parse(floodPayload, body).data.records) {
    for (const [i, r] of item.readings.entries()) {
      received++;
      // CAP also carries exercises and tests; only "Actual" messages are real.
      if (!item.identifier || !item.msgType || (item.status ?? "Actual") !== "Actual" || !isTime(datetime)) {
        rejected++;
        continue;
      }
      const area = (r.area ?? {}) as { areaDesc?: unknown; circle?: unknown };
      const [lat, lon] = Array.isArray(area.circle) ? area.circle.map(toNumber) : [];
      const located = lat !== undefined && lon !== undefined && isValidCoord(lat, lon);
      messages.push({
        identifier: i === 0 ? item.identifier : `${item.identifier}#${i}`,
        msgType: item.msgType,
        observedAt: datetime,
        // CAP: space-separated "sender,identifier,sent" triples.
        references: (item.references ?? "").split(/\s+/).map((ref) => ref.split(",")[1] ?? "").filter(Boolean),
        headline: text(r.headline),
        description: text(r.description),
        instruction: text(r.instruction),
        area: text(area.areaDesc),
        severity: text(r.severity),
        lat: located ? lat : null,
        lon: located ? lon : null,
      });
    }
  }
  return { messages, received, rejected };
}
