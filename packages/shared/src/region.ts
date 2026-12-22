// The wider region around Singapore: modelled pressure and wind, aircraft, fire hotspots and dengue clusters.
// None of it is stored: the Worker fetches each source on demand and caches it briefly.

import type { LatestResponse } from "./observations";

/** Hourly model values on a regular grid, rows south to north, columns west to east. */
export interface ForecastGrid {
  fetchedAt: string;
  model: string;
  lat0: number;
  lon0: number;
  step: number;
  nx: number;
  ny: number;
  /** ISO times, one hour apart. */
  times: string[];
  /** Per time: nx × ny mean sea-level pressures in hPa. */
  pressure: number[][];
  /** Per time: wind blowing TO the east (u) and north (v), in m/s. */
  u: number[][];
  v: number[][];
}

export interface Aircraft {
  hex: string;
  callsign: string | null;
  registration: string | null;
  type: string | null;
  lat: number;
  lon: number;
  /** Barometric altitude in feet; null on the ground or when not sent. */
  altitudeFt: number | null;
  onGround: boolean;
  speedKt: number | null;
  /** Direction of travel over the ground, degrees from north. */
  track: number | null;
  /** Vertical rate, feet per minute. */
  climbFpm: number | null;
  /** Age of the position at fetchedAt, in seconds. */
  ageSeconds: number;
}

export interface FlightsResponse {
  fetchedAt: string;
  aircraft: Aircraft[];
}

/** Beyond this a carried-forward position is a guess, so the aircraft stops there. */
const MAX_CARRY_SECONDS = 90;

/** Where the aircraft is `seconds` after the answer was fetched, if it keeps its reported speed and track. */
export function carryForward(a: Aircraft, seconds: number): { lat: number; lon: number } {
  if (a.onGround || a.speedKt === null || a.track === null) return { lat: a.lat, lon: a.lon };
  const nm = (a.speedKt * Math.min(MAX_CARRY_SECONDS, Math.max(0, seconds) + a.ageSeconds)) / 3600;
  const r = (a.track * Math.PI) / 180;
  return { lat: a.lat + (nm / 60) * Math.cos(r), lon: a.lon + ((nm / 60) * Math.sin(r)) / Math.cos((a.lat * Math.PI) / 180) };
}

export interface DengueCluster {
  id: string;
  locality: string;
  cases: number;
  updatedAt: string | null;
  /** GeoJSON Polygon rings. */
  rings: [number, number][][];
}

export interface DengueResponse {
  fetchedAt: string;
  clusters: DengueCluster[];
}

export interface FireHotspot {
  lat: number;
  lon: number;
  observedAt: string;
  confidence: "nominal" | "high";
  /** Fire radiative power in MW. */
  frpMw: number | null;
  satellite: string;
}

export interface FiresResponse {
  fetchedAt: string;
  hotspots: FireHotspot[];
}

// ── Dew point ─────────────────────────────────────────────────────────────────────────────────────

/** Magnus formula (Alduchov and Eskridge 1996), good to about 0.4 °C between −40 and 50 °C. */
export function dewPoint(tempC: number, humidityPct: number): number | null {
  if (!(humidityPct > 0 && humidityPct <= 100) || !Number.isFinite(tempC)) return null;
  const g = Math.log(humidityPct / 100) + (17.625 * tempC) / (243.04 + tempC);
  return (243.04 * g) / (17.625 - g);
}

const FRESHNESS_RANK = { fresh: 0, delayed: 1, stale: 2, unavailable: 3 } as const;
const MAX_PAIR_GAP_MS = 15 * 60_000;

/** Dew point at each station that reported both temperature and humidity within 15 minutes of each other. */
export function dewPoints(temperature: LatestResponse | undefined, humidity: LatestResponse | undefined): LatestResponse["readings"] {
  const byStation = new Map((humidity?.readings ?? []).map((r) => [r.stationExternalId, r]));
  return (temperature?.readings ?? []).flatMap((t) => {
    const h = byStation.get(t.stationExternalId);
    if (!h || Math.abs(Date.parse(t.observedAt) - Date.parse(h.observedAt)) > MAX_PAIR_GAP_MS) return [];
    const value = dewPoint(t.value, h.value);
    if (value === null) return [];
    const older = FRESHNESS_RANK[h.freshness] > FRESHNESS_RANK[t.freshness] ? h : t;
    return [{ ...t, value, observedAt: older.observedAt, freshness: older.freshness }];
  });
}

// ── Reading the grid ──────────────────────────────────────────────────────────────────────────────

/** Position of `at` in the grid's hours: the hour before it and the fraction towards the next. Null outside them. */
export function gridTime(grid: ForecastGrid, at: Date): { i: number; f: number } | null {
  const first = Date.parse(grid.times[0] ?? "");
  const x = (at.getTime() - first) / 3600_000;
  if (!(x >= 0 && x <= grid.times.length - 1)) return null;
  const i = Math.min(Math.floor(x), Math.max(0, grid.times.length - 2));
  return { i, f: x - i };
}

