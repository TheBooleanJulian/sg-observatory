import { useEffect, useRef, useState } from "react";
import { Map as MlMap, ScaleControl, type GeoJSONSource, type MapGeoJSONFeature } from "./maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection } from "geojson";
import { CAMERA_PRESETS, LAYER_REGISTRY, OVERVIEW, SG_MAX_BOUNDS, zoomForWidth } from "@sg-observatory/shared";
import { useUi } from "../../stores/ui";
import { useTheme } from "../../stores/theme";
import { useFloods, useLatest, useLightning, useReplayTime } from "../../data/useView";
import { sgtFull } from "../../data/format";
import {
  CLICKABLE_DATA_LAYERS,
  DATA_SOURCE_IDS,
  LABELS,
  floodFeatures,
  WIND_ARROW_IMAGE,
  lightningFeatures,
  selectionFeature,
  stationFeatures,
  windArrowImage,
  windFeatures,
} from "./dataLayers";
import { MapLegend } from "./MapLegend";
import { applyMapTheme, buildStyle, SELECTED_BUILDING_FILTER_NONE } from "./style";
import { CameraControls } from "./CameraControls";

const PICKABLE = ["building-3d", "building-flat"];
const HOVERABLE = [...CLICKABLE_DATA_LAYERS, ...PICKABLE];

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
        maxBounds: SG_MAX_BOUNDS,
        minZoom: 9.5,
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
    // The wind arrow is drawn at runtime, not loaded from a sprite. Add it as soon as the style exists
    // (MapLibre 6 no longer resolves missing images through the styleimagemissing event).
    instance.on("style.load", () => {
      if (!instance.hasImage(WIND_ARROW_IMAGE)) instance.addImage(WIND_ARROW_IMAGE, windArrowImage(), { sdf: true });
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
        if (data.layer.id === "obs-flood-point") return select({ kind: "flood", identifier: String(p.id), lngLat });
        const kind = data.layer.id === "obs-psi-label" || data.layer.id === "obs-pm25-label" ? "region" : "station";
        return select({ kind, stationExternalId: String(p.id), name: String(p.name), lngLat });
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

    instance.once("load", () => setReady(true));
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
      put(DATA_SOURCE_IDS.wind, windFeatures(d("wind_speed"), d("wind_direction")));
      put(DATA_SOURCE_IDS.lightning, lightningFeatures("data" in lightning ? lightning.data : undefined, replayAt ?? new Date()));
      put(DATA_SOURCE_IDS.wbgt, stationFeatures(d("wbgt"), LABELS.wbgt));
      put(DATA_SOURCE_IDS.psi, stationFeatures(d("psi_24h"), LABELS.psi));
      put(DATA_SOURCE_IDS.pm25, stationFeatures(d("pm25_1h"), LABELS.pm25));
      put(DATA_SOURCE_IDS.floods, floodFeatures("data" in floods ? floods.data : undefined));
    };
    apply();
  }, [map, ready, latest, lightning, floods, replayAt]);

  // Ring around a selected station or strike.
  useEffect(() => {
    if (!map || !ready) return;
    const lngLat = selection && selection.kind !== "building" ? selection.lngLat : null;
    (map.getSource(DATA_SOURCE_IDS.selection) as GeoJSONSource | undefined)?.setData(selectionFeature(lngLat));
  }, [map, ready, selection]);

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
