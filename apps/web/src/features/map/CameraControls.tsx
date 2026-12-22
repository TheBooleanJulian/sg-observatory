import { useEffect, useState } from "react";
import type { Map as MlMap } from "maplibre-gl";
import { CAMERA_PRESETS } from "@sg-observatory/shared";
import { useUi } from "../../stores/ui";

/** Zoom, pitch, bearing, reset and fly-to, floating over the map's top-right corner. */
export function CameraControls({ map }: { map: MlMap }) {
  const flyTo = useUi((s) => s.flyTo);
  const [pitch, setPitch] = useState(map.getPitch());
  const [bearing, setBearing] = useState(map.getBearing());

  useEffect(() => {
    const sync = () => {
      setPitch(map.getPitch());
      setBearing(map.getBearing());
    };
    map.on("moveend", sync);
    map.on("pitchend", sync);
    map.on("rotateend", sync);
    return () => {
      map.off("moveend", sync);
      map.off("pitchend", sync);
      map.off("rotateend", sync);
    };
  }, [map]);

  const btn = "flex h-8 w-8 items-center justify-center text-ink hover:bg-bg disabled:opacity-40";

  return (
    <div className="absolute right-3 top-3 z-10 flex w-40 flex-col gap-2 text-xs md:w-44">
      <div className="flex overflow-hidden rounded-md border border-line bg-surface shadow-sm">
        <button className={btn} onClick={() => map.zoomIn()} aria-label="Zoom in">+</button>
        <button className={`${btn} border-l border-line`} onClick={() => map.zoomOut()} aria-label="Zoom out">−</button>
        <button
          className={`${btn} flex-1 border-l border-line px-2 font-medium`}
          onClick={() => flyTo("overview")}
          aria-label="Reset camera to the Singapore overview"
        >
          Reset view
        </button>
      </div>

      {/* Touch users tilt and rotate with two fingers; the sliders are desktop-only. */}
      <div className="hidden rounded-md border border-line bg-surface p-2.5 shadow-sm md:block">
        <label className="flex items-center justify-between text-muted">
          <span>Pitch</span>
          <span className="tabular text-ink">{Math.round(pitch)}°</span>
        </label>
        <input
          type="range" min={0} max={70} value={pitch} aria-label="Camera pitch"
          className="mt-1 w-full accent-accent"
          onChange={(e) => { const v = Number(e.target.value); setPitch(v); map.setPitch(v); }}
        />
        <label className="mt-2 flex items-center justify-between text-muted">
          <span>Bearing</span>
          <span className="tabular text-ink">{Math.round(bearing)}°</span>
        </label>
        <input
          type="range" min={-180} max={180} value={bearing} aria-label="Camera bearing"
          className="mt-1 w-full accent-accent"
          onChange={(e) => { const v = Number(e.target.value); setBearing(v); map.setBearing(v); }}
        />
      </div>

      <label className="sr-only" htmlFor="fly-to">Fly to</label>
      <select
        id="fly-to"
        className="rounded-md border border-line bg-surface px-2 py-1.5 text-ink shadow-sm"
        value=""
        onChange={(e) => e.target.value && flyTo(e.target.value)}
      >
        <option value="">Fly to…</option>
        {CAMERA_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>{p.label}</option>
        ))}
      </select>
    </div>
  );
}