/** One field at one moment, linear between the hours. */
export function fieldAt(hours: number[][], t: { i: number; f: number }): number[] {
  const a = hours[t.i]!;
  const b = hours[t.i + 1] ?? a;
  return a.map((v, k) => v + (b[k]! - v) * t.f);
}

/** Bilinear value at a position, or null outside the grid. */
export function sampleField(grid: Pick<ForecastGrid, "lat0" | "lon0" | "step" | "nx" | "ny">, field: number[], lon: number, lat: number): number | null {
  const x = (lon - grid.lon0) / grid.step;
  const y = (lat - grid.lat0) / grid.step;
  if (!(x >= 0 && y >= 0 && x <= grid.nx - 1 && y <= grid.ny - 1)) return null;
  const i = Math.min(Math.floor(x), grid.nx - 2);
  const j = Math.min(Math.floor(y), grid.ny - 2);
  const at = (a: number, b: number) => field[b * grid.nx + a]!;
  const [fx, fy] = [x - i, y - j];
  return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
}

// ── Wind ──────────────────────────────────────────────────────────────────────────────────────────

export interface WindVector {
  lon: number;
  lat: number;
  /** m/s towards east and north. */
  u: number;
  v: number;
}

/** Meteorological speed and direction (degrees the wind comes FROM) as an east/north vector. */
export function windVector(speed: number, directionFrom: number): { u: number; v: number } {
  const r = (directionFrom * Math.PI) / 180;
  return { u: -speed * Math.sin(r), v: -speed * Math.cos(r) };
}

/** Stations that report both speed and direction and are not stale. */
export function stationWinds(speed: LatestResponse | undefined, direction: LatestResponse | undefined): WindVector[] {
  const usable = (r: { freshness: string }) => r.freshness === "fresh" || r.freshness === "delayed";
  const from = new Map((direction?.readings ?? []).filter(usable).map((r) => [r.stationExternalId, r.value]));
  return (speed?.readings ?? []).flatMap((r) => {
    const d = from.get(r.stationExternalId);
    return d === undefined || !usable(r) || r.lat === null || r.lon === null ? [] : [{ lon: r.lon, lat: r.lat, ...windVector(r.value, d) }];
  });
}

/** Full weight on measurements within this distance of a station, none beyond the second. */
const STATION_NEAR_KM = 10;
const STATION_FAR_KM = 40;
const KM_PER_DEGREE = 111.2;

/**
 * Wind for the animation: an inverse-distance mean of the stations near them, the model further away, and a smooth
 * change between the two. Null where neither knows anything.
 */
export function windAt(stations: WindVector[], model: ((lon: number, lat: number) => { u: number; v: number } | null) | null, lon: number, lat: number): { u: number; v: number } | null {
  let [sw, su, sv, nearest] = [0, 0, 0, Infinity];
  for (const s of stations) {
    // Longitude is within 1% of latitude scale this close to the equator.
    const d2 = ((s.lon - lon) * KM_PER_DEGREE) ** 2 + ((s.lat - lat) * KM_PER_DEGREE) ** 2;
    const w = 1 / (d2 + 1);
    sw += w;
    su += w * s.u;
    sv += w * s.v;
    if (d2 < nearest) nearest = d2;
  }
  const m = model?.(lon, lat) ?? null;
  const x = Math.min(1, Math.max(0, (Math.sqrt(nearest) - STATION_NEAR_KM) / (STATION_FAR_KM - STATION_NEAR_KM)));
  const k = 1 - x * x * (3 - 2 * x);
  if (sw === 0 || k === 0) return m;
  const st = { u: su / sw, v: sv / sw };
  return m ? { u: m.u + (st.u - m.u) * k, v: m.v + (st.v - m.v) * k } : st;
}

// ── Isolines ──────────────────────────────────────────────────────────────────────────────────────

function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** A finer grid through the same values, so isolines curve instead of breaking at every cell. */
export function refine(field: number[], nx: number, ny: number, k: number): { field: number[]; nx: number; ny: number } {
  const [NX, NY] = [(nx - 1) * k + 1, (ny - 1) * k + 1];
  const at = (i: number, j: number) => field[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))]!;
  const out = new Array<number>(NX * NY);
  for (let J = 0; J < NY; J++) {
    const j = Math.min(Math.floor(J / k), ny - 2);
    for (let I = 0; I < NX; I++) {
      const i = Math.min(Math.floor(I / k), nx - 2);
      const row = (b: number) => catmullRom(at(i - 1, b), at(i, b), at(i + 1, b), at(i + 2, b), I / k - i);
      out[J * NX + I] = catmullRom(row(j - 1), row(j), row(j + 1), row(j + 2), J / k - j);
    }
  }
  return { field: out, nx: NX, ny: NY };
}

