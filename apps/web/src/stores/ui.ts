import { create } from "zustand";
import { defaultVisibility, setCategory, toggleLayer, type LayerCategoryId } from "@sg-observatory/shared";

export interface SelectedBuilding {
  kind: "building";
  id: number | string;
  lngLat: [number, number];
  heightM: number | null;
  minHeightM: number | null;
  hide3d: boolean;
}

/** A weather station. The info panel looks up every metric it reports from the data store. */
export interface SelectedStation {
  kind: "station";
  stationExternalId: string;
  name: string;
  lngLat: [number, number];
}

/** One of the five air quality regions. The point is a label anchor. */
export interface SelectedRegion {
  kind: "region";
  stationExternalId: string;
  name: string;
  lngLat: [number, number];
}

export interface SelectedFlood {
  kind: "flood";
  identifier: string;
  lngLat: [number, number] | null;
}

export interface SelectedStrike {
  kind: "strike";
  observedAt: string;
  type: string;
  text: string;
  lngLat: [number, number];
}

/** An aircraft. The panel follows it through each refresh. */
export interface SelectedFlight {
  kind: "flight";
  hex: string;
  lngLat: [number, number];
}

export interface SelectedDengue {
  kind: "dengue";
  locality: string;
  cases: number;
  updatedAt: string;
  lngLat: [number, number];
}

export interface SelectedFire {
  kind: "fire";
  observedAt: string;
  confidence: string;
  frpMw: number | null;
  satellite: string;
  lngLat: [number, number];
}

export type Selection = SelectedBuilding | SelectedStation | SelectedRegion | SelectedFlood | SelectedStrike | SelectedFlight | SelectedDengue | SelectedFire | null;

export type TileHealth = "loading" | "ok" | "degraded";

interface UiState {
  visibility: Record<string, boolean>;
  leftOpen: boolean;
  rightOpen: boolean;
  mobileSheet: "closed" | "layers" | "info";
  selection: Selection;
  tileHealth: TileHealth;
  /** Map frames rendered in the last second; 0 when the map is idle (MapLibre renders on demand). */
  renderFps: number;
  /** Pending camera command: the map consumes it and clears it. */
  cameraCommand: { presetId: string; nonce: number } | null;

  toggleLayer: (id: string) => void;
  setCategory: (category: LayerCategoryId, on: boolean) => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
  setMobileSheet: (sheet: UiState["mobileSheet"]) => void;
  select: (selection: Selection) => void;
  setTileHealth: (health: TileHealth) => void;
  setRenderFps: (fps: number) => void;
  flyTo: (presetId: string) => void;
}

export const useUi = create<UiState>((set) => ({
  visibility: defaultVisibility(),
  leftOpen: true,
  rightOpen: true,
  mobileSheet: "closed",
  selection: null,
  tileHealth: "loading",
  renderFps: 0,
  cameraCommand: null,

  toggleLayer: (id) => set((s) => ({ visibility: toggleLayer(s.visibility, id) })),
  setCategory: (category, on) => set((s) => ({ visibility: setCategory(s.visibility, category, on) })),
  setLeftOpen: (leftOpen) => set({ leftOpen }),
  setRightOpen: (rightOpen) => set({ rightOpen }),
  setMobileSheet: (mobileSheet) => set({ mobileSheet }),
  select: (selection) => set((s) => ({ selection, mobileSheet: selection ? "info" : s.mobileSheet })),
  setTileHealth: (tileHealth) => set({ tileHealth }),
  setRenderFps: (renderFps) => set({ renderFps }),
  flyTo: (presetId) => set({ cameraCommand: { presetId, nonce: Date.now() } }),
}));
