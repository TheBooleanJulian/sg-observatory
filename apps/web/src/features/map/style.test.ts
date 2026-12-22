import { describe, expect, it } from "vitest";
import { LAYER_REGISTRY } from "@sg-observatory/shared";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { buildStyle } from "./style";

describe.each(["dark", "light"] as const)("base map style (%s)", (theme) => {
  const style = buildStyle(theme);
  const ids = style.layers.map((l) => l.id);

  it("passes MapLibre's own style validation (an invalid layer is silently dropped at runtime)", () => {
    expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
  });

  it("has unique layer ids", () => {
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("defines every style layer the registry toggles", () => {
    for (const layer of LAYER_REGISTRY.filter((l) => l.status === "available")) {
      for (const styleId of layer.styleLayers) expect(ids, `${layer.id} -> ${styleId}`).toContain(styleId);
    }
  });

  it("extrudes buildings from tile heights, never a constant", () => {
    const b = style.layers.find((l) => l.id === "building-3d");
    expect(b?.type).toBe("fill-extrusion");
    expect(JSON.stringify(b)).toContain("render_height");
  });

  it("draws everything from the declared tile source", () => {
    for (const l of style.layers) if ("source" in l) expect(Object.keys(style.sources)).toContain(l.source);
  });
});
