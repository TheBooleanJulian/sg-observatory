import { describe, expect, it } from "vitest";
import {
  activeFloodAlerts,
  bandOf,
  latestAt,
  strikesAt,
  type FloodMessage,
  freshnessOf,
  CAMERA_PRESETS,
  LAYER_CATEGORIES,
  LAYER_REGISTRY,
  REGION_BOUNDS,
  zoomForWidth,
  defaultVisibility,
  parseMetres,
  resolveBuildingHeight,
  setCategory,
  toggleLayer,
} from "./index";

describe("layer registry", () => {
  it("has unique ids and known categories", () => {
    const ids = LAYER_REGISTRY.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    const cats = new Set(LAYER_CATEGORIES.map((c) => c.id));
    for (const layer of LAYER_REGISTRY) expect(cats.has(layer.category)).toBe(true);
  });

  it("never maps one style layer to two toggles", () => {
    const styleIds = LAYER_REGISTRY.flatMap((l) => l.styleLayers);
    expect(new Set(styleIds).size).toBe(styleIds.length);
  });

  it("gives every available layer something to draw and every pending layer a phase", () => {
    for (const layer of LAYER_REGISTRY) {
      if (layer.status === "available") expect(layer.styleLayers.length).toBeGreaterThan(0);
      else expect(layer.phase).toBeGreaterThan(1);
      if (layer.status === "panel") expect(layer.styleLayers).toEqual([]);
    }
  });

  it("starts with pending layers off", () => {
    const vis = defaultVisibility();
    for (const layer of LAYER_REGISTRY.filter((l) => l.status === "pending")) expect(vis[layer.id]).toBe(false);
    expect(vis.buildings).toBe(true);
  });

  it("toggles available layers and refuses pending ones", () => {
    const vis = defaultVisibility();
    expect(toggleLayer(vis, "buildings").buildings).toBe(false);
    expect(toggleLayer(vis, "coastal")).toBe(vis);
    expect(toggleLayer(vis, "humidity").humidity).toBe(true);
    expect(toggleLayer(vis, "no-such-layer")).toBe(vis);
  });

  it("sets a whole category without touching pending layers", () => {
    const vis = defaultVisibility();
    const off = setCategory(vis, "basemap", false);
    expect(off.buildings).toBe(false);
    expect(off.labels).toBe(false);
    const weatherOn = setCategory(defaultVisibility(), "weather", true);
    expect(setCategory(vis, "water-flooding", true).coastal).toBe(false);
    expect(weatherOn.humidity).toBe(true);
  });
});

describe("camera presets", () => {
  it("all sit inside the camera bounds", () => {
    const [[w, s], [e, n]] = REGION_BOUNDS;
    for (const p of CAMERA_PRESETS) {
      expect(p.center[0]).toBeGreaterThan(w);
      expect(p.center[0]).toBeLessThan(e);
      expect(p.center[1]).toBeGreaterThan(s);
      expect(p.center[1]).toBeLessThan(n);
    }
  });
});

describe("zoomForWidth", () => {
  it("keeps the preset zoom on wide screens and zooms out on narrow ones", () => {
    expect(zoomForWidth(11, 1400)).toBe(11);
    expect(zoomForWidth(11, 450)).toBeCloseTo(10);
    expect(zoomForWidth(11, 0)).toBe(11);
  });
});

describe("building heights", () => {
  it("parses OSM metre values and rejects ambiguous ones", () => {
    expect(parseMetres("45")).toBe(45);
    expect(parseMetres("45.5 m")).toBe(45.5);
    expect(parseMetres("12;14")).toBe(12);
    expect(parseMetres("150 ft")).toBeNull();
    expect(parseMetres("tall")).toBeNull();
    expect(parseMetres(null)).toBeNull();
  });

  it("prefers known height, then levels, then the estimate", () => {
    expect(resolveBuildingHeight({ height: "120", "building:levels": "10" })).toMatchObject({ heightM: 120, source: "known" });
    expect(resolveBuildingHeight({ "building:levels": "12" })).toMatchObject({ heightM: 12 * 3.2, source: "levels" });
    expect(resolveBuildingHeight({})).toMatchObject({ heightM: 6, source: "estimated" });
  });

  it("uses the configured floor height", () => {
    const r = resolveBuildingHeight({ "building:levels": 10 }, { floorHeightM: 4, estimatedHeightM: 6, maxPlausibleHeightM: 320 });
    expect(r.heightM).toBe(40);
  });

  it("drops implausible values and falls back to flat when estimates are disabled", () => {
    expect(resolveBuildingHeight({ height: "9000" }).source).toBe("estimated");
    expect(resolveBuildingHeight({ "building:levels": "2.5" }).source).toBe("estimated");
    const flat = resolveBuildingHeight({}, { floorHeightM: 3.2, estimatedHeightM: null, maxPlausibleHeightM: 320 });
    expect(flat).toEqual({ heightM: 0, minHeightM: 0, source: "flat" });
  });

  it("keeps min_height for building parts", () => {
    expect(resolveBuildingHeight({ height: "200", min_height: "190" })).toMatchObject({ heightM: 200, minHeightM: 190 });
  });
});

