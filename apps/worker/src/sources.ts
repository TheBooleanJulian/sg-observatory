import type { MetricId } from "@sg-observatory/shared";

const DATAGOV_LICENCE = "Singapore Open Data Licence";

interface SourceBase {
  id: string;
  label: string;
  agency: string;
  licence: string;
  path: string;
  pollSeconds: number;
}

export interface StationSource extends SourceBase {
  kind: "station";
  metric: MetricId;
  /** The readingUnit the source must report. Anything else is refused, never guessed. */
  expectedUnit: string;
  unit: string;
  convert?: (raw: number) => number;
}

/** PSI and PM2.5: one value per region. */
export interface RegionSource extends SourceBase {
  kind: "region";
  metric: MetricId;
  /** Which of the payload's readings to keep. */
  readingKey: string;
}

export interface WbgtSource extends SourceBase {
  kind: "wbgt";
  metric: "wbgt";
}

export interface UvSource extends SourceBase {
  kind: "uv";
  metric: "uv_index";
}

export interface LightningSource extends SourceBase {
  kind: "lightning";
}

export interface FloodSource extends SourceBase {
  kind: "flood";
}

export type SourceDefinition = StationSource | RegionSource | WbgtSource | UvSource | LightningSource | FloodSource;

const KNOT_IN_MS = 0.514444;

export const STATION_SOURCES: StationSource[] = [
  {
    kind: "station",
    id: "datagov.air-temperature",
    label: "Air temperature",
    agency: "NEA",
    licence: DATAGOV_LICENCE,
    path: "/air-temperature",
    metric: "air_temperature",
    expectedUnit: "deg C",
    unit: "°C",
    pollSeconds: 300,
  },
  {
    kind: "station",
    id: "datagov.rainfall",
    label: "Rainfall",
    agency: "NEA",
    licence: DATAGOV_LICENCE,
    path: "/rainfall",
    metric: "rainfall_5min",
    expectedUnit: "mm",
    unit: "mm",
    pollSeconds: 300,
  },
  {
    kind: "station",
    id: "datagov.relative-humidity",
    label: "Relative humidity",
    agency: "NEA",
    licence: DATAGOV_LICENCE,
    path: "/relative-humidity",
    metric: "relative_humidity",
    expectedUnit: "percentage",
    unit: "%",
    pollSeconds: 300,
  },
  {
    kind: "station",
    id: "datagov.wind-speed",
    label: "Wind speed",
    agency: "NEA",
    licence: DATAGOV_LICENCE,
    path: "/wind-speed",
    metric: "wind_speed",
    expectedUnit: "knots",
    unit: "m/s",
    convert: (knots) => Math.round(knots * KNOT_IN_MS * 100) / 100,
    pollSeconds: 300,
  },
  {
    kind: "station",
    id: "datagov.wind-direction",
    label: "Wind direction",
    agency: "NEA",
    licence: DATAGOV_LICENCE,
    path: "/wind-direction",
    metric: "wind_direction",
    expectedUnit: "degrees",
    unit: "°",
    pollSeconds: 300,
  },
];

export const LIGHTNING_SOURCE: LightningSource = {
  kind: "lightning",
  id: "datagov.lightning",
  label: "Lightning",
  agency: "NEA",
  licence: DATAGOV_LICENCE,
  path: "/weather?api=lightning",
  pollSeconds: 120,
};

const nea = { agency: "NEA", licence: DATAGOV_LICENCE } as const;

export const WBGT_SOURCE: WbgtSource = { kind: "wbgt", id: "datagov.wbgt", label: "Heat stress (WBGT)", ...nea, path: "/weather?api=wbgt", metric: "wbgt", pollSeconds: 900 };
export const PSI_SOURCE: RegionSource = { kind: "region", id: "datagov.psi", label: "PSI", ...nea, path: "/psi", metric: "psi_24h", readingKey: "psi_twenty_four_hourly", pollSeconds: 1800 };
export const PM25_SOURCE: RegionSource = { kind: "region", id: "datagov.pm25", label: "PM2.5", ...nea, path: "/pm25", metric: "pm25_1h", readingKey: "pm25_one_hourly", pollSeconds: 1800 };
export const UV_SOURCE: UvSource = { kind: "uv", id: "datagov.uv", label: "UV index", ...nea, path: "/uv", metric: "uv_index", pollSeconds: 1800 };
export const FLOOD_SOURCE: FloodSource = { kind: "flood", id: "datagov.flood-alerts", label: "Flood alerts", agency: "PUB", licence: DATAGOV_LICENCE, path: "/weather/flood-alerts", pollSeconds: 600 };

export const ALL_SOURCES: SourceDefinition[] = [...STATION_SOURCES, LIGHTNING_SOURCE, WBGT_SOURCE, UV_SOURCE, PSI_SOURCE, PM25_SOURCE, FLOOD_SOURCE];

/**
 * Slower sources share the two existing crons, on minutes that spread the calls out: without a key data.gov.sg
 * allows 6 calls per 10 s. Hourly values appear about 15 min past the hour, hence :20 and :50.
 * Flood alerts ride the lightning cron on a minute the station cron never uses; one response covers 50 min.
 */
const SLOW: { minutes: number[]; sources: SourceDefinition[] }[] = [
  { minutes: [10, 25, 40, 55], sources: [WBGT_SOURCE] },
  { minutes: [15, 45], sources: [UV_SOURCE] },
  { minutes: [20, 50], sources: [PSI_SOURCE, PM25_SOURCE] },
];

/** Which sources a cron expression from wrangler.jsonc runs at a given tick. */
export function sourcesForCron(cron: string, scheduledTime: number): SourceDefinition[] {
  const minute = new Date(scheduledTime).getUTCMinutes();
  if (cron === "*/2 * * * *") return minute % 10 === 4 ? [LIGHTNING_SOURCE, FLOOD_SOURCE] : [LIGHTNING_SOURCE];
  if (cron === "*/5 * * * *") return [...STATION_SOURCES, ...SLOW.filter((s) => s.minutes.includes(minute)).flatMap((s) => s.sources)];
  return [];
}

/** Retention runs once an hour, on the station cron's top-of-the-hour tick. */
export function isRetentionTick(cron: string, scheduledTime: number): boolean {
  return cron === "*/5 * * * *" && new Date(scheduledTime).getUTCMinutes() === 0;
}
