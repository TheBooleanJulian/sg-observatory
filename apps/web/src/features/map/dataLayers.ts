import type { Feature, FeatureCollection, Point as GeoPoint } from "geojson";
import type {
  ExpressionSpecification,
  GeoJSONSourceSpecification,
  LayerSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";
import { bandOf, type FloodMessage, type Freshness, type LatestResponse, type LightningResponse } from "@sg-observatory/shared";
import { mapPalette, type MapPalette, type Theme } from "../../styles/palette";

/**
 * Environmental data layers drawn from /api/v1. Each starts as an empty GeoJSON source and is filled by
 * MapView when readings arrive, so nothing is ever drawn that the API did not return.
 *
 * Colour rules (dataviz method): magnitudes use one hue, light→dark (rain blue, heat orange); every value is
 * also printed as text in ink, so colour is never the only carrier; staleness lowers opacity and is spelled
 * out in the info panel.
 */

const FONT = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Bold"];
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

export const DATA_SOURCE_IDS = {
  temperature: "obs-temperature",
  rainfall: "obs-rainfall",
  humidity: "obs-humidity",
  wind: "obs-wind",
  lightning: "obs-lightning",
  wbgt: "obs-wbgt",
  psi: "obs-psi",
  pm25: "obs-pm25",
  floods: "obs-floods",
  dewPoint: "obs-dew-point",
  pressure: "pressure",
  flights: "flights",
  dengue: "dengue",
  fires: "fires",
  selection: "obs-selection",
} as const;

export const WIND_ARROW_IMAGE = "wind-arrow";
export const BOLT_IMAGE = "bolt";
export const FLAME_IMAGE = "flame";
export const PLANE_IMAGE = "plane";

/** Below this zoom the station values would pile up on one another. */
const STATION_MIN_ZOOM = 8.5;

type Stops = [number, string][];

/**
 * Sequential, one hue each; stops are [value, colour] and the legend reads the same arrays. Low values recede into
 * the surface, so the dark ramps run dark to bright and the light ones light to dark. Both dark ramps pass the
 * dataviz ordinal check on #0b0e1a. These are data encodings, not interface colours.
 */
export const TEMPERATURE_RAMP: Record<Theme, Stops> = {
  dark: [[24, "#7a3a1c"], [27, "#b9471a"], [30, "#e76624"], [33, "#f7a072"], [36, "#fde0cf"]],
  light: [[24, "#fde0cf"], [27, "#f7a072"], [30, "#e76624"], [33, "#b9471a"], [36, "#7d2c0d"]],
};
export const RAIN_RAMP: Record<Theme, Stops> = {
  dark: [[0.1, "#1d4f91"], [1, "#257de0"], [5, "#6aabf1"], [20, "#b6d5f8"]],
  light: [[0.1, "#b6d5f8"], [1, "#6aabf1"], [5, "#257de0"], [20, "#0f4a96"]],
};

const ramp = (stops: [number, string][]): ExpressionSpecification =>
  ["interpolate", ["linear"], ["get", "value"], ...stops.flat()] as ExpressionSpecification;
const zr = (...stops: (number | ExpressionSpecification)[]): ExpressionSpecification =>
  ["interpolate", ["linear"], ["zoom"], ...stops] as ExpressionSpecification;

const credit = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const OPEN_METEO = `${credit("https://open-meteo.com/", "Weather data by Open-Meteo.com")} (CC BY 4.0)`;

/** Credits the licences ask for. The map shows each one while its layer is on, also on phones, where the legend is hidden. */
const CREDITS: Partial<Record<string, string>> = {
  [DATA_SOURCE_IDS.wind]: OPEN_METEO,
  [DATA_SOURCE_IDS.pressure]: OPEN_METEO,
  [DATA_SOURCE_IDS.flights]: `Flights: ${credit("https://adsb.fi/", "adsb.fi")}, ${credit("https://adsb.lol/", "adsb.lol")} (ODbL)`,
  [DATA_SOURCE_IDS.fires]: credit("https://firms.modaps.eosdis.nasa.gov/", "NASA FIRMS"),
};

export function dataSources(): Record<string, GeoJSONSourceSpecification> {
  return Object.fromEntries(
    Object.values(DATA_SOURCE_IDS).map((id) => [id, { type: "geojson", data: EMPTY, promoteId: "id", ...(CREDITS[id] && { attribution: CREDITS[id] }) }]),
  );
}

const labelPaintFor = (palette: MapPalette): SymbolLayerSpecification["paint"] => ({
  "text-color": palette.text,
  "text-halo-color": palette.halo,
  "text-halo-width": 1.6,
  "text-opacity": ["get", "opacity"],
});

export function dataLayers(theme: Theme): LayerSpecification[] {
  const palette = mapPalette(theme);
  const labelPaint = labelPaintFor(palette);
  return [
    // Regional layers sit under the station readings.
    {
      id: "dengue-fill", type: "fill", source: DATA_SOURCE_IDS.dengue,
      paint: { "fill-color": palette.live, "fill-opacity": ["interpolate", ["linear"], ["get", "cases"], 2, 0.15, 50, 0.5] },
    },
    { id: "dengue-outline", type: "line", source: DATA_SOURCE_IDS.dengue, paint: { "line-color": palette.live, "line-width": 1.5 } },
    {
      id: "dengue-label", type: "symbol", source: DATA_SOURCE_IDS.dengue, minzoom: 11,
      layout: { "text-field": ["get", "label"], "text-font": FONT_BOLD, "text-size": 11 },
      paint: { "text-color": palette.text, "text-halo-color": palette.halo, "text-halo-width": 1.6 },
    },
    {
      id: "pressure-line", type: "line", source: DATA_SOURCE_IDS.pressure,
      layout: { "line-join": "round" },
      paint: { "line-color": palette.text, "line-width": ["case", ["get", "major"], 1.6, 0.8], "line-opacity": ["case", ["get", "major"], 0.8, 0.5] },
    },
    {
      id: "pressure-label", type: "symbol", source: DATA_SOURCE_IDS.pressure,
      layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": ["get", "label"], "text-font": FONT, "text-size": 11 },
      paint: { "text-color": palette.text, "text-halo-color": palette.halo, "text-halo-width": 2 },
    },
    {
      id: "fire-point", type: "symbol", source: DATA_SOURCE_IDS.fires,
      layout: { "icon-image": FLAME_IMAGE, "icon-size": zr(6, 0.6, 12, 0.95), "icon-allow-overlap": true, "icon-ignore-placement": true },
    },
    // The selected station or strike: an accent ring under the data marks.
    {
      id: "obs-selection-ring", type: "circle", source: DATA_SOURCE_IDS.selection,
      paint: {
        "circle-radius": zr(10, 11, 15, 17),
        "circle-color": "rgba(0,0,0,0)",
        "circle-stroke-color": palette.accent,
        "circle-stroke-width": 3,
      },
    },
    // Rainfall: 92 stations. A dry station is a real 0 mm: a small grey ring, labelled only when zoomed in.
    {
      id: "obs-rainfall-circle", type: "circle", source: DATA_SOURCE_IDS.rainfall, minzoom: STATION_MIN_ZOOM,
      paint: {
        // Zoom must be the outermost expression (MapLibre allows one zoom curve), so the wet/dry split sits inside.
        "circle-radius": zr(10, ["case", [">", ["get", "value"], 0], 4, 2.5], 15, ["case", [">", ["get", "value"], 0], 9, 5]),
        "circle-color": ["case", [">", ["get", "value"], 0], ramp(RAIN_RAMP[theme]), palette.ring],
        "circle-stroke-color": ["case", [">", ["get", "value"], 0], palette.ring, palette.neutralMark],
        "circle-stroke-width": ["case", [">", ["get", "value"], 0], 2, 1.2],
        "circle-opacity": ["get", "opacity"],
        "circle-stroke-opacity": ["get", "opacity"],
      },
    },
    {
      id: "obs-rainfall-label", type: "symbol", source: DATA_SOURCE_IDS.rainfall, minzoom: STATION_MIN_ZOOM,
      filter: ["any", [">", ["get", "value"], 0], [">=", ["zoom"], 13]],
      layout: { "text-field": ["get", "label"], "text-font": FONT, "text-size": 11, "text-anchor": "top", "text-offset": [0, 0.9] },
      paint: labelPaint,
    },

    // Temperature: 18 stations, shared with humidity and wind, so each layer labels on a different side.
    {
      id: "obs-temperature-circle", type: "circle", source: DATA_SOURCE_IDS.temperature, minzoom: STATION_MIN_ZOOM,
      paint: {
        "circle-radius": zr(10, 6, 15, 11),
        "circle-color": ramp(TEMPERATURE_RAMP[theme]),
        "circle-stroke-color": palette.ring,
        "circle-stroke-width": 2,
        "circle-opacity": ["get", "opacity"],
        "circle-stroke-opacity": ["get", "opacity"],
      },
    },
    {
      id: "obs-temperature-label", type: "symbol", source: DATA_SOURCE_IDS.temperature, minzoom: STATION_MIN_ZOOM,
      layout: { "text-field": ["get", "label"], "text-font": FONT_BOLD, "text-size": 12, "text-anchor": "bottom", "text-offset": [0, -1.1], "text-allow-overlap": true },
      paint: labelPaint,
    },
    {
      id: "obs-humidity-label", type: "symbol", source: DATA_SOURCE_IDS.humidity, minzoom: STATION_MIN_ZOOM,
      layout: { "text-field": ["get", "label"], "text-font": FONT, "text-size": 11, "text-anchor": "top", "text-offset": [0, 1.1], "text-allow-overlap": true },
      paint: labelPaint,
    },
    {
      id: "obs-dew-point-label", type: "symbol", source: DATA_SOURCE_IDS.dewPoint, minzoom: STATION_MIN_ZOOM,
      layout: { "text-field": ["get", "label"], "text-font": FONT, "text-size": 11, "text-anchor": "right", "text-offset": [-1.1, 0], "text-allow-overlap": true },
      paint: labelPaint,
    },
    {
      id: "obs-wind-arrow", type: "symbol", source: DATA_SOURCE_IDS.wind, minzoom: STATION_MIN_ZOOM,
      filter: ["has", "dirTo"],
      layout: {
        "icon-image": WIND_ARROW_IMAGE,
        "icon-rotate": ["get", "dirTo"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-size": ["interpolate", ["linear"], ["coalesce", ["get", "speed"], 0], 0, 0.55, 8, 1.15],
      },
      paint: { "icon-color": palette.text, "icon-opacity": ["get", "opacity"] },
    },
    {
      id: "obs-wind-label", type: "symbol", source: DATA_SOURCE_IDS.wind, minzoom: STATION_MIN_ZOOM,
      filter: ["has", "speed"],
      layout: { "text-field": ["get", "label"], "text-font": FONT, "text-size": 11, "text-anchor": "left", "text-offset": [1.3, 0], "text-optional": true },
      paint: labelPaint,
    },

    // Heat stress: coloured by advisory level, and the level is printed beside the value.
    {
      id: "obs-wbgt-circle", type: "circle", source: DATA_SOURCE_IDS.wbgt, minzoom: STATION_MIN_ZOOM,
      paint: {
        "circle-radius": zr(10, 5, 15, 10),
        "circle-color": ["match", ["get", "level"], 0, palette.ok, 1, palette.warn, palette.bad],
        "circle-stroke-color": palette.ring,
        "circle-stroke-width": 2,
        "circle-opacity": ["get", "opacity"],
        "circle-stroke-opacity": ["get", "opacity"],
      },
    },
    {
      id: "obs-wbgt-label", type: "symbol", source: DATA_SOURCE_IDS.wbgt, minzoom: STATION_MIN_ZOOM,
      layout: { "text-field": ["get", "label"], "text-font": FONT_BOLD, "text-size": 11, "text-anchor": "top", "text-offset": [0, 0.8], "text-optional": true },
      paint: labelPaint,
    },

    // PSI and PM2.5 are regional values: text at the region's label anchor, with no dot that would look like a sensor.
    {
      id: "obs-psi-label", type: "symbol", source: DATA_SOURCE_IDS.psi, minzoom: STATION_MIN_ZOOM,
      layout: { "text-field": ["get", "label"], "text-font": FONT_BOLD, "text-size": 14, "text-anchor": "bottom", "text-offset": [0, -0.2], "text-allow-overlap": true },
      paint: labelPaint,
    },
    {
      id: "obs-pm25-label", type: "symbol", source: DATA_SOURCE_IDS.pm25, minzoom: STATION_MIN_ZOOM,
      layout: { "text-field": ["get", "label"], "text-font": FONT_BOLD, "text-size": 14, "text-anchor": "top", "text-offset": [0, 0.2], "text-allow-overlap": true },
      paint: labelPaint,
    },

    // Lightning: strikes from the last 30 minutes, fading with age. Includes strikes over Johor and Riau,
    // which the source reports too.
    {
      id: "obs-lightning-point", type: "symbol", source: DATA_SOURCE_IDS.lightning,
      layout: { "icon-image": BOLT_IMAGE, "icon-size": zr(7, 0.5, 11, 0.75, 15, 1), "icon-allow-overlap": true, "icon-ignore-placement": true },
      paint: { "icon-opacity": ["get", "opacity"] },
    },

    // Aircraft. Those on the ground appear only close up, where Changi's stands can be told apart.
    {
      id: "flight-plane", type: "symbol", source: DATA_SOURCE_IDS.flights,
      filter: ["any", ["!", ["get", "ground"]], [">=", ["zoom"], 12]],
      layout: {
        "icon-image": PLANE_IMAGE, "icon-size": zr(6, 0.6, 12, 0.95), "icon-rotate": ["get", "track"], "icon-rotation-alignment": "map",
        "icon-allow-overlap": true, "icon-ignore-placement": true,
      },
      paint: { "icon-color": ["case", ["get", "ground"], palette.textMuted, palette.accent], "icon-halo-color": palette.halo, "icon-halo-width": 1.5 },
    },
    {
      id: "flight-label", type: "symbol", source: DATA_SOURCE_IDS.flights, minzoom: 8,
      filter: ["any", ["!", ["get", "ground"]], [">=", ["zoom"], 14]],
      layout: { "text-field": ["get", "label"], "text-font": FONT, "text-size": 10.5, "text-anchor": "left", "text-justify": "left", "text-offset": [1.3, 0] },
      paint: { "text-color": palette.text, "text-halo-color": palette.halo, "text-halo-width": 1.6 },
    },

    // Flood alerts, on top: the centre PUB gives, never an outline of flooded ground.
    {
      id: "obs-flood-halo", type: "circle", source: DATA_SOURCE_IDS.floods,
      paint: { "circle-radius": zr(10, 16, 15, 30), "circle-color": palette.bad, "circle-opacity": 0.25 },
    },
    {
      id: "obs-flood-point", type: "circle", source: DATA_SOURCE_IDS.floods,
      paint: { "circle-radius": zr(10, 7, 15, 11), "circle-color": palette.bad, "circle-stroke-color": palette.ring, "circle-stroke-width": 2 },
    },
    {
      id: "obs-flood-label", type: "symbol", source: DATA_SOURCE_IDS.floods,
      layout: { "text-field": ["get", "label"], "text-font": FONT_BOLD, "text-size": 12, "text-anchor": "top", "text-offset": [0, 1.3], "text-max-width": 14, "text-allow-overlap": true },
      paint: { "text-color": palette.text, "text-halo-color": palette.halo, "text-halo-width": 1.8 },
    },
  ];
}

export const CLICKABLE_DATA_LAYERS = [
  "obs-flood-point",
  "obs-wbgt-circle",
  "obs-psi-label",
  "obs-pm25-label",
  "obs-temperature-circle",
  "obs-rainfall-circle",
  "obs-wind-arrow",
  "obs-lightning-point",
  "flight-plane",
  "fire-point",
];

// ── Response → GeoJSON ────────────────────────────────────────────────────────────────────────────

const OPACITY: Record<Freshness, number> = { fresh: 1, delayed: 0.75, stale: 0.4, unavailable: 0 };

type Point = Feature<GeoPoint, Record<string, string | number>>;

const fmt = (v: number, digits: number) => v.toFixed(digits);

export function stationFeatures(res: LatestResponse | undefined, label: (v: number) => string): FeatureCollection {
  if (!res) return EMPTY;
  const features: Point[] = res.readings
    // National values have no position and are never drawn.
    .filter((r) => r.freshness !== "unavailable" && r.lat !== null && r.lon !== null)
    .map((r) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [r.lon!, r.lat!] },
      properties: {
        id: r.stationExternalId,
        name: r.stationName,
        value: r.value,
        level: bandOf(res.metric, r.value)?.level ?? 0,
        label: label(r.value),
        observedAt: r.observedAt,
        freshness: r.freshness,
        opacity: OPACITY[r.freshness],
      },
    }));
  return { type: "FeatureCollection", features };
}

