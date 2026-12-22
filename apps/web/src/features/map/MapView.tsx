import { useEffect, useRef, useState } from "react";
import { Map as MlMap, ScaleControl, type GeoJSONSource, type MapGeoJSONFeature, type RasterTileSource } from "./maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection } from "geojson";
import { CAMERA_PRESETS, LAYER_REGISTRY, OVERVIEW, REGION_BOUNDS, carryForward, dewPoints, zoomForWidth } from "@sg-observatory/shared";
import { useUi } from "../../stores/ui";
import { useTheme } from "../../stores/theme";
import { useFloods, useLatest, useLightning, useReplayTime } from "../../data/useView";
import { sgtFull } from "../../data/format";
import { dataOf, radarAt, useRegional } from "../../stores/regional";
import { dengueFeatures, fireFeatures, flightFeatures, pressureFeatures } from "./regionalLayers";
import { BOLT_PATH, FIRE_ORANGE, FLAME_PATH, LIGHTNING_YELLOW, PLANE_PATH, pathIcon } from "./icons";
import { WindOverlay } from "./WindOverlay";
import {
  BOLT_IMAGE,
  CLICKABLE_DATA_LAYERS,
  DATA_SOURCE_IDS,
  FLAME_IMAGE,
  LABELS,
  PLANE_IMAGE,
  floodFeatures,
  WIND_ARROW_IMAGE,
  lightningFeatures,
  selectionFeature,
  stationFeatures,
  windArrowImage,
  windFeatures,
} from "./dataLayers";
import { MapLegend } from "./MapLegend";
import { BLANK_TILE, applyMapTheme, buildStyle, SELECTED_BUILDING_FILTER_NONE } from "./style";
import { CameraControls } from "./CameraControls";

const PICKABLE = ["building-3d", "building-flat"];
const HOVERABLE = [...CLICKABLE_DATA_LAYERS, "dengue-fill", ...PICKABLE];

