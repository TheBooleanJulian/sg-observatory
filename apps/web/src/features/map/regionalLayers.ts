import type { Feature, FeatureCollection } from "geojson";
import { carryForward, isobars, fieldAt, gridTime, type DengueResponse, type FiresResponse, type FlightsResponse, type ForecastGrid } from "@sg-observatory/shared";

const collection = (features: Feature[]): FeatureCollection => ({ type: "FeatureCollection", features });

/** Isobars at one moment. Whole hectopascals are drawn stronger. */
export function pressureFeatures(grid: ForecastGrid | undefined, at: Date): FeatureCollection {
  const t = grid && gridTime(grid, at);
  if (!t) return collection([]);
  return collection(
    isobars(grid, fieldAt(grid.pressure, t)).map(({ hPa, line }) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: line },
      properties: { label: `${hPa} hPa`, major: Number.isInteger(hPa) },
    })),
  );
}

/** "FL350" above the transition altitude, feet below it, as air traffic control would say it. */
export function altitudeLabel(ft: number | null, onGround: boolean): string {
  if (onGround) return "On ground";
  if (ft === null) return "Altitude not sent";
  return ft >= 11_000 ? `FL${String(Math.round(ft / 100)).padStart(3, "0")}` : `${Math.round(ft / 100) * 100} ft`;
}

/** Aircraft at `now`, carried forward along their track since the last answer. */
export function flightFeatures(res: FlightsResponse | undefined, now: Date): FeatureCollection {
  const elapsed = res ? (now.getTime() - Date.parse(res.fetchedAt)) / 1000 : 0;
  return collection(
    (res?.aircraft ?? []).map((a) => ({ a, at: carryForward(a, elapsed) })).map(({ a, at }) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [at.lon, at.lat] },
      properties: {
        id: a.hex,
        track: a.track ?? 0,
        ground: a.onGround,
        label: `${a.callsign ?? a.registration ?? a.hex.toUpperCase()}\n${altitudeLabel(a.altitudeFt, a.onGround)}`,
      },
    })),
  );
}

export function dengueFeatures(res: DengueResponse | undefined): FeatureCollection {
  return collection(
    (res?.clusters ?? []).map((c) => ({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: c.rings },
      properties: { id: c.id, locality: c.locality, cases: c.cases, updatedAt: c.updatedAt ?? "", label: `${c.cases} cases` },
    })),
  );
}

/** Hotspots seen by `at`: replay never shows one before a satellite passed. */
export function fireFeatures(res: FiresResponse | undefined, at: Date): FeatureCollection {
  return collection(
    (res?.hotspots ?? [])
      .filter((h) => Date.parse(h.observedAt) <= at.getTime())
      .map((h, i) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [h.lon, h.lat] },
        properties: { id: `fire-${i}`, observedAt: h.observedAt, confidence: h.confidence, frpMw: h.frpMw ?? -1, satellite: h.satellite },
      })),
  );
}