/** Running mean over 2r + 1 cells each way, as weather charts do, so model rounding does not kink the lines. */
export function blur(field: number[], nx: number, ny: number, r: number): number[] {
  const pass = (src: number[], along: number, count: number, across: number, lines: number) => {
    const out = new Array<number>(src.length);
    for (let l = 0; l < lines; l++) {
      for (let k = 0; k < count; k++) {
        // The window shrinks near the edge and stays centred, so a plain slope is left untouched.
        const w = Math.min(r, k, count - 1 - k);
        let sum = 0;
        for (let d = -w; d <= w; d++) sum += src[l * across + (k + d) * along]!;
        out[l * across + k * along] = sum / (2 * w + 1);
      }
    }
    return out;
  };
  return pass(pass(field, 1, nx, nx, ny), nx, ny, 1, nx);
}

/** Marching squares at one level. Lines are in grid units [x, y]; closed ones repeat their first point. */
export function isolines(field: number[], nx: number, ny: number, level: number): [number, number][][] {
  // A crossing is named by the edge it sits on, so neighbouring cells agree on it exactly.
  const points = new Map<string, [number, number]>();
  const links = new Map<string, string[]>();
  const above = (i: number, j: number) => field[j * nx + i]! >= level;
  const cross = (i: number, j: number, vertical: boolean): string => {
    const key = `${i},${j},${vertical ? "v" : "h"}`;
    if (!points.has(key)) {
      const a = field[j * nx + i]!;
      const b = vertical ? field[(j + 1) * nx + i]! : field[j * nx + i + 1]!;
      const t = (level - a) / (b - a);
      points.set(key, vertical ? [i, j + t] : [i + t, j]);
    }
    return key;
  };
  const link = (a: string, b: string) => {
    links.set(a, [...(links.get(a) ?? []), b]);
    links.set(b, [...(links.get(b) ?? []), a]);
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const [sw, se, ne, nw] = [above(i, j), above(i + 1, j), above(i + 1, j + 1), above(i, j + 1)];
      const edges: string[] = [];
      if (sw !== se) edges.push(cross(i, j, false)); // south
      if (se !== ne) edges.push(cross(i + 1, j, true)); // east
      if (nw !== ne) edges.push(cross(i, j + 1, false)); // north
      if (sw !== nw) edges.push(cross(i, j, true)); // west
      if (edges.length === 2) link(edges[0]!, edges[1]!);
      else if (edges.length === 4) {
        // Saddle: the centre value decides which corners belong together.
        const centre = (field[j * nx + i]! + field[j * nx + i + 1]! + field[(j + 1) * nx + i]! + field[(j + 1) * nx + i + 1]!) / 4 >= level;
        if (centre === sw) {
          link(edges[0]!, edges[1]!);
          link(edges[2]!, edges[3]!);
        } else {
          link(edges[0]!, edges[3]!);
          link(edges[1]!, edges[2]!);
        }
      }
    }
  }
  const seen = new Set<string>();
  const lines: [number, number][][] = [];
  const walk = (start: string) => {
    const line = [points.get(start)!];
    seen.add(start);
    let at = start;
    for (;;) {
      const next = links.get(at)!.find((k) => !seen.has(k));
      if (!next) break;
      seen.add(next);
      line.push(points.get(next)!);
      at = next;
    }
    if (line.length > 2 && links.get(at)!.includes(start)) line.push(line[0]!);
    if (line.length > 1) lines.push(line);
  };
  for (const [key, ends] of links) if (ends.length === 1 && !seen.has(key)) walk(key); // open lines first
  for (const key of links.keys()) if (!seen.has(key)) walk(key);
  return lines;
}

export interface Isobar {
  hPa: number;
  line: [number, number][];
}

/** Isobars every `interval` hPa, as [longitude, latitude] lines. */
export function isobars(grid: ForecastGrid, pressure: number[], interval = 0.5, smooth = 6): Isobar[] {
  const fine = refine(pressure, grid.nx, grid.ny, smooth);
  for (let i = 0; i < 2; i++) fine.field = blur(fine.field, fine.nx, fine.ny, smooth / 2);
  const lo = Math.ceil(Math.min(...fine.field) / interval);
  const hi = Math.floor(Math.max(...fine.field) / interval);
  const out: Isobar[] = [];
  for (let n = lo; n <= hi; n++) {
    for (const line of isolines(fine.field, fine.nx, fine.ny, n * interval)) {
      out.push({ hPa: n * interval, line: line.map(([x, y]) => [grid.lon0 + (x / smooth) * grid.step, grid.lat0 + (y / smooth) * grid.step]) });
    }
  }
  return out;
}
