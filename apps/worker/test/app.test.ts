import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { ALL_SOURCES, sourcesForCron } from "../src/sources";

const app = createApp();
const noDb = {};

describe("API without a database", () => {
  it("reports health and says the database is not configured", async () => {
    const res = await app.request("/api/v1/health", {}, noDb);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", database: "not-configured" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("lists every source as unavailable rather than inventing a status", async () => {
    const res = await app.request("/api/v1/sources", {}, noDb);
    const body = (await res.json()) as any;
    expect(body.database).toBe("not-configured");
    expect(body.sources.map((s: any) => s.id)).toContain("datagov.lightning");
    for (const s of body.sources) {
      expect(s.freshness).toBe("unavailable");
      expect(s.lastSuccessAt).toBeNull();
    }
  });

  it("returns 503 for data routes", async () => {
    const res = await app.request("/api/v1/observations/latest?metric=rainfall_5min", {}, noDb);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "db_unavailable", message: "No database is configured yet" } });
  });

  it("validates query parameters before touching the database", async () => {
    expect((await app.request("/api/v1/observations/latest?metric=pm10", {}, noDb)).status).toBe(400);
    for (const path of ["lightning?minutes=0", "history?metric=wbgt&hours=73", "history?metric=nope", "history?metric=wbgt&series=a%27b", "history/lightning?hours=0", "flood-alerts?hours=x"]) {
      expect((await app.request(`/api/v1/${path}`, {}, noDb)).status, path).toBe(400);
    }
  });

  it("answers unknown API routes with the JSON error shape", async () => {
    const res = await app.request("/api/v1/nope", {}, noDb);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
  });
});

describe("cron routing", () => {
  const at = (minute: number) => Date.UTC(2026, 11, 22, 1, minute);
  it("runs stations every 5 minutes and lightning every 2", () => {
    expect(sourcesForCron("*/5 * * * *", at(0)).map((s) => s.kind)).toEqual(Array(5).fill("station"));
    expect(sourcesForCron("*/2 * * * *", at(0)).map((s) => s.id)).toEqual(["datagov.lightning"]);
    expect(sourcesForCron("0 0 * * *", at(0))).toEqual([]);
  });

  it("polls every source at the interval it claims, so freshness is judged fairly", () => {
    const ticks = new Map<string, number[]>();
    for (let m = 0; m < 120; m++) {
      const crons = [...(m % 5 === 0 ? ["*/5 * * * *"] : []), ...(m % 2 === 0 ? ["*/2 * * * *"] : [])];
      for (const s of crons.flatMap((c) => sourcesForCron(c, at(m)))) ticks.set(s.id, [...(ticks.get(s.id) ?? []), m]);
    }
    for (const s of ALL_SOURCES) {
      const t = ticks.get(s.id) ?? [];
      expect(t.length, s.id).toBeGreaterThan(1);
      for (let i = 1; i < t.length; i++) expect((t[i]! - t[i - 1]!) * 60, s.id).toBeLessThanOrEqual(s.pollSeconds);
    }
  });
});