export const LABELS = {
  temperature: (v: number) => `${fmt(v, 1)}°`,
  rainfall: (v: number) => `${fmt(v, 1)} mm`,
  humidity: (v: number) => `${fmt(v, 0)}%`,
  dewPoint: (v: number) => `dew ${fmt(v, 1)}°`,
  wbgt: (v: number) => `${fmt(v, 1)} ${bandOf("wbgt", v)?.label ?? ""}`,
  psi: (v: number) => `PSI ${fmt(v, 0)}\n${bandOf("psi_24h", v)?.label ?? ""}`,
  pm25: (v: number) => `PM2.5 ${fmt(v, 0)}\n${bandOf("pm25_1h", v)?.label ?? ""}`,
};

/** Joins speed and direction by station. A station with only one of them shows only that one. */
export function windFeatures(speed: LatestResponse | undefined, direction: LatestResponse | undefined): FeatureCollection {
  const byStation = new Map<string, Point>();
  const base = (r: LatestResponse["readings"][number]): Point => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [r.lon!, r.lat!] }, // stations always have a position
    properties: { id: r.stationExternalId, name: r.stationName, observedAt: r.observedAt, freshness: r.freshness, opacity: OPACITY[r.freshness] },
  });
  for (const r of speed?.readings ?? []) {
    if (r.freshness === "unavailable") continue;
    const f = base(r);
    f.properties.speed = r.value;
    f.properties.label = `${fmt(r.value, 1)} m/s`;
    byStation.set(r.stationExternalId, f);
  }
  for (const r of direction?.readings ?? []) {
    if (r.freshness === "unavailable") continue;
    const f = byStation.get(r.stationExternalId) ?? base(r);
    // The source gives the direction the wind comes FROM; the arrow points where it blows TO.
    f.properties.dirFrom = r.value;
    f.properties.dirTo = (r.value + 180) % 360;
    // The arrow is as old as its older reading.
    if (OPACITY[r.freshness] < Number(f.properties.opacity)) f.properties.opacity = OPACITY[r.freshness];
    byStation.set(r.stationExternalId, f);
  }
  return { type: "FeatureCollection", features: [...byStation.values()] };
}