describe("freshnessOf", () => {
  const now = new Date("2026-12-21T01:00:00Z");
  const ago = (s: number) => new Date(now.getTime() - s * 1000).toISOString();
  it("judges against the poll interval when the source is faster", () => {
    expect(freshnessOf(ago(500), 60, now)).toBe("fresh"); // 2 × 300 s
    expect(freshnessOf(ago(700), 60, now)).toBe("delayed");
    expect(freshnessOf(ago(1300), 60, now)).toBe("stale");
  });
  it("does not count a source's normal publishing lag as delay", () => {
    expect(freshnessOf(ago(660), 300, now)).toBe("delayed");
    expect(freshnessOf(ago(660), 300, now, 300, 600)).toBe("fresh");
    expect(freshnessOf(ago(25 * 3600), 300, now, 300, 600)).toBe("unavailable");
  });

  it("is unavailable after 24 h, or with no valid time", () => {
    expect(freshnessOf(ago(25 * 3600), 60, now)).toBe("unavailable");
    expect(freshnessOf(null, 60, now)).toBe("unavailable");
    expect(freshnessOf("not a date", 60, now)).toBe("unavailable");
  });
});

describe("advisory bands", () => {
  it("switches exactly at the published limits", () => {
    expect([50, 51, 101, 201, 301].map((v) => bandOf("psi_24h", v)?.label)).toEqual(["Good", "Moderate", "Unhealthy", "Very unhealthy", "Hazardous"]);
    expect([55, 56, 151, 251].map((v) => bandOf("pm25_1h", v)?.label)).toEqual(["Normal", "Elevated", "High", "Very high"]);
    expect([30.9, 31, 33].map((v) => bandOf("wbgt", v)?.label)).toEqual(["Low", "Moderate", "High"]);
    expect([2, 3, 6, 8, 11].map((v) => bandOf("uv_index", v)?.label)).toEqual(["Low", "Moderate", "High", "Very high", "Extreme"]);
    expect(bandOf("air_temperature", 30)).toBeNull();
  });
});

describe("flood alerts", () => {
  const msg = (identifier: string, msgType: string, observedAt: string, references: string[] = []): FloodMessage => ({
    identifier, msgType, observedAt, references, headline: "", description: "", instruction: "", area: "", severity: "", lat: 1.3, lon: 103.8,
  });
  const messages = [msg("b", "Cancel", "2026-12-01T16:29:00+08:00", ["a"]), msg("a", "Alert", "2026-12-01T16:03:00+08:00")];
  const active = (t: string, m = messages) => activeFloodAlerts(m, new Date(t)).map((x) => x.identifier);

  it("is active from the alert until its cancellation", () => {
    expect(active("2026-12-01T16:00:00+08:00")).toEqual([]);
    expect(active("2026-12-01T16:10:00+08:00")).toEqual(["a"]);
    expect(active("2026-12-01T16:30:00+08:00")).toEqual([]);
  });
  it("replaces an alert by its update, and expires one whose cancellation never came", () => {
    const m = [msg("a", "Alert", "2026-12-01T16:00:00+08:00"), msg("u", "Update", "2026-12-01T17:00:00+08:00", ["a"])];
    expect(active("2026-12-01T17:30:00+08:00", m)).toEqual(["u"]);
    expect(active("2026-12-01T21:30:00+08:00", m)).toEqual([]);
  });
});

describe("replay", () => {
  const from = "2026-12-22T00:00:00.000Z";
  const at = (min: number) => new Date(Date.parse(from) + min * 60_000);
  const h = { metric: "rainfall_5min" as const, from, to: at(120).toISOString(), series: [
    { id: "S1", name: "One", lat: 1.3, lon: 103.8, points: [[0, 0], [5, 2.4], [90, 0]] as [number, number][] },
    { id: "S2", name: "Two", lat: 1.4, lon: 103.9, points: [[60, 1]] as [number, number][] },
  ] };

  it("shows the last reading at or before the moment, never a later one", () => {
    expect(latestAt(h, at(4)).readings.map((r) => [r.stationExternalId, r.value])).toEqual([["S1", 0]]);
    expect(latestAt(h, at(5)).readings[0]!.value).toBe(2.4);
    expect(latestAt(h, at(5)).observedAt).toBe(at(5).toISOString());
  });
  it("judges freshness at the replayed moment, so a gap shows as stale", () => {
    expect(latestAt(h, at(6)).readings[0]!.freshness).toBe("fresh");
    expect(latestAt(h, at(80)).readings.map((r) => r.freshness)).toEqual(["stale", "fresh"]);
  });
  it("has nothing before the first reading", () => {
    expect(latestAt(h, at(-1))).toMatchObject({ observedAt: null, freshness: "unavailable", readings: [] });
  });
  it("returns only the strikes inside the window", () => {
    const s = { from, to: h.to, truncated: false, strikes: [[1, 1.3, 103.8, "C"], [20, 1.3, 103.8, "C"], [40, 1.3, 103.8, "G"]] as [number, number, number, string][] };
    expect(strikesAt(s, at(31), 30).strikes.map((x) => x.observedAt)).toEqual([at(20).toISOString()]);
    expect(strikesAt(s, at(45), 30).strikes.map((x) => x.type)).toEqual(["G", "C"]);
  });
});