/** The 2.5D Singapore map. Owns the MapLibre instance; everything else talks to it through the store. */
export function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Set on the first "load". isStyleLoaded() is not a substitute: it turns false again while tiles load,
  // and waiting for another "load" event then waits forever.
  const [ready, setReady] = useState(false);

  const visibility = useUi((s) => s.visibility);
  const selection = useUi((s) => s.selection);
  const cameraCommand = useUi((s) => s.cameraCommand);
  const latest = useLatest();
  const lightning = useLightning();
  const floods = useFloods();
  const replayAt = useReplayTime();
  const regional = useRegional((s) => s.data);

  // Create the map once.
  useEffect(() => {
    if (!container.current) return;
    let instance: MlMap;
    try {
      instance = new MlMap({
        container: container.current,
        style: buildStyle(useTheme.getState().theme),
        center: OVERVIEW.center,
        zoom: zoomForWidth(OVERVIEW.zoom, container.current.clientWidth),
        pitch: OVERVIEW.pitch,
        bearing: OVERVIEW.bearing,
        maxBounds: REGION_BOUNDS,
        minZoom: 5,
        maxZoom: 18.5,
        maxPitch: 70,
        attributionControl: { compact: true },
      });
    } catch (err) {
      // MapLibre throws synchronously when WebGL is unavailable.
      setFailure(err instanceof Error ? err.message : String(err));
      return;
    }

    const { setTileHealth, select, setRenderFps } = useUi.getState();
    instance.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");

    instance.on("error", (e) => {
      console.warn("[map]", e.error?.message ?? e);
      setTileHealth("degraded");
    });
    // The icons are drawn at runtime, not loaded from a sprite. Add them as soon as the style exists
    // (MapLibre 6 no longer resolves missing images through the styleimagemissing event).
    instance.on("style.load", () => {
      if (instance.hasImage(WIND_ARROW_IMAGE)) return;
      instance.addImage(WIND_ARROW_IMAGE, windArrowImage(), { sdf: true });
      instance.addImage(BOLT_IMAGE, pathIcon(BOLT_PATH, LIGHTNING_YELLOW), { pixelRatio: 2 });
      instance.addImage(FLAME_IMAGE, pathIcon(FLAME_PATH, FIRE_ORANGE), { pixelRatio: 2 });
      instance.addImage(PLANE_IMAGE, pathIcon(PLANE_PATH, null), { pixelRatio: 2, sdf: true });
    });
    instance.on("sourcedata", (e) => {
      if (e.sourceId === "omt" && e.isSourceLoaded) setTileHealth("ok");
    });

    // Selection: data points first (they sit on top), then buildings.
    instance.on("click", (e) => {
      const box: [[number, number], [number, number]] = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
      const data = instance.queryRenderedFeatures(box, { layers: CLICKABLE_DATA_LAYERS.filter((id) => instance.getLayer(id)) })[0];
      if (data && data.geometry.type === "Point") {
        const p = data.properties ?? {};
        const lngLat = data.geometry.coordinates as [number, number];
        if (data.layer.id === "obs-lightning-point") {
          return select({ kind: "strike", observedAt: String(p.observedAt), type: String(p.type), text: String(p.text), lngLat });
        }
        if (data.layer.id === "flight-plane") return select({ kind: "flight", hex: String(p.id), lngLat });
        if (data.layer.id === "fire-point") {
          const frp = Number(p.frpMw);
          return select({ kind: "fire", observedAt: String(p.observedAt), confidence: String(p.confidence), frpMw: frp < 0 ? null : frp, satellite: String(p.satellite), lngLat });
        }
        if (data.layer.id === "obs-flood-point") return select({ kind: "flood", identifier: String(p.id), lngLat });
        const kind = data.layer.id === "obs-psi-label" || data.layer.id === "obs-pm25-label" ? "region" : "station";
        return select({ kind, stationExternalId: String(p.id), name: String(p.name), lngLat });
      }
      const cluster = instance.queryRenderedFeatures(e.point, { layers: ["dengue-fill"] })[0]?.properties;
      if (cluster) {
        return select({ kind: "dengue", locality: String(cluster.locality), cases: Number(cluster.cases), updatedAt: String(cluster.updatedAt), lngLat: [e.lngLat.lng, e.lngLat.lat] });
      }
      const hit: MapGeoJSONFeature | undefined = instance.queryRenderedFeatures(e.point, { layers: PICKABLE })[0];
      if (!hit) return select(null);
      const p = hit.properties ?? {};
      select({
        kind: "building",
        id: hit.id ?? `${e.lngLat.lng.toFixed(5)},${e.lngLat.lat.toFixed(5)}`,
        lngLat: [e.lngLat.lng, e.lngLat.lat],
        heightM: typeof p.render_height === "number" ? p.render_height : null,
        minHeightM: typeof p.render_min_height === "number" ? p.render_min_height : null,
        hide3d: p.hide_3d === true,
      });
    });

    // Pointer cursor over buildings, at most one query per animation frame.
    let pending = false;
    instance.on("mousemove", (e) => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        const over = instance.queryRenderedFeatures(e.point, { layers: HOVERABLE.filter((id) => instance.getLayer(id)) }).length > 0;
        instance.getCanvas().style.cursor = over ? "pointer" : "";
      });
    });

    // Performance: count rendered frames per second.
    let frames = 0;
    instance.on("render", () => frames++);
    const fpsTimer = window.setInterval(() => {
      setRenderFps(frames);
      frames = 0;
    }, 1000);

    // Diagnostics hook for headless checks: open the app with ?debug.
    if (import.meta.env.DEV || new URLSearchParams(location.search).has("debug")) {
      (window as unknown as { __sgMap?: MlMap }).__sgMap = instance;
    }

    instance.once("load", () => {
      setReady(true);
      // Phones: fold the credits behind their "i" button, or they run under the Layers and Summary buttons.
      if (instance.getContainer().clientWidth < 768) {
        const credits = instance.getContainer().querySelector(".maplibregl-ctrl-attrib");
        credits?.classList.remove("maplibregl-compact-show");
        credits?.removeAttribute("open");
      }
    });
    setMap(instance);
    return () => {
      window.clearInterval(fpsTimer);
      instance.remove();
    };
  }, []);

  // Theme change: recolour the running map.
  const theme = useTheme((s) => s.theme);
  useEffect(() => {
    if (map && ready) applyMapTheme(map, theme);
  }, [map, ready, theme]);

  // Layer visibility from the registry.
  useEffect(() => {
    if (!map || !ready) return;
    const apply = () => {
      for (const layer of LAYER_REGISTRY) {
        if (layer.status !== "available") continue;
        for (const styleId of layer.styleLayers) {
          if (map.getLayer(styleId)) map.setLayoutProperty(styleId, "visibility", visibility[layer.id] ? "visible" : "none");
        }
      }
    };
    apply();
  }, [map, ready, visibility]);

  // Environmental data: push whatever the API returned into the GeoJSON sources.
  useEffect(() => {
    if (!map || !ready) return;
    const apply = () => {
      const put = (id: string, data: FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
      const d = (m: keyof typeof latest) => ("data" in latest[m] ? latest[m].data : undefined);
      put(DATA_SOURCE_IDS.temperature, stationFeatures(d("air_temperature"), LABELS.temperature));
      put(DATA_SOURCE_IDS.rainfall, stationFeatures(d("rainfall_5min"), LABELS.rainfall));
      put(DATA_SOURCE_IDS.humidity, stationFeatures(d("relative_humidity"), LABELS.humidity));
      const temperature = d("air_temperature");
      put(DATA_SOURCE_IDS.dewPoint, stationFeatures(temperature && { ...temperature, readings: dewPoints(temperature, d("relative_humidity")) }, LABELS.dewPoint));
      put(DATA_SOURCE_IDS.wind, windFeatures(d("wind_speed"), d("wind_direction")));
      put(DATA_SOURCE_IDS.lightning, lightningFeatures("data" in lightning ? lightning.data : undefined, replayAt ?? new Date()));
      put(DATA_SOURCE_IDS.wbgt, stationFeatures(d("wbgt"), LABELS.wbgt));
      put(DATA_SOURCE_IDS.psi, stationFeatures(d("psi_24h"), LABELS.psi));
      put(DATA_SOURCE_IDS.pm25, stationFeatures(d("pm25_1h"), LABELS.pm25));
      put(DATA_SOURCE_IDS.floods, floodFeatures("data" in floods ? floods.data : undefined));
    };
    apply();
  }, [map, ready, latest, lightning, floods, replayAt]);

  // Regional data. Flights and dengue clusters have no history, so replay leaves them out.
  const put = (id: string, data: FeatureCollection) => (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  const flights = dataOf(regional.flights);
  const grid = dataOf(regional.grid);
  const dengue = dataOf(regional.dengue);
  const fires = dataOf(regional.fires);
  const radarTiles = radarAt(dataOf(regional.radar), replayAt ?? new Date())?.tiles ?? BLANK_TILE;
  useEffect(() => {
    if (!ready) return;
    const shown = !replayAt && visibility.flights ? flights : undefined;
    const draw = () => {
      put(DATA_SOURCE_IDS.flights, flightFeatures(shown, new Date()));
      const s = useUi.getState().selection;
      const plane = s?.kind === "flight" ? shown?.aircraft.find((a) => a.hex === s.hex) : undefined;
      if (!plane || !shown) return;
      const at = carryForward(plane, (Date.now() - Date.parse(shown.fetchedAt)) / 1000);
      put(DATA_SOURCE_IDS.selection, selectionFeature([at.lon, at.lat])); // the ring follows the aircraft
    };
    draw();
    if (!shown) return;
    const timer = window.setInterval(draw, 1000);
    return () => window.clearInterval(timer);
  }, [map, ready, flights, replayAt, visibility.flights, selection]);
  useEffect(() => {
    if (ready) put(DATA_SOURCE_IDS.pressure, pressureFeatures(grid, replayAt ?? new Date()));
  }, [map, ready, grid, replayAt, latest]); // `latest` changes every few minutes, which moves the live moment on
  useEffect(() => {
    if (!ready) return;
    put(DATA_SOURCE_IDS.dengue, dengueFeatures(replayAt ? undefined : dengue));
    put(DATA_SOURCE_IDS.fires, fireFeatures(fires, replayAt ?? new Date()));
  }, [map, ready, dengue, fires, replayAt]);
  useEffect(() => {
    if (map && ready) (map.getSource("radar") as RasterTileSource | undefined)?.setTiles([radarTiles]);
  }, [map, ready, radarTiles]);

  // Ring around a selected station or strike. The flights effect above moves the one around an aircraft.
  useEffect(() => {
    if (!map || !ready) return;
    if (selection?.kind === "flight" && !replayAt && visibility.flights) return;
    const lngLat = selection && !["building", "dengue", "flight"].includes(selection.kind) ? selection.lngLat : null;
    (map.getSource(DATA_SOURCE_IDS.selection) as GeoJSONSource | undefined)?.setData(selectionFeature(lngLat));
  }, [map, ready, selection, replayAt, visibility.flights]);

  // Highlight the selected building when the tiles give it a stable id.
  useEffect(() => {
    if (!map || !ready) return;
    const apply = () => {
      const id = selection?.kind === "building" && typeof selection.id === "number" ? selection.id : null;
      map.setFilter("building-selected", id === null ? SELECTED_BUILDING_FILTER_NONE : ["==", ["id"], id]);
    };
    apply();
  }, [map, ready, selection]);

  // Camera commands (fly-to presets, reset).
  useEffect(() => {
    if (!map || !cameraCommand) return;
    const preset = CAMERA_PRESETS.find((p) => p.id === cameraCommand.presetId) ?? OVERVIEW;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.flyTo({ center: preset.center, zoom: zoomForWidth(preset.zoom, map.getContainer().clientWidth), pitch: preset.pitch, bearing: preset.bearing, duration: reduced ? 0 : 2200, essential: false });
  }, [map, cameraCommand]);

  if (failure) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-muted">
        <div>
          <p className="font-medium text-ink">The map could not start.</p>
          <p className="mt-1">This browser or device does not provide WebGL, which the 3D map needs.</p>
          <p className="mt-2 tabular">{failure}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      {/* h-full, not absolute inset-0: maplibre-gl.css sets .maplibregl-map to position: relative. */}
      <div ref={container} className="h-full w-full" data-testid="map" />
      {map && ready && visibility.wind && <WindOverlay map={map} />}
      {map && <CameraControls map={map} />}
      <MapLegend />
      {replayAt && (
        <p className="absolute left-3 top-3 z-10 rounded-md border border-accent bg-surface px-3 py-2 text-xs">
          <span className="label mr-2 text-accent">Replay</span>
          <span className="tabular">{sgtFull(replayAt)}</span>
        </p>
      )}
    </div>
  );
}