export function lightningFeatures(res: LightningResponse | undefined, now: Date): FeatureCollection {
  if (!res) return EMPTY;
  const windowMs = res.windowMinutes * 60_000;
  const features: Point[] = res.strikes.map((s, i) => {
    const ageMs = Math.max(0, now.getTime() - Date.parse(s.observedAt));
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      properties: {
        id: `${s.observedAt}-${i}`,
        observedAt: s.observedAt,
        type: s.type,
        text: s.text,
        opacity: Math.max(0.25, 1 - ageMs / windowMs),
      },
    };
  });
  return { type: "FeatureCollection", features };
}

/** Alerts PUB gave no coordinates for are listed in the panel instead. */
export function floodFeatures(alerts: FloodMessage[] | undefined): FeatureCollection {
  const features: Point[] = (alerts ?? [])
    .filter((a) => a.lat !== null && a.lon !== null)
    .map((a) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [a.lon!, a.lat!] },
      properties: { id: a.identifier, label: `Flood: ${a.area.replace(/, Singapore$/, "")}` },
    }));
  return { type: "FeatureCollection", features };
}

/** An up-pointing arrow drawn once into an SDF image, so icon-color can tint it. */
export function windArrowImage(size = 32): { width: number; height: number; data: Uint8Array } {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  const c = size / 2;
  ctx.moveTo(c, 2); // tip
  ctx.lineTo(c + size * 0.3, size * 0.45);
  ctx.lineTo(c + size * 0.09, size * 0.45);
  ctx.lineTo(c + size * 0.09, size - 3);
  ctx.lineTo(c - size * 0.09, size - 3);
  ctx.lineTo(c - size * 0.09, size * 0.45);
  ctx.lineTo(c - size * 0.3, size * 0.45);
  ctx.closePath();
  ctx.fill();
  const { data } = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(data.buffer) };
}

export function selectionFeature(lngLat: [number, number] | null): FeatureCollection {
  if (!lngLat) return EMPTY;
  return { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: lngLat }, properties: { id: "selected" } }] };
}
