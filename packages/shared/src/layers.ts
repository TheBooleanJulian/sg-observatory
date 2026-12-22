/**
 * The map layer registry. Every toggleable layer is declared here once; the sidebar,
 * the map and (later) the API's layer filter all read from it.
 *
 * `status: "pending"` marks a layer whose connector is not built yet. Those layers are
 * listed so the structure is visible, but they cannot be switched on and never render
 * placeholder data.
 */

export type LayerCategoryId =
  | "basemap"
  | "weather"
  | "water-flooding"
  | "heat-solar"
  | "air-quality"
  | "air-traffic"
  | "environmental-health";

export interface LayerCategory {
  id: LayerCategoryId;
  label: string;
}

export const LAYER_CATEGORIES: LayerCategory[] = [
  { id: "basemap", label: "Base map" },
  { id: "weather", label: "Weather" },
  { id: "water-flooding", label: "Water and flooding" },
  { id: "heat-solar", label: "Heat and solar" },
  { id: "air-quality", label: "Air quality" },
  { id: "environmental-health", label: "Environmental health" },
  { id: "air-traffic", label: "Air traffic" },
];

/** "panel" layers are single national values: real data, shown in the panels, never drawn on the map. */
export type LayerStatus = "available" | "pending" | "panel";

export interface MapLayerDefinition {
  id: string;
  label: string;
  category: LayerCategoryId;
  enabledByDefault: boolean;
  /** Map source id the layer draws from. */
  source: string;
  /** MapLibre style layer ids this toggle shows and hides. */
  styleLayers: string[];
  minZoom?: number;
  maxZoom?: number;
  status: LayerStatus;
  /** For pending layers: the development phase that delivers the connector. */
  phase?: number;
  /** For pending layers: what stands in the way, when it is not just time. */
  note?: string;
  /** Where the data comes from, shown in the UI. */
  attribution: string;
}

const OSM = "OpenStreetMap contributors via OpenMapTiles / OpenFreeMap";
const OPEN_METEO = "ECMWF forecast via Open-Meteo.com, CC BY 4.0";
const DATAGOV = "data.gov.sg (NEA / PUB), Singapore Open Data Licence";

