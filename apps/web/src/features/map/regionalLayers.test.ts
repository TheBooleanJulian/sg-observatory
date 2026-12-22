import { describe, expect, it } from "vitest";
import type { Aircraft, ForecastGrid } from "@sg-observatory/shared";
import { radarAt, radarFrames } from "../../stores/regional";
import { altitudeLabel, fireFeatures, flightFeatures, pressureFeatures } from "./regionalLayers";

const at = (iso: string) => new Date(iso);

describe("regional layers", () => {
  it("are empty until their source answers", () => {
    const now = at("2026-12-23T00:00:00Z");
    for (const fc of [flightFeatures(undefined), fireFeatures(undefined, now), pressureFeatures(undefined, now)]) expect(fc.features).toEqual([]);
  });

  it("draws isobars only for hours the model covers", () => {
    const row = [1008, 1009, 1010, 1011];
    const p = [...row, ...row, ...row];
    const grid: ForecastGrid = { fetchedAt: "", model: "", lat0: 0, lon0: 100, step: 1, nx: 4, ny: 3, times: ["2026-12-23T00:00:00Z", "2026-12-23T01:00:00Z"], pressure: [p, p], u: [], v: [] };
    const labels = pressureFeatures(grid, at("2026-12-23T00:30:00Z")).features.map((f) => f.properties?.label);
    expect(labels).toContain("1009 hPa");
    expect(labels).toContain("1009.5 hPa");
    expect(pressureFeatures(grid, at("2026-12-24T00:00:00Z")).features).toEqual([]);
  });

  it("names aircraft by callsign, then registration, then address", () => {
    const a: Aircraft = { hex: "76cc66", callsign: "SIA605", registration: "9V-SMF", type: null, lat: 1, lon: 103, altitudeFt: 35_000, onGround: false, speedKt: 1, track: null, climbFpm: null, ageSeconds: 0 };
    const labels = flightFeatures({ fetchedAt: "", source: "adsb.fi", aircraft: [a, { ...a, callsign: null, altitudeFt: 5020 }, { ...a, callsign: null, registration: null, onGround: true }] }).features.map((f) => f.properties?.label);
    expect(labels).toEqual(["SIA605\nFL350", "9V-SMF\n5000 ft", "76CC66\nOn ground"]);
    expect(altitudeLabel(null, false)).toBe("Altitude not sent");
  });

  it("never replays a hotspot before the satellite saw it", () => {
    const h = { lat: 1, lon: 103, observedAt: "2026-12-22T18:00:00Z", confidence: "high" as const, frpMw: null, satellite: "NOAA-20" };
    expect(fireFeatures({ fetchedAt: "", hotspots: [h] }, at("2026-12-22T17:59:00Z")).features).toHaveLength(0);
    expect(fireFeatures({ fetchedAt: "", hotspots: [h] }, at("2026-12-22T18:00:00Z")).features).toHaveLength(1);
  });

  it("picks the radar frame for the shown moment and none when it is too old", () => {
    const t = Date.parse("2026-12-23T00:00:00Z");
    const frames = radarFrames({ host: "https://tiles.example", radar: { past: [{ time: t / 1000, path: "/a" }, { time: t / 1000 + 600, path: "/b" }] } });
    expect(radarAt(frames, new Date(t + 5 * 60_000))?.tiles).toBe("https://tiles.example/a/512/{z}/{x}/{y}/2/1_1.png");
    expect(radarAt(frames, new Date(t + 12 * 60_000))?.time).toBe(t + 600_000);
    expect(radarAt(frames, new Date(t - 1))).toBeNull();
    expect(radarAt(frames, new Date(t + 60 * 60_000))).toBeNull();
    expect(radarFrames({ host: "http://insecure" })).toEqual([]);
  });
});
