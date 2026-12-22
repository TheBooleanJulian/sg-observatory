import { describe, expect, it } from "vitest";
import type { LatestResponse, LatestReading } from "@sg-observatory/shared";
import { LABELS, dataSources, floodFeatures, lightningFeatures, stationFeatures, windFeatures } from "./dataLayers";

const reading = (id: string, value: number, freshness: LatestReading["freshness"] = "fresh"): LatestReading => ({
  stationExternalId: id,
  stationName: `Station ${id}`,
  lat: 1.35,
  lon: 103.8,
  value,
  unit: "x",
  observedAt: "2026-12-22T02:00:00.000Z",
  freshness,
});
const response = (readings: LatestReading[]): LatestResponse => ({
  metric: "air_temperature",
  label: "",
  unit: "",
  fetchedAt: "",
  observedAt: readings[0]?.observedAt ?? null,
  freshness: "fresh",
  readings,
});

describe("data layers", () => {
  it("start empty: nothing is drawn before the API answers", () => {
    for (const src of Object.values(dataSources())) expect((src.data as { features: unknown[] }).features).toEqual([]);
    expect(stationFeatures(undefined, LABELS.temperature).features).toEqual([]);
  });

  it("draws real zeros and fades stale readings, but never draws unavailable ones", () => {
    const fc = stationFeatures(response([reading("A", 0), reading("B", 3.2, "stale"), reading("C", 9, "unavailable")]), LABELS.rainfall);
    expect(fc.features.map((f) => f.properties?.label)).toEqual(["0.0 mm", "3.2 mm"]);
    expect(fc.features[1]!.properties?.opacity).toBe(0.4);
  });

  it("joins wind speed and direction and points the arrow downwind", () => {
    const fc = windFeatures(response([reading("A", 2.5)]), response([reading("A", 45), reading("B", 270, "delayed")]));
    const a = fc.features.find((f) => f.properties?.id === "A")!.properties!;
    expect(a).toMatchObject({ speed: 2.5, dirFrom: 45, dirTo: 225, label: "2.5 m/s" });
    const b = fc.features.find((f) => f.properties?.id === "B")!.properties!;
    expect(b.speed).toBeUndefined(); // direction only: an arrow, no invented speed
    expect(b.opacity).toBe(0.75);
  });

  it("fades lightning with age over the window", () => {
    const now = new Date("2026-12-22T02:30:00Z");
    const fc = lightningFeatures(
      { fetchedAt: "", windowMinutes: 30, strikes: [
        { observedAt: "2026-12-22T02:30:00Z", lat: 1.3, lon: 103.9, type: "C", text: "Cloud to Cloud" },
        { observedAt: "2026-12-22T02:15:00Z", lat: 1.3, lon: 103.9, type: "C", text: "Cloud to Cloud" },
      ] },
      now,
    );
    expect(fc.features.map((f) => f.properties?.opacity)).toEqual([1, 0.5]);
  });

  it("never draws a national value, and prints the advisory level with each heat stress reading", () => {
    expect(stationFeatures(response([{ ...reading("national", 6), lat: null, lon: null }]), LABELS.wbgt).features).toEqual([]);
    const fc = stationFeatures({ ...response([reading("S124", 31.5)]), metric: "wbgt" }, LABELS.wbgt);
    expect(fc.features[0]!.properties).toMatchObject({ level: 1, label: "31.5 Moderate" });
  });

  it("maps flood alerts only where PUB gave coordinates", () => {
    const alert = { identifier: "a", msgType: "Alert", observedAt: "", references: [], headline: "", description: "", instruction: "", area: "Pesawat Drive, Singapore", severity: "", lat: 1.32, lon: 103.72 };
    const fc = floodFeatures([alert, { ...alert, identifier: "b", lat: null, lon: null }]);
    expect(fc.features.map((f) => f.properties?.label)).toEqual(["Flood: Pesawat Drive"]);
  });
});
