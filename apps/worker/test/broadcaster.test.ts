import { describe, expect, it } from "vitest";
import { Broadcaster, formatEvent } from "../src/broadcaster";
import { isRetentionTick } from "../src/sources";

const decoder = new TextDecoder();

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, needle: string): Promise<string> {
  let text = "";
  while (!text.includes(needle)) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
  }
  return text;
}

describe("Broadcaster", () => {
  it("formats SSE events", () => {
    expect(formatEvent("update", { a: 1 })).toBe('event: update\ndata: {"a":1}\n\n');
  });

  it("greets a new client, then delivers broadcasts", async () => {
    const hub = new Broadcaster({ heartbeatMs: 60_000 });
    const res = hub.connect();
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
    const reader = res.body!.getReader();
    expect(await readUntil(reader, "event: hello")).toMatch(/^retry: 15000\nevent: hello\ndata: \{"time":/);
    expect(hub.broadcast("update", { sources: [] })).toBe(1);
    expect(await readUntil(reader, "event: update")).toContain('data: {"sources":[]}');
    hub.close();
    expect(hub.size).toBe(0);
  });

  it("drops a client that stops reading instead of buffering forever", async () => {
    const hub = new Broadcaster({ heartbeatMs: 60_000, maxQueued: 2 });
    hub.connect(); // never read
    for (let i = 0; i < 5; i++) hub.broadcast("update", { i });
    await new Promise((r) => setTimeout(r, 0));
    expect(hub.size).toBe(0);
  });

  it("drops a client whose reader went away", async () => {
    const hub = new Broadcaster({ heartbeatMs: 60_000 });
    const res = hub.connect();
    await res.body!.cancel();
    hub.broadcast("update", {});
    await new Promise((r) => setTimeout(r, 0));
    expect(hub.size).toBe(0);
  });

  it("refuses connections past the cap", () => {
    const hub = new Broadcaster({ heartbeatMs: 60_000, maxClients: 1 });
    hub.connect();
    expect(hub.connect().status).toBe(503);
    hub.close();
  });
});

describe("retention schedule", () => {
  it("runs on the station cron at the top of the hour only", () => {
    expect(isRetentionTick("*/5 * * * *", Date.parse("2026-12-22T03:00:00Z"))).toBe(true);
    expect(isRetentionTick("*/5 * * * *", Date.parse("2026-12-22T03:05:00Z"))).toBe(false);
    expect(isRetentionTick("*/2 * * * *", Date.parse("2026-12-22T03:00:00Z"))).toBe(false);
  });
});
