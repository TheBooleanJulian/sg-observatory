import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { cachedJson, gridUrl, loadFires, loadFlights, normaliseAircraft, normaliseDengue, normaliseGrid, parseFires } from "../src/live";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("model grid", () => {
  const now = new Date("2026-12-23T06:00:00Z");
  const points = 13 * 12;
  const cell = (time: string[]) => ({ hourly: { time, pressure_msl: time.map(() => 1010.2), wind_speed_10m: time.map(() => 4), wind_direction_10m: time.map(() => 90) } });

  it("asks for one point per grid cell", () => {
    expect(new URL(gridUrl()).searchParams.get("latitude")!.split(",")).toHaveLength(points);
  });
  it("keeps only hours near now and stores where the wind blows to", () => {
    const g = normaliseGrid(Array(points).fill(cell(["2026-12-18T00:00", "2026-12-23T05:00", "2026-12-23T06:00", "2026-12-26T00:00"])), now);
    expect(g.times).toEqual(["2026-12-23T05:00:00.000Z", "2026-12-23T06:00:00.000Z"]);
    expect(g.u[0]![0]).toBe(-4); // an easterly blows west
    expect(g.v[0]![0]).toBeCloseTo(0);
  });
  it("refuses gaps instead of filling them", () => {
    const cells = Array.from({ length: points }, () => cell(["2026-12-23T05:00", "2026-12-23T06:00"]));
    cells[7]!.hourly.pressure_msl[1] = null as unknown as number;
    expect(() => normaliseGrid(cells, now)).toThrow(/missing value/);
    expect(() => normaliseGrid(cells.slice(1), now)).toThrow(/grid points/);
  });
});

describe("aircraft", () => {
  const plane = { hex: "76cc66", flight: "SIA605  ", r: "9V-SMF", t: "A359", desc: "AIRBUS A-350-900", alt_baro: 5000, gs: 210.4, track: 20, baro_rate: -800, lat: 1.3, lon: 103.9, seen_pos: 1.2 };
  it("trims callsigns, marks ground traffic and drops old or missing positions", () => {
    const out = normaliseAircraft({ ac: [plane, { ...plane, hex: "b", alt_baro: "ground" }, { ...plane, hex: "c", seen_pos: 90 }, { hex: "d" }] });
    expect(out.map((a) => a.hex)).toEqual(["76cc66", "b"]);
    expect(out[0]).toMatchObject({ callsign: "SIA605", altitudeFt: 5000, onGround: false, ageSeconds: 1 });
    expect(out[1]).toMatchObject({ altitudeFt: null, onGround: true });
  });
  it("sends the key when there is one", async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => json({ ac: [plane] }));
    expect((await loadFlights(f as unknown as typeof fetch, "k")).aircraft).toHaveLength(1);
    expect(f.mock.calls[0]![1]!.headers).toMatchObject({ "x-api-key": "k" });
    await loadFlights(f as unknown as typeof fetch);
    expect(f.mock.calls[1]![1]!.headers).not.toHaveProperty("x-api-key");
  });
});

describe("dengue clusters", () => {
  it("reads the locality, cases and Singapore time stamp", () => {
    const f = { geometry: { type: "Polygon", coordinates: [[[103.8, 1.3], [103.9, 1.3], [103.8, 1.4], [103.8, 1.3]]] }, properties: { OBJECTID: 5, LOCALITY: "Thomson Cl", CASE_SIZE: 24, FMEL_UPD_D: "20261221161801" } };
    expect(normaliseDengue({ features: [f, { properties: {} }] })).toEqual([{ id: "5", locality: "Thomson Cl", cases: 24, updatedAt: "2026-12-21T08:18:01.000Z", rings: f.geometry.coordinates }]);
  });
});

describe("fire hotspots", () => {
  const head = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight";
  const csv = [head, "1.5,103.4,333,0.4,0.3,2026-12-21,0644,N20,nominal,2,292,4.3,D", "1.5,103.4,333,0.4,0.3,2026-12-21,44,N20,low,2,292,4.3,D", "15,103.4,333,0.4,0.3,2026-12-21,0644,N20,high,2,292,4.3,D"].join("\n");
  it("keeps confident hotspots inside the region", () => {
    expect(parseFires(csv, "NOAA-20")).toEqual([{ lat: 1.5, lon: 103.4, observedAt: "2026-12-21T06:44:00.000Z", confidence: "nominal", frpMw: 4.3, satellite: "NOAA-20" }]);
    expect(parseFires(head + "\n", "x")).toEqual([]);
    expect(() => parseFires("<html>", "x")).toThrow(/missing/);
  });
  it("survives one satellite file failing, not all", async () => {
    const some = vi.fn(async (url: string) => (url.includes("noaa-20") ? new Response(csv) : new Response("", { status: 500 })));
    expect((await loadFires(some as unknown as typeof fetch)).hotspots).toHaveLength(1);
    await expect(loadFires((async () => new Response("", { status: 500 })) as unknown as typeof fetch)).rejects.toThrow(/HTTP 500/);
  });
});

describe("edge cache", () => {
  const fakeCache = () => {
    const m = new Map<string, Response>();
    return { match: async (k: any) => m.get(String(k))?.clone(), put: async (k: any, r: Response) => void m.set(String(k), r) };
  };
  const policy = { freshSeconds: 10, staleSeconds: 100, pauseSeconds: 15 };
  it("asks once while fresh, then again, and serves the old copy when the source fails", async () => {
    const cache = fakeCache();
    const load = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2).mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await cachedJson(cache, "k", policy, load, 0)).toBe("1");
    expect(await cachedJson(cache, "k", policy, load, 9_000)).toBe("1");
    expect(await cachedJson(cache, "k", policy, load, 10_000)).toBe("2");
    expect(await cachedJson(cache, "k", policy, load, 30_000)).toBe("2");
    expect(await cachedJson(cache, "k", policy, load, 31_000)).toBe("2"); // paused after the failure
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe("routes", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("answers 503 without details when a source is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    const res = await createApp().request("/api/v1/flights", {}, {});
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "source_unavailable", message: "The source is not answering" } });
  });
});
