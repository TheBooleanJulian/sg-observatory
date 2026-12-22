import { describe, expect, it } from "vitest";
import { activeFloodAlerts } from "@sg-observatory/shared";
import {
  checkValue,
  normaliseFloodPayload,
  normaliseLightningPayload,
  normaliseRegionPayload,
  normaliseStationPayload,
  normaliseUvPayload,
  normaliseWbgtPayload,
} from "../src/normalise";
import { PM25_SOURCE, PSI_SOURCE, STATION_SOURCES, UV_SOURCE, WBGT_SOURCE } from "../src/sources";
import { floodSample, lightningEnvelope, sample } from "./samples";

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

describe("phase 3 sources", () => {
  it("reads WBGT strings as numbers and keeps the source's heat stress category", () => {
    const b = normaliseWbgtPayload(sample("weather_api_wbgt"), WBGT_SOURCE, FETCHED);
    expect(b.rejected).toBe(0);
    expect(b.observations.length).toBeGreaterThan(20);
    expect(b.observations[0]).toMatchObject({ stationExternalId: "S124", value: 26.8, unit: "°C", metadata: { category: "Low" }, location: { lat: 1.36777, lon: 103.982262 } });
    expect(b.stations[0]!.name).toBe("Changi Meteorological Station");
  });

  it("rejects an empty WBGT value instead of reading it as 0", () => {
    const body = structuredClone(sample("weather_api_wbgt")) as any;
    body.data.records[0].item.readings[0].wbgt = "";
    expect(normaliseWbgtPayload(body, WBGT_SOURCE, FETCHED).rejected).toBe(1);
  });

  it("keeps PSI and PM2.5 as regional values, not stations", () => {
    const psi = normaliseRegionPayload(sample("psi"), PSI_SOURCE, FETCHED);
    expect(Object.fromEntries(psi.observations.map((o) => [o.regionId, o.value]))).toEqual({ north: 25, south: 25, east: 22, west: 23, central: 24 });
    expect(psi.observations.every((o) => o.stationExternalId === undefined)).toBe(true);
    const pm = normaliseRegionPayload(sample("pm25"), PM25_SOURCE, FETCHED);
    expect(pm.observations.find((o) => o.regionId === "east")).toMatchObject({ value: 12, unit: "µg/m³" });
  });

  it("treats a region without a value as missing, and a missing index as a changed payload", () => {
    const body = structuredClone(sample("psi")) as any;
    delete body.data.items[0].readings.psi_twenty_four_hourly.west;
    expect(normaliseRegionPayload(body, PSI_SOURCE, FETCHED).observations).toHaveLength(4);
    delete body.data.items[0].readings.psi_twenty_four_hourly;
    expect(() => normaliseRegionPayload(body, PSI_SOURCE, FETCHED)).toThrow(/psi_twenty_four_hourly/);
  });

  it("stores each UV hour as a national value with no location", () => {
    const b = normaliseUvPayload(sample("uv"), UV_SOURCE, FETCHED);
    expect(b.observations.map((o) => o.observedAt)).toEqual(["2026-12-21T08:00:00+08:00", "2026-12-21T07:00:00+08:00"]);
    expect(b.observations[0]!.location).toBeUndefined();
  });

  it("parses PUB's real flash flood alert and its cancellation", () => {
    const { messages, rejected } = normaliseFloodPayload(floodSample());
    expect(rejected).toBe(0);
    const [cancel, alert] = messages;
    expect(alert).toMatchObject({ msgType: "Alert", area: "Junction of Pesawat Drive and Jurong Port Road, Singapore", lat: 1.32025, lon: 103.72018, severity: "Severe" });
    expect(cancel).toMatchObject({ msgType: "Cancel", references: [alert!.identifier] });
    expect(activeFloodAlerts(messages, new Date("2026-12-01T16:20:00+08:00"))).toEqual([alert]);
    expect(activeFloodAlerts(messages, new Date("2026-12-01T16:30:00+08:00"))).toEqual([]);
  });

  it("ignores empty flood records, drops exercises, and never invents a location", () => {
    expect(normaliseFloodPayload(sample("weather_flood-alerts"))).toEqual({ messages: [], received: 0, rejected: 0 });
    const body = structuredClone(floodSample()) as any;
    body.data.records[0].item.status = "Exercise";
    delete body.data.records[1].item.readings[0].area.circle;
    const b = normaliseFloodPayload(body);
    expect(b.rejected).toBe(1);
    expect(b.messages[0]).toMatchObject({ lat: null, lon: null });
  });
});
