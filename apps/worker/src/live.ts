// Sources fetched on demand and cached at the edge, never stored: model grid, aircraft, dengue clusters, fire hotspots.
// Nothing runs unless someone has the layer switched on.

import type { Aircraft, DengueCluster, DengueResponse, FireHotspot, FiresResponse, FlightsResponse, ForecastGrid } from "@sg-observatory/shared";
import { REGION_BOUNDS, SG_CENTER } from "@sg-observatory/shared";

export type FetchImpl = typeof fetch;

const HEADERS = { accept: "*/*", "user-agent": "sg-observatory" };

async function get(url: string, f: FetchImpl, headers: Record<string, string> = {}): Promise<Response> {
  const res = await f(url, { headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${new URL(url).hostname}: HTTP ${res.status}`);
  return res;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

// ── Model pressure and wind (Open-Meteo, ECMWF IFS 0.25°) ─────────────────────────────────────────

const [[WEST, SOUTH], [EAST, NORTH]] = REGION_BOUNDS;
const STEP = 1;
const NX = Math.round((EAST - WEST) / STEP) + 1;
const NY = Math.round((NORTH - SOUTH) / STEP) + 1;
/** Hours kept around now: the replay range behind, and enough ahead to outlive the cache. */
const HOURS_BACK = 73;
const HOURS_AHEAD = 24;

export function gridUrl(): string {
  const lat: number[] = [];
  const lon: number[] = [];
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) (lat.push(SOUTH + j * STEP), lon.push(WEST + i * STEP));
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.join(",")}&longitude=${lon.join(",")}` +
    "&hourly=pressure_msl,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&models=ecmwf_ifs025&past_days=4&forecast_days=3"
  );
}

export function normaliseGrid(body: unknown, now: Date): ForecastGrid {
  const cells = body as { hourly?: { time?: string[]; pressure_msl?: number[]; wind_speed_10m?: number[]; wind_direction_10m?: number[] } }[];
  if (!Array.isArray(cells) || cells.length !== NX * NY) throw new Error("open-meteo: unexpected number of grid points");
  const times = cells[0]!.hourly?.time ?? [];
  const grid: ForecastGrid = { fetchedAt: now.toISOString(), model: "ECMWF IFS", lat0: SOUTH, lon0: WEST, step: STEP, nx: NX, ny: NY, times: [], pressure: [], u: [], v: [] };
  times.forEach((t, h) => {
    const ms = Date.parse(`${t}Z`);
    if (ms < now.getTime() - HOURS_BACK * 3600_000 || ms > now.getTime() + HOURS_AHEAD * 3600_000) return;
    const [p, u, v]: [number[], number[], number[]] = [[], [], []];
    for (const c of cells) {
      const [pressure, speed, from] = [num(c.hourly?.pressure_msl?.[h]), num(c.hourly?.wind_speed_10m?.[h]), num(c.hourly?.wind_direction_10m?.[h])];
      if (pressure === null || speed === null || from === null) throw new Error(`open-meteo: missing value at ${t}`);
      const r = (from * Math.PI) / 180;
      p.push(pressure);
      u.push(Math.round(-speed * Math.sin(r) * 100) / 100);
      v.push(Math.round(-speed * Math.cos(r) * 100) / 100);
    }
    grid.times.push(new Date(ms).toISOString());
    grid.pressure.push(p);
    grid.u.push(u);
    grid.v.push(v);
  });
  if (grid.times.length < 2) throw new Error("open-meteo: no usable hours");
  return grid;
}

export async function loadGrid(f: FetchImpl, now = new Date()): Promise<ForecastGrid> {
  return normaliseGrid(await (await get(gridUrl(), f)).json(), now);
}

// ── Aircraft (adsb.fi, then adsb.lol; both use the ADSBexchange v2 format) ────────────────────────

const RADIUS_NM = 250;
const MAX_POSITION_AGE_S = 60;

export function normaliseAircraft(body: unknown): Aircraft[] {
  const list = (body as { ac?: unknown }).ac;
  if (!Array.isArray(list)) throw new Error("aircraft: no list in the answer");
  return (list as Record<string, unknown>[]).flatMap((a) => {
    const [lat, lon, hex] = [num(a.lat), num(a.lon), text(a.hex)];
    const age = num(a.seen_pos) ?? 0;
    if (lat === null || lon === null || hex === null || age > MAX_POSITION_AGE_S) return [];
    return [{
      hex,
      callsign: text(a.flight),
      registration: text(a.r),
      type: text(a.desc) ?? text(a.t),
      lat,
      lon,
      altitudeFt: num(a.alt_baro),
      onGround: a.alt_baro === "ground",
      speedKt: num(a.gs),
      track: num(a.track) ?? num(a.true_heading),
      climbFpm: num(a.baro_rate),
      ageSeconds: Math.round(age),
    }];
  });
}

export async function loadFlights(f: FetchImpl, now = new Date()): Promise<FlightsResponse> {
  const [lon, lat] = SG_CENTER;
  const providers = [
    ["adsb.fi", `https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${RADIUS_NM}`],
    ["adsb.lol", `https://api.adsb.lol/v2/point/${lat}/${lon}/${RADIUS_NM}`],
  ] as const;
  const errors: string[] = [];
  for (const [source, url] of providers) {
    try {
      return { fetchedAt: now.toISOString(), source, aircraft: normaliseAircraft(await (await get(url, f)).json()) };
    } catch (err) {
      errors.push((err as Error).message);
    }
  }
  throw new Error(errors.join("; "));
}

// ── Dengue clusters (NEA via data.gov.sg) ─────────────────────────────────────────────────────────

const DENGUE_DATASET = "https://api-open.data.gov.sg/v1/public/api/datasets/d_dbfabf16158d1b0e1c420627c0819168/poll-download";

/** "20261221161801" is Singapore time. */
function sgtStamp(v: unknown): string | null {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(String(v ?? ""));
  if (!m) return null;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00`);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function normaliseDengue(body: unknown): DengueCluster[] {
  const features = (body as { features?: unknown }).features;
  if (!Array.isArray(features)) throw new Error("dengue: no features in the file");
  return features.flatMap((f) => {
    const p = f?.properties ?? {};
    const cases = num(p.CASE_SIZE);
    if (f?.geometry?.type !== "Polygon" || cases === null) return [];
    const rings = (f.geometry.coordinates as number[][][]).map((ring) => ring.map(([x, y]) => [x!, y!] as [number, number]));
    return [{ id: String(p.OBJECTID), locality: text(p.LOCALITY) ?? "Unnamed cluster", cases, updatedAt: sgtStamp(p.FMEL_UPD_D), rings }];
  });
}

export async function loadDengue(f: FetchImpl, apiKey?: string, now = new Date()): Promise<DengueResponse> {
  const poll = (await (await get(DENGUE_DATASET, f, apiKey ? { "x-api-key": apiKey } : {})).json()) as { data?: { url?: string } };
  const url = poll.data?.url;
  if (!url?.startsWith("https://")) throw new Error("dengue: no download link");
  return { fetchedAt: now.toISOString(), clusters: normaliseDengue(await (await get(url, f)).json()) };
}

// ── Fire hotspots (NASA FIRMS public 24 h files, no key) ──────────────────────────────────────────

const FIRMS = "https://firms.modaps.eosdis.nasa.gov/data/active_fire";
const FIRE_FILES = [
  ["Suomi NPP", `${FIRMS}/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_SouthEast_Asia_24h.csv`],
  ["NOAA-20", `${FIRMS}/noaa-20-viirs-c2/csv/J1_VIIRS_C2_SouthEast_Asia_24h.csv`],
  ["NOAA-21", `${FIRMS}/noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_24h.csv`],
] as const;

/** Low-confidence pixels (often sun glint) are left out, as is everything outside the map. */
export function parseFires(csv: string, satellite: string): FireHotspot[] {
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  const col = Object.fromEntries((head ?? "").split(",").map((name, i) => [name, i]));
  for (const c of ["latitude", "longitude", "acq_date", "acq_time", "confidence", "frp"]) if (!(c in col)) throw new Error(`fires: column ${c} is missing`);
  return lines.flatMap((line) => {
    const cell = line.split(",");
    const [lat, lon] = [num(cell[col.latitude!]), num(cell[col.longitude!])];
    const confidence = cell[col.confidence!];
    if (lat === null || lon === null || lat < SOUTH || lat > NORTH || lon < WEST || lon > EAST) return [];
    if (confidence !== "nominal" && confidence !== "high") return [];
    const time = cell[col.acq_time!]!.padStart(4, "0");
    const at = Date.parse(`${cell[col.acq_date!]}T${time.slice(0, 2)}:${time.slice(2)}:00Z`);
    return Number.isFinite(at) ? [{ lat, lon, observedAt: new Date(at).toISOString(), confidence, frpMw: num(cell[col.frp!]), satellite }] : [];
  });
}

export async function loadFires(f: FetchImpl, now = new Date()): Promise<FiresResponse> {
  const files = await Promise.allSettled(FIRE_FILES.map(async ([name, url]) => parseFires(await (await get(url, f)).text(), name)));
  const ok = files.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (ok.length === 0) throw new Error((files[0] as PromiseRejectedResult).reason?.message ?? "fires: no file loaded");
  return { fetchedAt: now.toISOString(), hotspots: ok.flat() };
}

// ── Edge cache ────────────────────────────────────────────────────────────────────────────────────

const STORED_AT = "x-stored-at";
/** After a failure, wait this long before asking the source again. */
const FAILURE_PAUSE_S = 15;

export interface CachePolicy {
  /** Ask the source again after this long. */
  freshSeconds: number;
  /** If the source fails, keep answering with the last copy for this long. Its own fetchedAt shows its age. */
  staleSeconds: number;
}

type EdgeCache = Pick<Cache, "match" | "put">;

/** Returns the JSON body, from the cache when it is recent enough. Throws only when there is no usable copy. */
export async function cachedJson(cache: EdgeCache | undefined, key: string, policy: CachePolicy, load: () => Promise<unknown>, now = Date.now()): Promise<string> {
  const url = `https://cache.sg-observatory/${key}`;
  const entry = (body: string, seconds: number) => new Response(body, { headers: { "cache-control": `public, max-age=${seconds}`, [STORED_AT]: String(now) } });
  const hit = await cache?.match(url);
  if (hit && now - Number(hit.headers.get(STORED_AT)) < policy.freshSeconds * 1000) return hit.text();
  const failed = await cache?.match(`${url}/failed`);
  try {
    if (failed) throw new Error(await failed.text());
    const body = JSON.stringify(await load());
    await cache?.put(url, entry(body, policy.staleSeconds));
    return body;
  } catch (err) {
    if (!failed) {
      console.error(`live ${key}: ${(err as Error).message}`);
      await cache?.put(`${url}/failed`, entry((err as Error).message, FAILURE_PAUSE_S));
    }
    if (hit) return hit.text();
    throw err;
  }
}
