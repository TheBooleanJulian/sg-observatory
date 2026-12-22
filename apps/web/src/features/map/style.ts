import type { StyleSpecification, ExpressionSpecification, Map as MlMap } from "maplibre-gl";
import { mapPalette, type Theme } from "../../styles/palette";
import { dataLayers, dataSources } from "./dataLayers";

/**
 * The base map, in the dark or light Unified UI theme. Vector tiles follow the OpenMapTiles schema, served free and keyless
 * by OpenFreeMap. Layer ids here are the ones the layer registry toggles.
 * docs/MAP_DATA.md has the plan for replacing this with a self-built Singapore extract.
 */

export const TILE_SOURCE_URL = "https://tiles.openfreemap.org/planet";
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const FONT = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Bold"];

/** One transparent pixel: what the radar layer shows until a frame is chosen. */
export const BLANK_TILE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

/** Linear zoom interpolation, written out once. */
const z = (...stops: number[]): ExpressionSpecification =>
  ["interpolate", ["exponential", 1.4], ["zoom"], ...stops] as ExpressionSpecification;

/** A feature id is needed for selection highlighting; OpenMapTiles buildings carry one. */
export const SELECTED_BUILDING_FILTER_NONE: ExpressionSpecification = ["==", ["id"], -1];

export function buildStyle(theme: Theme): StyleSpecification {
  const palette = mapPalette(theme);
  return {
    version: 8,
    name: `SG Observatory ${theme}`,
    glyphs: GLYPHS,
    sources: {
      omt: { type: "vector", url: TILE_SOURCE_URL },
      ...dataSources(),
      radar: { type: "raster", tiles: [BLANK_TILE], tileSize: 512, maxzoom: 7, attribution: '<a href="https://www.rainviewer.com/" target="_blank" rel="noopener">Weather data by RainViewer</a>' },
    },
    light: { anchor: "viewport", color: "#ffffff", intensity: 0.28, position: [1.4, 205, 35] },
    sky: {
      "sky-color": palette.sky,
      "horizon-color": palette.horizon,
      "fog-color": palette.horizon,
      "sky-horizon-blend": 0.6,
      "horizon-fog-blend": 0.8,
      "fog-ground-blend": 0.9,
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": palette.land } },

      // Land surface
      {
        id: "landuse-built", type: "fill", source: "omt", "source-layer": "landuse",
        filter: ["in", ["get", "class"], ["literal", ["industrial", "commercial", "retail", "railway"]]],
        paint: { "fill-color": palette.landuseBuilt, "fill-opacity": 0.7 },
      },
      {
        id: "landcover-green", type: "fill", source: "omt", "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["grass", "wood", "farmland", "wetland"]]],
        paint: { "fill-color": palette.park, "fill-opacity": z(8, 0.5, 14, 0.85) },
      },
      {
        id: "park", type: "fill", source: "omt", "source-layer": "park",
        paint: { "fill-color": palette.park, "fill-outline-color": palette.parkOutline },
      },

      // Water
      {
        id: "water", type: "fill", source: "omt", "source-layer": "water",
        filter: ["!=", ["get", "brunnel"], "tunnel"],
        paint: { "fill-color": palette.water },
      },
      {
        id: "waterway", type: "line", source: "omt", "source-layer": "waterway",
        filter: ["!=", ["get", "brunnel"], "tunnel"],
        paint: { "line-color": palette.waterLine, "line-width": z(10, 0.5, 16, 3) },
      },

      // Roads: minor < major < expressway, each with a casing for definition on a pale ground
      {
        id: "road-minor", type: "line", source: "omt", "source-layer": "transportation", minzoom: 13,
        filter: ["in", ["get", "class"], ["literal", ["minor", "service", "street", "tertiary"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": palette.road, "line-width": z(13, 0.5, 18, 9) },
      },
      {
        id: "road-major-casing", type: "line", source: "omt", "source-layer": "transportation", minzoom: 10,
        filter: ["in", ["get", "class"], ["literal", ["primary", "secondary", "trunk"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": palette.roadCasing, "line-width": z(10, 0.8, 18, 16) },
      },
      {
        id: "road-major", type: "line", source: "omt", "source-layer": "transportation", minzoom: 10,
        filter: ["in", ["get", "class"], ["literal", ["primary", "secondary", "trunk"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": palette.roadMajor, "line-width": z(10, 0.4, 18, 13) },
      },
      {
        id: "road-expressway-casing", type: "line", source: "omt", "source-layer": "transportation",
        filter: ["==", ["get", "class"], "motorway"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": palette.expresswayCasing, "line-width": z(9, 1, 18, 20) },
      },
      {
        id: "road-expressway", type: "line", source: "omt", "source-layer": "transportation",
        filter: ["==", ["get", "class"], "motorway"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": palette.expressway, "line-width": z(9, 0.6, 18, 16) },
      },
      {
        id: "rail", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12,
        filter: ["all", ["in", ["get", "class"], ["literal", ["rail", "transit"]]], ["!=", ["get", "brunnel"], "tunnel"]],
        paint: { "line-color": palette.rail, "line-width": z(12, 0.6, 18, 2.5), "line-dasharray": [3, 2] },
      },

      // Boundaries: the Singapore–Malaysia and Singapore–Indonesia lines, land and maritime
      {
        id: "boundary-national", type: "line", source: "omt", "source-layer": "boundary",
        filter: ["==", ["get", "admin_level"], 2],
        paint: { "line-color": palette.boundary, "line-width": z(8, 0.8, 14, 2), "line-dasharray": [4, 3] },
      },

      // Buildings: flat footprints when zoomed out, extruded from z14
      {
        id: "building-flat", type: "fill", source: "omt", "source-layer": "building", minzoom: 13, maxzoom: 14.5,
        paint: { "fill-color": palette.building, "fill-outline-color": palette.buildingOutline, "fill-opacity": z(13, 0, 13.6, 1) },
      },
      {
        id: "building-outline", type: "line", source: "omt", "source-layer": "building", minzoom: 15,
        paint: { "line-color": palette.buildingOutline, "line-width": 0.6 },
      },
      {
        id: "building-3d", type: "fill-extrusion", source: "omt", "source-layer": "building", minzoom: 14,
        filter: ["!=", ["get", "hide_3d"], true],
        paint: {
          "fill-extrusion-color": palette.building,
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, ["coalesce", ["get", "render_height"], 0]],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.92,
          "fill-extrusion-vertical-gradient": true,
        },
      },
      {
        id: "building-selected", type: "fill-extrusion", source: "omt", "source-layer": "building", minzoom: 14,
        filter: SELECTED_BUILDING_FILTER_NONE,
        paint: {
          "fill-extrusion-color": palette.accent,
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 0],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.85,
        },
      },

      // Weather radar: over the ground, under every name. RainViewer has no tiles beyond zoom 7, so it is soft close up.
      { id: "radar", type: "raster", source: "radar", paint: { "raster-opacity": 0.65, "raster-fade-duration": 0 } },

      // Labels
      {
        id: "label-water", type: "symbol", source: "omt", "source-layer": "water_name",
        layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "text-font": FONT, "text-size": 11, "text-letter-spacing": 0.08 },
        paint: { "text-color": palette.waterLabel, "text-halo-color": palette.water, "text-halo-width": 1 },
      },
      {
        id: "label-road", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 14,
        layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "text-font": FONT, "text-size": 10.5 },
        paint: { "text-color": palette.textMuted, "text-halo-color": palette.halo, "text-halo-width": 1.4 },
      },
      {
        id: "label-place-minor", type: "symbol", source: "omt", "source-layer": "place", minzoom: 12,
        filter: ["in", ["get", "class"], ["literal", ["neighbourhood", "quarter", "suburb", "hamlet", "village"]]],
        layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "text-font": FONT, "text-size": z(12, 10, 16, 13) },
        paint: { "text-color": palette.textMuted, "text-halo-color": palette.halo, "text-halo-width": 1.5 },
      },
      {
        id: "label-place-major", type: "symbol", source: "omt", "source-layer": "place",
        filter: ["in", ["get", "class"], ["literal", ["city", "town", "island"]]],
        layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "text-font": FONT_BOLD, "text-size": z(9, 11, 14, 15) },
        paint: { "text-color": palette.text, "text-halo-color": palette.halo, "text-halo-width": 1.6 },
      },
      // Environmental data on top of everything; see dataLayers.ts.
      ...dataLayers(theme),
    ],
  };
}

/** Recolours a running map in place, so sources, readings and layer visibility survive a theme change. */
export function applyMapTheme(map: MlMap, theme: Theme): void {
  const style = buildStyle(theme);
  for (const layer of style.layers) {
    if (!map.getLayer(layer.id)) continue;
    for (const [name, value] of Object.entries(layer.paint ?? {})) map.setPaintProperty(layer.id, name as never, value as never);
  }
  if (style.sky) map.setSky(style.sky);
}