export const LAYER_REGISTRY: MapLayerDefinition[] = [
  // Base map: live in Phase 1.
  { id: "buildings", label: "3D buildings", category: "basemap", enabledByDefault: true, source: "omt", styleLayers: ["building-flat", "building-3d", "building-outline", "building-selected"], minZoom: 13, status: "available", attribution: OSM },
  { id: "roads", label: "Roads and expressways", category: "basemap", enabledByDefault: true, source: "omt", styleLayers: ["road-minor", "road-major-casing", "road-major", "road-expressway-casing", "road-expressway", "rail"], status: "available", attribution: OSM },
  { id: "green", label: "Parks and green space", category: "basemap", enabledByDefault: true, source: "omt", styleLayers: ["landcover-green", "park"], status: "available", attribution: OSM },
  { id: "water", label: "Reservoirs and waterways", category: "basemap", enabledByDefault: true, source: "omt", styleLayers: ["water", "waterway"], status: "available", attribution: OSM },
  { id: "boundaries", label: "National boundaries", category: "basemap", enabledByDefault: true, source: "omt", styleLayers: ["boundary-national"], status: "available", attribution: OSM },
  { id: "labels", label: "Place and road names", category: "basemap", enabledByDefault: true, source: "omt", styleLayers: ["label-road", "label-water", "label-place-minor", "label-place-major"], status: "available", attribution: OSM },

  // Environmental layers. Phase 2 ones are drawn from /api/v1; the rest arrive in later phases.
  { id: "temperature", label: "Air temperature", category: "weather", enabledByDefault: true, source: "api", styleLayers: ["obs-temperature-circle", "obs-temperature-label"], status: "available", phase: 2, attribution: DATAGOV },
  { id: "rainfall", label: "Rainfall (5-min)", category: "weather", enabledByDefault: true, source: "api", styleLayers: ["obs-rainfall-circle", "obs-rainfall-label"], status: "available", phase: 2, attribution: DATAGOV },
  { id: "humidity", label: "Relative humidity", category: "weather", enabledByDefault: false, source: "api", styleLayers: ["obs-humidity-label"], status: "available", phase: 2, attribution: DATAGOV },
  { id: "dew-point", label: "Dew point", category: "weather", enabledByDefault: false, source: "api", styleLayers: ["obs-dew-point-label"], status: "available", phase: 5, attribution: `Calculated from ${DATAGOV}` },
  { id: "wind", label: "Wind", category: "weather", enabledByDefault: true, source: "api", styleLayers: ["obs-wind-arrow", "obs-wind-label"], status: "available", phase: 2, attribution: `${DATAGOV}; ${OPEN_METEO}` },
  { id: "pressure", label: "Air pressure isolines", category: "weather", enabledByDefault: false, source: "regional", styleLayers: ["pressure-line", "pressure-label"], status: "available", phase: 5, attribution: OPEN_METEO },
  { id: "lightning", label: "Lightning (last 30 min)", category: "weather", enabledByDefault: true, source: "api", styleLayers: ["obs-lightning-point"], status: "available", phase: 2, attribution: DATAGOV },
  { id: "radar", label: "Weather radar", category: "weather", enabledByDefault: false, source: "regional", styleLayers: ["radar"], status: "available", phase: 5, attribution: "RainViewer" },
  { id: "flood-alerts", label: "PUB flood alerts", category: "water-flooding", enabledByDefault: true, source: "api", styleLayers: ["obs-flood-halo", "obs-flood-point", "obs-flood-label"], status: "available", phase: 3, attribution: DATAGOV },
  { id: "flood-prone", label: "Flood-prone areas", category: "water-flooding", enabledByDefault: false, source: "api", styleLayers: [], status: "pending", phase: 3, note: "PUB publishes yearly totals only, no locations", attribution: "PUB via data.gov.sg" },
  { id: "coastal", label: "Coastal water level", category: "water-flooding", enabledByDefault: false, source: "api", styleLayers: [], status: "pending", phase: 5, note: "No open real-time source found", attribution: "Provider to be confirmed" },
  { id: "wbgt", label: "Heat stress (WBGT)", category: "heat-solar", enabledByDefault: false, source: "api", styleLayers: ["obs-wbgt-circle", "obs-wbgt-label"], status: "available", phase: 3, attribution: DATAGOV },
  { id: "uv", label: "UV index", category: "heat-solar", enabledByDefault: false, source: "api", styleLayers: [], status: "panel", phase: 3, attribution: DATAGOV },
  { id: "psi", label: "PSI (24-hour)", category: "air-quality", enabledByDefault: false, source: "api", styleLayers: ["obs-psi-label"], status: "available", phase: 3, attribution: DATAGOV },
  { id: "pm25", label: "PM2.5 (1-hour)", category: "air-quality", enabledByDefault: false, source: "api", styleLayers: ["obs-pm25-label"], status: "available", phase: 3, attribution: DATAGOV },
  { id: "fire-hotspots", label: "Regional fire hotspots", category: "air-quality", enabledByDefault: false, source: "regional", styleLayers: ["fire-point"], status: "available", phase: 5, attribution: "NASA FIRMS (VIIRS)" },
  { id: "dengue", label: "Dengue clusters", category: "environmental-health", enabledByDefault: false, source: "regional", styleLayers: ["dengue-fill", "dengue-outline", "dengue-label"], status: "available", phase: 5, attribution: "NEA via data.gov.sg, Singapore Open Data Licence" },
  { id: "flights", label: "Flights", category: "air-traffic", enabledByDefault: false, source: "regional", styleLayers: ["flight-plane", "flight-label"], status: "available", phase: 5, attribution: "adsb.lol, ODbL 1.0" },
];

export function layersInCategory(category: LayerCategoryId, registry = LAYER_REGISTRY) {
  return registry.filter((layer) => layer.category === category);
}

/** The visibility map a fresh session starts with. Pending layers are always off. */
export function defaultVisibility(registry = LAYER_REGISTRY): Record<string, boolean> {
  return Object.fromEntries(
    registry.map((layer) => [layer.id, layer.status === "available" && layer.enabledByDefault]),
  );
}

/** Applies a toggle, refusing to switch on a layer that has no data behind it. */
export function toggleLayer(
  visibility: Record<string, boolean>,
  id: string,
  registry = LAYER_REGISTRY,
): Record<string, boolean> {
  const layer = registry.find((l) => l.id === id);
  if (!layer || layer.status !== "available") return visibility;
  return { ...visibility, [id]: !visibility[id] };
}

/** Sets every available layer in a category on or off. */
export function setCategory(
  visibility: Record<string, boolean>,
  category: LayerCategoryId,
  on: boolean,
  registry = LAYER_REGISTRY,
): Record<string, boolean> {
  const next = { ...visibility };
  for (const layer of layersInCategory(category, registry)) {
    if (layer.status === "available") next[layer.id] = on;
  }
  return next;
}
