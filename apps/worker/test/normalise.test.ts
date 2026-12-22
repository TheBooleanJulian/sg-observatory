import { describe, expect, it } from "vitest";
import { checkValue, normaliseLightningPayload, normaliseStationPayload } from "../src/normalise";
import { STATION_SOURCES } from "../src/sources";
import { lightningEnvelope, sample } from "./samples";

const src = (id: string) => STATION_SOURCES.find((s) => s.id === id)!;
const FETCHED = "2026-12-21T00:30:00.000Z";

describe("station readings (family A)", () => {
  it("normalises the real air-temperature capture", () => {
    const b = normaliseStationPayload(sample("air-temperature"), src("datagov.air-temperature"), FETCHED);
    expect(b.stations).toHaveLength(18);
    expect(b.received).toBe(b.observations.length + b.rejected);
    const s109 = b.observations.find((o) => o.stationExternalId === "S109")!;
    expect(s109).toMatchObject({
      metric: "air_temperature",
      value: 27,
      unit: "°C",
      observedAt: "2026-12-21T08:24:00+08:00",
      status: "observed",
      location: { lat: 1.3793, lon: 103.85 },
    });
  });

  it("converts wind speed from knots to m/s and keeps the raw value", () => {
    const b = normaliseStationPayload(sample("wind-speed"), src("datagov.wind-speed"), FETCHED);
    const s108 = b.observations.find((o) => o.stationExternalId === "S108")!;
    expect(s108.unit).toBe("m/s");
    expect(s108.value).toBeCloseTo(4.3 * 0.514444, 2);
    expect(s108.metadata).toMatchObject({ rawValue: 4.3, rawUnit: "knots" });
  });

  it("keeps rainfall zeros as real zeros and covers all 92 stations listed", () => {
    const b = normaliseStationPayload(sample("rainfall"), src("datagov.rainfall"), FETCHED);
    expect(b.stations).toHaveLength(92);
    expect(b.observations.some((o) => o.value === 0)).toBe(true);
  });

  it("treats a station without a reading as missing, not zero", () => {
    const body = structuredClone(sample("air-temperature")) as any;
    body.data.readings[0].data = body.data.readings[0].data.filter((d: any) => d.stationId !== "S109");
    const b = normaliseStationPayload(body, src("datagov.air-temperature"), FETCHED);
    expect(b.observations.find((o) => o.stationExternalId === "S109")).toBeUndefined();
  });

  it("rejects null, non-numeric and impossible values", () => {
    const body = structuredClone(sample("relative-humidity")) as any;
    const d = body.data.readings[0].data;
    d[0].value = null;
    d[1].value = "93";
    d[2].value = 140;
    const b = normaliseStationPayload(body, src("datagov.relative-humidity"), FETCHED);
    expect(b.rejected).toBe(3);
    expect(b.observations).toHaveLength(d.length - 3);
  });

  it("refuses a payload whose unit changed instead of converting it", () => {
    const body = structuredClone(sample("air-temperature")) as any;
    body.data.readingUnit = "deg F";
    expect(() => normaliseStationPayload(body, src("datagov.air-temperature"), FETCHED)).toThrow(/unit changed/);
  });

  it("refuses an unexpected shape", () => {
    expect(() => normaliseStationPayload({ code: 0, data: {} }, src("datagov.rainfall"), FETCHED)).toThrow(/unexpected payload/);
  });
});

describe("lightning (family C)", () => {
  it("parses the real 2025-11-20 record with string coordinates", () => {
    const b = normaliseLightningPayload(lightningEnvelope());
    expect(b.received).toBe(27);
    expect(b.rejected).toBe(0);
    expect(b.strikes[0]).toMatchObject({
      lat: 1.6213,
      lon: 104.1646,
      type: "C",
      text: "Cloud to Cloud",
      observedAt: "2025-11-20T14:58:05.481+08:00",
      recordAt: "2025-11-20T15:00:00+08:00",
    });
  });

  it("handles today's capture, which had no strikes", () => {
    const b = normaliseLightningPayload(sample("weather_api_lightning"));
    expect(b.strikes).toEqual([]);
  });

  it("rejects empty or out-of-range coordinates rather than reading them as 0", () => {
    const body = structuredClone(lightningEnvelope()) as any;
    body.data.records[0].item.readings[0].location.latitude = "";
    body.data.records[0].item.readings[1].location.longitude = "999";
    const b = normaliseLightningPayload(body);
    expect(b.rejected).toBe(2);
  });
});

describe("plausibility", () => {
  it("rejects the impossible and flags the unusual", () => {
    expect(checkValue("relative_humidity", 101)).toBe("reject");
    expect(checkValue("air_temperature", 42)).toBe("suspect");
    expect(checkValue("air_temperature", 29)).toBe("ok");
    expect(checkValue("wind_direction", 361)).toBe("reject");
    expect(checkValue("rainfall_5min", -0.1)).toBe("reject");
  });
});
