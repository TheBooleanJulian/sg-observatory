import { create } from "zustand";
import type { DengueResponse, FiresResponse, FlightsResponse, ForecastGrid } from "@sg-observatory/shared";
import { getJson, type LoadState } from "./data";

/** One RainViewer frame: when the radar scanned, and the tile URL template for it. */
export interface RadarFrame {
  time: number;
  tiles: string;
}

export interface RegionalData {
  flights: FlightsResponse;
  grid: ForecastGrid;
  dengue: DengueResponse;
  fires: FiresResponse;
  radar: RadarFrame[];
}
export type RegionalKey = keyof RegionalData;

const RAINVIEWER = "https://api.rainviewer.com/public/weather-maps.json";

/** 512 px tiles, colour scheme 2 (Universal Blue), smoothed, snow shown as snow. */
export function radarFrames(body: unknown): RadarFrame[] {
  const b = body as { host?: string; radar?: { past?: { time: number; path: string }[] } };
  if (!b?.host?.startsWith("https://")) return [];
  return (b.radar?.past ?? []).map((f) => ({ time: f.time * 1000, tiles: `${b.host}${f.path}/512/{z}/{x}/{y}/2/1_1.png` }));
}

/** A frame older than this at the shown moment would be misleading. Frames come every 10 minutes. */
const RADAR_MAX_AGE_MS = 25 * 60_000;

/** The newest frame at or before `at`. */
export function radarAt(frames: RadarFrame[] | undefined, at: Date): RadarFrame | null {
  const f = frames?.filter((x) => x.time <= at.getTime()).at(-1);
  return f && at.getTime() - f.time <= RADAR_MAX_AGE_MS ? f : null;
}

const PATHS = { flights: "/api/v1/flights", grid: "/api/v1/forecast-grid", dengue: "/api/v1/dengue", fires: "/api/v1/fires", radar: RAINVIEWER } as const;

interface RegionalState {
  data: { [K in RegionalKey]: LoadState<RegionalData[K]> };
  refresh: (key: RegionalKey) => Promise<void>;
}

const idle = { status: "idle" } as const;

export const useRegional = create<RegionalState>((set) => ({
  data: { flights: idle, grid: idle, dengue: idle, fires: idle, radar: idle },
  refresh: async (key) => {
    const r = await getJson<unknown>(PATHS[key]);
    set((s) => {
      const prev = s.data[key];
      const old = "data" in prev ? prev.data : undefined;
      const next = r.ok
        ? { status: "ok", data: key === "radar" ? radarFrames(r.data) : r.data }
        : { status: r.unavailable ? "unavailable" : "error", message: r.message, data: old };
      return { data: { ...s.data, [key]: next } as RegionalState["data"] };
    });
  },
}));

/** The data behind a state, whatever its status. */
export const dataOf = <T,>(s: LoadState<T>): T | undefined => ("data" in s ? s.data : undefined);
