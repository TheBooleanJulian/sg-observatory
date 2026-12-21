import { useEffect, useRef, useState } from "react";
import { Map as MlMap, ScaleControl, type MapGeoJSONFeature } from "./maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { CAMERA_PRESETS, LAYER_REGISTRY, OVERVIEW, SG_MAX_BOUNDS, zoomForWidth } from "@sg-observatory/shared";
import { useUi } from "../../stores/ui";
import { buildStyle, SELECTED_BUILDING_FILTER_NONE } from "./style";
import { CameraControls } from "./CameraControls";

const PICKABLE = ["building-3d", "building-flat"];

/** The 2.5D Singapore map. Owns the MapLibre instance; everything else talks to it through the store. */
export function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const visibility = useUi((s) => s.visibility);
  const selection = useUi((s) => s.selection);
  const cameraCommand = useUi((s) => s.cameraCommand);

  // Create the map once.
  useEffect(() => {
    if (!container.current) return;
    let instance: MlMap;
    try {
      instance = new MlMap({
        container: container.current,
        style: buildStyle(),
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
    instance.on("sourcedata", (e) => {
      if (e.sourceId === "omt" && e.isSourceLoaded) setTileHealth("ok");
    });

    // Selection: buildings only in Phase 1.
    instance.on("click", (e) => {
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
        const over = instance.queryRenderedFeatures(e.point, { layers: PICKABLE }).length > 0;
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

    setMap(instance);
    return () => {
      window.clearInterval(fpsTimer);
      instance.remove();
    };
  }, []);

  // Layer visibility from the registry.
  useEffect(() => {
    if (!map) return;
    const apply = () => {
      for (const layer of LAYER_REGISTRY) {
        if (layer.status !== "available") continue;
        for (const styleId of layer.styleLayers) {
          if (map.getLayer(styleId)) map.setLayoutProperty(styleId, "visibility", visibility[layer.id] ? "visible" : "none");
        }
      }
    };
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
  }, [map, visibility]);

  // Highlight the selected building when the tiles give it a stable id.
  useEffect(() => {
    if (!map) return;
    const apply = () => {
      const id = selection?.kind === "building" && typeof selection.id === "number" ? selection.id : null;
      map.setFilter("building-selected", id === null ? SELECTED_BUILDING_FILTER_NONE : ["==", ["id"], id]);
    };
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
  }, [map, selection]);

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
          <p className="mt-2 font-mono text-xs">{failure}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      {/* h-full, not absolute inset-0: maplibre-gl.css sets .maplibregl-map to position: relative. */}
      <div ref={container} className="h-full w-full" data-testid="map" />
      {map && <CameraControls map={map} />}
    </div>
  );
}
