import { describe, expect, it } from "vitest";
import type { LatestReading, LatestResponse } from "./observations";
import { blur, carryForward, dewPoint, dewPoints, fieldAt, gridTime, isobars, isolines, refine, sampleField, stationWinds, windAt, windVector, type ForecastGrid } from "./region";

const reading = (id: string, value: number, observedAt = "2026-12-23T00:00:00.000Z", freshness: LatestReading["freshness"] = "fresh"): LatestReading =>
  ({ stationExternalId: id, stationName: id, lat: 1.35, lon: 103.8, value, unit: "", observedAt, freshness });
const latest = (readings: LatestReading[]) => ({ readings }) as LatestResponse;

const grid: ForecastGrid = {
  fetchedAt: "", model: "", lat0: 0, lon0: 100, step: 1, nx: 3, ny: 3,
  times: ["2026-12-23T00:00:00.000Z", "2026-12-23T01:00:00.000Z"],
  pressure: [[1008, 1009, 1010, 1008, 1009, 1010, 1008, 1009, 1010], [1010, 1011, 1012, 1010, 1011, 1012, 1010, 1011, 1012]],
  u: [], v: [],
};

describe("dew point", () => {
  it("matches published values and equals the air temperature at saturation", () => {
    expect(dewPoint(30, 70)).toBeCloseTo(23.9, 1);
    expect(dewPoint(25, 100)).toBeCloseTo(25, 6);
    expect(dewPoint(25, 0)).toBeNull();
  });
  it("needs both readings from the same station at about the same time, and is as fresh as the older one", () => {
    const t = latest([reading("A", 30), reading("B", 30), reading("C", 30)]);
    const h = latest([reading("A", 70, undefined, "delayed"), reading("B", 70, "2026-12-22T23:00:00.000Z")]);
    expect(dewPoints(t, h).map((r) => [r.stationExternalId, r.freshness])).toEqual([["A", "delayed"]]);
  });
});

describe("forecast grid", () => {
  it("interpolates in time and space and answers null outside", () => {
    const t = gridTime(grid, new Date("2026-12-23T00:30:00Z"))!;
    expect(sampleField(grid, fieldAt(grid.pressure, t), 100.5, 1.2)).toBeCloseTo(1009.5);
    expect(gridTime(grid, new Date("2026-12-23T01:00:01Z"))).toBeNull();
    expect(sampleField(grid, grid.pressure[0]!, 99.9, 1)).toBeNull();
    expect(sampleField(grid, grid.pressure[0]!, 102, 2)).toBeCloseTo(1010);
  });
});

describe("isolines", () => {
  it("keeps the original values when refining", () => {
    const f = refine([1, 2, 4, 8, 16, 32, 64, 128, 256], 3, 3, 4);
    expect([f.nx, f.ny]).toEqual([9, 9]);
    expect(f.field[0]).toBe(1);
    expect(f.field[4 * 9 + 4]).toBe(16);
    expect(f.field[80]).toBe(256);
  });
  it("smooths bumps but leaves a plain slope alone", () => {
    const slope = blur([1, 2, 3, 4, 5, 2, 3, 4, 5, 6, 3, 4, 5, 6, 7], 5, 3, 2);
    [1, 2, 3, 4, 5, 2, 3, 4, 5, 6, 3, 4, 5, 6, 7].forEach((v, i) => expect(slope[i]).toBeCloseTo(v));
    expect(blur([0, 0, 0, 0, 9, 0, 0, 0, 0], 3, 3, 1)[4]).toBeCloseTo(1);
  });
  it("draws one closed ring around a peak and one open line across a slope", () => {
    const peak = isolines([0, 0, 0, 0, 1, 0, 0, 0, 0], 3, 3, 0.5);
    expect(peak).toHaveLength(1);
    expect(peak[0]![0]).toEqual(peak[0]!.at(-1));
    const slope = isolines(grid.pressure[0]!, 3, 3, 1009.5);
    expect(slope).toHaveLength(1);
    expect(slope[0]!.every(([x]) => x === 1.5)).toBe(true);
  });
  it("labels isobars in hPa at the right longitude", () => {
    const line = isobars(grid, grid.pressure[0]!).find((b) => b.hPa === 1009)!;
    for (const [lon] of line.line) expect(lon).toBeCloseTo(101, 1);
  });
});

describe("aircraft between updates", () => {
  const a = { hex: "a", callsign: null, registration: null, type: null, lat: 0, lon: 103, altitudeFt: 30_000, onGround: false, speedKt: 360, track: 90, climbFpm: null, ageSeconds: 0 };
  it("moves along its track at its ground speed, for a limited time", () => {
    expect(carryForward(a, 10).lon).toBeCloseTo(103 + 1 / 60); // 360 kt is 1 NM in 10 s
    expect(carryForward(a, 10).lat).toBeCloseTo(0);
    expect(carryForward({ ...a, ageSeconds: 10 }, 0).lon).toBeCloseTo(103 + 1 / 60);
    expect(carryForward(a, 9999).lon).toBeCloseTo(103 + 9 / 60);
  });
  it("stays put on the ground or without a speed", () => {
    expect(carryForward({ ...a, onGround: true }, 30).lon).toBe(103);
    expect(carryForward({ ...a, speedKt: null }, 30).lon).toBe(103);
  });
});

describe("wind", () => {
  it("turns 'from' directions into where the air goes", () => {
    const n = windVector(5, 0); // northerly: blows south
    expect(n.u).toBeCloseTo(0);
    expect(n.v).toBeCloseTo(-5);
    expect(windVector(5, 270).u).toBeCloseTo(5);
  });
  it("ignores stations that are stale or lack a direction", () => {
    const speed = latest([reading("A", 3), reading("B", 3, undefined, "stale"), reading("C", 3)]);
    expect(stationWinds(speed, latest([reading("A", 90), reading("B", 90)]))).toHaveLength(1);
  });
  it("follows measurements near stations and the model far from them", () => {
    const station = [{ lon: 103.8, lat: 1.35, u: 4, v: 0 }];
    const model = () => ({ u: -2, v: 0 });
    expect(windAt(station, model, 103.8, 1.35)!.u).toBeCloseTo(4);
    expect(windAt(station, model, 105, 1.35)!.u).toBe(-2);
    const between = windAt(station, model, 103.8 + 25 / 111.2, 1.35)!.u;
    expect(between).toBeGreaterThan(-2);
    expect(between).toBeLessThan(4);
    expect(windAt(station, null, 105, 1.35)).toBeNull();
  });
});
