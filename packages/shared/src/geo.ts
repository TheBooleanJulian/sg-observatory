/** Geographic constants for Singapore. All coordinates are EPSG:4326, [longitude, latitude]. */

export type LngLat = [number, number];
export type Bounds = [LngLat, LngLat];

/** Centre of mainland Singapore. */
export const SG_CENTER: LngLat = [103.8198, 1.3521];

/** The camera, the model grid and the hotspots cover this box: Peninsular Malaysia, central Sumatra and west Borneo. */
export const REGION_BOUNDS: Bounds = [
  [98, -4],
  [110, 7],
];

export interface CameraPreset {
  id: string;
  label: string;
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
}

/** The default view: an elevated, slightly rotated national overview. */
export const OVERVIEW: CameraPreset = {
  id: "overview",
  label: "Singapore",
  center: [103.8198, 1.332],
  zoom: 11.1,
  pitch: 35,
  bearing: -8,
};

export const CAMERA_PRESETS: CameraPreset[] = [
  OVERVIEW,
  { id: "region", label: "Region", center: [103.9, 1.4], zoom: 6.6, pitch: 0, bearing: 0 },
  { id: "cbd", label: "Marina Bay / CBD", center: [103.8545, 1.283], zoom: 15.4, pitch: 60, bearing: -24 },
  { id: "jurong-island", label: "Jurong Island", center: [103.699, 1.266], zoom: 13.2, pitch: 50, bearing: 0 },
  { id: "sentosa", label: "Sentosa", center: [103.8303, 1.2494], zoom: 14.2, pitch: 55, bearing: -10 },
  { id: "southern-islands", label: "Southern Islands", center: [103.845, 1.222], zoom: 13.4, pitch: 45, bearing: 0 },
  { id: "pulau-ubin", label: "Pulau Ubin", center: [103.959, 1.4044], zoom: 13.6, pitch: 45, bearing: 0 },
  { id: "changi", label: "Changi", center: [103.9894, 1.3644], zoom: 13.3, pitch: 50, bearing: 20 },
  { id: "woodlands", label: "Woodlands", center: [103.7865, 1.437], zoom: 14.6, pitch: 55, bearing: -15 },
];

/** Width, in CSS pixels, the preset zoom levels were tuned for. */
const PRESET_REFERENCE_WIDTH = 900;

/**
 * Narrower viewports zoom out so the same ground stays in frame: each halving of
 * the width costs one zoom level. Wider viewports keep the preset zoom.
 */
export function zoomForWidth(presetZoom: number, viewportWidth: number): number {
  if (!(viewportWidth > 0)) return presetZoom;
  return presetZoom + Math.log2(Math.min(1, viewportWidth / PRESET_REFERENCE_WIDTH));
}
