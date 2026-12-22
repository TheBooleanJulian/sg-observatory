# Source API schemas (as observed)

These shapes come from real responses captured on 2026-12-21, plus one lightning record from 2025-11-20.
Connectors validate against these with Zod (Phase 2). The endpoints fall into **five distinct families**,
so one generic schema won't do.

All envelopes are `{ code: number, data: …, errorMsg: string }`. `code: 0` means success. Errors look like
`{ code: 28, name: "NOT_FOUND", data: null, errorMsg: "Route not found" }`. Timestamps are ISO 8601 with a
`+08:00` offset. Store them as `timestamptz` and keep the offset in raw metadata.

## Family A: station readings
`/air-temperature`, `/rainfall`, `/relative-humidity`, `/wind-speed`, `/wind-direction`

```ts
data: {
  stations: { id: string; deviceId: string; name: string; location: { latitude: number; longitude: number } }[];
  readings: { timestamp: string; data: { stationId: string; value: number }[] }[];
  readingType: string;   // "DBT 1M F", "TB1 Rainfall 5 Minute Total F", "RH 1M F", "Wind Speed AVG(S)10M M1M", …
  readingUnit: string;   // "deg C", "mm", "percentage", "knots", "degrees"
  paginationToken?: string; // only with ?date=
}
```

- A station can appear in `stations` and be missing from `readings[].data`. That is **missing**, not zero.
- Station names are sometimes just the id (`"S910"`). Keep the id as the key and the name as a label.
- Coordinates can change slightly between days (S219: 1.37998 → 1.37999). Station location is versioned
  by observation date, not overwritten.

## Family B: regional air quality
`/psi`, `/pm25`

```ts
data: {
  regionMetadata: { name: "north" | "south" | "east" | "west" | "central"; labelLocation: { latitude: number; longitude: number } }[];
  items: { date: string; updatedTimestamp: string; timestamp: string;
           readings: Record<string /* e.g. psi_twenty_four_hourly, pm25_one_hourly */, Partial<Record<"north"|"south"|"east"|"west"|"central"|"national", number>>> }[];
}
```

`labelLocation` is a label anchor, not a monitoring site. The map shows region values at label points or as
coloured region polygons from URA boundaries, and never as station markers.

## Family C: `weather?api=` records
`/weather?api=lightning`, `/weather?api=wbgt`, `/weather/flood-alerts`

```ts
data: {
  records: { datetime: string; updatedTimestamp: string; item: { type: "observation"; isStationData: boolean; readings: Reading[] } }[];
  paginationToken?: string;
}

// lightning (sampled 2025-11-20)
type LightningReading = { location: { latitude: string; longitude: string }; type: "C" | string; text: string /* "Cloud to Cloud" */; datetime: string /* ms precision */ };

// wbgt
type WbgtReading = { station: { id: string; name: string; townCenter: string }; location: { latitude: string; longitude: string };
                     wbgt: string /* "26.8" */; heatStress: "Low" | string /* other categories not yet observed */ };

// flood alerts: unknown. Every record sampled had readings: [].
```

- Numbers arrive as **strings** here. Parse them and reject anything that isn't finite.
- `/weather/flood-alerts` without a date returns the last 25 two-minute records plus a `paginationToken`.

## Family D: national / hourly
`/uv`

```ts
data: { records: { date: string; updatedTimestamp: string; timestamp: string; index: { hour: string; value: number }[] }[] }
```

## Family E: forecasts
`/two-hr-forecast` (snake_case):

```ts
data: { area_metadata: { name: string; label_location: { latitude: number; longitude: number } }[];
        items: { update_timestamp: string; timestamp: string; valid_period: { start: string; end: string; text: string };
                 forecasts: { area: string; forecast: string }[] }[] }
```

`/twenty-four-hr-forecast` (camelCase):

```ts
data: { records: { date: string; updatedTimestamp: string; timestamp: string;
  general: { forecast: { code: string; text: string }; relativeHumidity: { high: number; low: number; unit: string };
             temperature: { high: number; low: number; unit: string }; validPeriod: { start: string; end: string; text: string };
             wind: { direction: string; speed: { high: number; low: number } } };
  periods: { timePeriod: { start: string; end: string; text: string }; regions: Record<"north"|"south"|"east"|"west"|"central", { code: string; text: string }> }[] }[] }
```

## Normalised observation (target for every connector)

```ts
interface NormalisedObservation {
  sourceId: string;            // "datagov.air-temperature"
  stationExternalId?: string;  // "S109"; absent for regional/national values
  regionId?: string;           // "north" … for PSI/PM2.5
  metric: string;              // "air_temperature"
  value: number;               // SI where practical: m/s for wind, °C, mm, %
  unit: string;
  observedAt: string;          // source timestamp
  fetchedAt: string;           // our clock
  status: "observed" | "forecast" | "estimated";
  quality: "ok" | "suspect";
  location?: { lat: number; lon: number };
  metadata: Record<string, unknown>; // readingType, raw value, original unit
}
```

Dedup key: `(source_id, station_id|region, metric, observed_at)`.
