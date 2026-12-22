import type { MetricId } from "./observations";

/**
 * Published advisory bands. `level` drives the status colour (0 good, 1 caution, 2 and up bad) and always travels
 * with the word. Sources: NEA PSI and 1-hour PM2.5 bands, MSS heat stress levels, WHO UV index categories.
 */
export interface Band {
  label: string;
  level: 0 | 1 | 2 | 3 | 4;
}

type Row = [from: number, label: string, level: Band["level"]];

const BANDS: Partial<Record<MetricId, Row[]>> = {
  psi_24h: [[0, "Good", 0], [51, "Moderate", 1], [101, "Unhealthy", 2], [201, "Very unhealthy", 3], [301, "Hazardous", 4]],
  pm25_1h: [[0, "Normal", 0], [56, "Elevated", 1], [151, "High", 2], [251, "Very high", 3]],
  wbgt: [[-Infinity, "Low", 0], [31, "Moderate", 1], [33, "High", 2]],
  uv_index: [[0, "Low", 0], [3, "Moderate", 1], [6, "High", 2], [8, "Very high", 3], [11, "Extreme", 4]],
};

export function bandOf(metric: MetricId, value: number): Band | null {
  let hit: Band | null = null;
  for (const [from, label, level] of BANDS[metric] ?? []) if (value >= from) hit = { label, level };
  return hit;
}
