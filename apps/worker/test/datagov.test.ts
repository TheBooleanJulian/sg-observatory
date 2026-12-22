import { describe, expect, it } from "vitest";
import { fetchDatagov, SourceError } from "../src/datagov";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const noSleep = async () => {};

describe("fetchDatagov", () => {
  it("sends the key only in the x-api-key header", async () => {
    let seen: Headers | undefined;
    let url = "";
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      url = String(input);
      seen = new Headers(init?.headers);
      return json({ code: 0, data: {}, errorMsg: "" });
    }) as typeof fetch;
    await fetchDatagov("/rainfall", { apiKey: "k-123", fetchImpl });
    expect(seen?.get("x-api-key")).toBe("k-123");
    expect(url).not.toContain("k-123");
  });

  it("retries once after a 429, waiting at most 10 s", async () => {
    const waits: number[] = [];
    let calls = 0;
    const fetchImpl = (async () => (++calls === 1 ? json({}, 429, { "retry-after": "30" }) : json({ code: 0, data: {} }))) as typeof fetch;
    const res = await fetchDatagov("/rainfall", { fetchImpl, sleep: async (ms) => void waits.push(ms) });
    expect(res.httpStatus).toBe(200);
    expect(waits).toEqual([10_000]);
  });

  it("gives a 429 two more tries", async () => {
    let calls = 0;
    const fetchImpl = (async () => (calls++, json({}, 429))) as typeof fetch;
    await expect(fetchDatagov("/rainfall", { fetchImpl, sleep: noSleep })).rejects.toMatchObject({ httpStatus: 429 });
    expect(calls).toBe(3);
  });

  it("gives up after a second failure", async () => {
    const fetchImpl = (async () => json({}, 503)) as typeof fetch;
    await expect(fetchDatagov("/rainfall", { fetchImpl, sleep: noSleep })).rejects.toMatchObject({ httpStatus: 503 });
  });

  it("throws on a non-zero envelope code", async () => {
    const fetchImpl = (async () => json({ code: 28, name: "NOT_FOUND", data: null, errorMsg: "Route not found" })) as typeof fetch;
    await expect(fetchDatagov("/nope", { fetchImpl })).rejects.toBeInstanceOf(SourceError);
  });

  it("does not retry a 404", async () => {
    let calls = 0;
    const fetchImpl = (async () => (calls++, json({}, 404))) as typeof fetch;
    await expect(fetchDatagov("/weather-radar-images", { fetchImpl, sleep: noSleep })).rejects.toMatchObject({ httpStatus: 404 });
    expect(calls).toBe(1);
  });
});
