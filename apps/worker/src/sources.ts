import type { MetricId } from "@sg-observatory/shared";

const DATAGOV_LICENCE = "Singapore Open Data Licence";

export interface StationSource {
  kind: "station";
  id: string;
  label: string;
  agency: string;
  licence: string;
  path: string;
  metric: MetricId;
  /** The readingUnit the source must report. Anything else is refused, never guessed. */
  expectedUnit: string;
  unit: string;
  convert?: (raw: number) => number;
  pollSeconds: number;
}

export interface LightningSource {
  kind: "lightning";
  id: string;
  label: string;
  agency: string;
  licence: string;
  path: string;
  pollSeconds: number;
}

export type SourceDefinition = StationSource | LightningSource;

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

export const ALL_SOURCES: SourceDefinition[] = [...STATION_SOURCES, LIGHTNING_SOURCE];

/** Which sources a cron expression from wrangler.jsonc runs. */
export function sourcesForCron(cron: string): SourceDefinition[] {
  if (cron === "*/2 * * * *") return [LIGHTNING_SOURCE];
  if (cron === "*/5 * * * *") return STATION_SOURCES;
  return [];
}

/** Retention runs once an hour, on the station cron's top-of-the-hour tick. */
export function isRetentionTick(cron: string, scheduledTime: number): boolean {
  return cron === "*/5 * * * *" && new Date(scheduledTime).getUTCMinutes() === 0;
}
