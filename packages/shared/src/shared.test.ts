import { describe, expect, it } from "vitest";
import {
  freshnessOf,
  CAMERA_PRESETS,
  LAYER_CATEGORIES,
  LAYER_REGISTRY,
  SG_MAX_BOUNDS,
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
    expect(toggleLayer(vis, "radar")).toBe(vis);
    expect(toggleLayer(vis, "humidity").humidity).toBe(true);
    expect(toggleLayer(vis, "no-such-layer")).toBe(vis);
  });

  it("sets a whole category without touching pending layers", () => {
    const off = setCategory(defaultVisibility(), "basemap", false);
    expect(off.buildings).toBe(false);
    expect(off.labels).toBe(false);
    const weatherOn = setCategory(defaultVisibility(), "weather", true);
    expect(weatherOn.radar).toBe(false);
    expect(weatherOn.humidity).toBe(true);
  });
});

describe("camera presets", () => {
  it("all sit inside the camera bounds", () => {
    const [[w, s], [e, n]] = SG_MAX_BOUNDS;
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
