/**
 * Building height resolution, in the priority order the spec sets:
 *   1. known height  2. levels x floor height  3. conservative estimate  4. flat footprint.
 *
 * Phase 1 renders OpenFreeMap tiles, whose `render_height` is pre-computed by OpenMapTiles,
 * so this function is not on the render path yet. It is what the self-built Singapore tile
 * extract (docs/MAP_DATA.md) will use, so the rule and its configuration live here.
 */

export type HeightSource = "known" | "levels" | "estimated" | "flat";

export interface HeightConfig {
  /** Metres per storey when only a level count is known. */
  floorHeightM: number;
  /** Height used for a building with neither height nor levels; null renders it flat. */
  estimatedHeightM: number | null;
  /** Heights above this are treated as unreliable (Singapore's tallest tower is about 290 m). */
  maxPlausibleHeightM: number;
}

export const DEFAULT_HEIGHT_CONFIG: HeightConfig = {
  floorHeightM: 3.2,
  estimatedHeightM: 6,
  maxPlausibleHeightM: 320,
};

export interface BuildingTags {
  height?: string | number | null;
  "building:levels"?: string | number | null;
  "min_height"?: string | number | null;
}

export interface ResolvedHeight {
  heightM: number;
  minHeightM: number;
  source: HeightSource;
}

/** Parses OSM numeric tags such as "45", "45 m", "45.5m" and "12;14" (first value wins). */
export function parseMetres(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*(m|metres|meters)?\s*(?:;.*)?$/i.exec(value);
  if (!match) return null; // feet, ranges and free text are rejected rather than guessed
  return Number(match[1]);
}

export function resolveBuildingHeight(
  tags: BuildingTags,
  config: HeightConfig = DEFAULT_HEIGHT_CONFIG,
): ResolvedHeight {
  const minHeightM = parseMetres(tags.min_height) ?? 0;
  const plausible = (h: number) => h > minHeightM && h <= config.maxPlausibleHeightM;

  const known = parseMetres(tags.height);
  if (known !== null && plausible(known)) return { heightM: known, minHeightM, source: "known" };

  const levels = parseMetres(tags["building:levels"]);
  if (levels !== null && levels >= 1 && Number.isInteger(levels)) {
    const fromLevels = levels * config.floorHeightM;
    if (plausible(fromLevels)) return { heightM: fromLevels, minHeightM, source: "levels" };
  }

  if (config.estimatedHeightM !== null && plausible(config.estimatedHeightM)) {
    return { heightM: config.estimatedHeightM, minHeightM, source: "estimated" };
  }
  return { heightM: 0, minHeightM: 0, source: "flat" };
}
