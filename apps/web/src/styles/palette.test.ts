import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapPalette, mix } from "./palette";
import { dark, light } from "./tokens";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

function contrast(a: string, b: string): number {
  const lum = (hex: string) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("map palette", () => {
  it("uses the same token values as the interface's tokens.css", () => {
    for (const set of [dark, light]) for (const [name, value] of Object.entries(set)) expect(css).toContain(`--${name}: ${value};`);
  });

  it("mixes between two tokens", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#05060d", "#00e5ff", 0)).toBe("#05060d");
  });

  it.each(["dark", "light"] as const)("keeps map text readable on land and water (%s)", (theme) => {
    const p = mapPalette(theme);
    for (const ground of [p.land, p.water, p.park]) {
      expect(contrast(p.text, ground)).toBeGreaterThan(4.5);
      expect(contrast(p.textMuted, ground)).toBeGreaterThan(4.5);
    }
    expect(contrast(p.waterLabel, p.water)).toBeGreaterThan(4.5);
  });
});
