// Server-Sent Events fan-out, kept free of Cloudflare imports so it can be tested in Node.
// The LiveHub Durable Object (hub.ts) owns one Broadcaster; every open EventSource is one writer.

const encoder = new TextEncoder();

export function formatEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface BroadcasterOptions {
  maxClients: number;
  heartbeatMs: number;
  /** Chunks a client may have unread before it counts as stuck and is dropped. */
  maxQueued: number;
}

const DEFAULTS: BroadcasterOptions = { maxClients: 500, heartbeatMs: 25_000, maxQueued: 16 };

export class Broadcaster {
  private readonly clients = new Set<WritableStreamDefaultWriter<Uint8Array>>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private readonly opts: BroadcasterOptions;

  constructor(opts: Partial<BroadcasterOptions> = {}) {
    this.opts = { ...DEFAULTS, ...opts };
  }

  get size(): number {
    return this.clients.size;
  }

  /** Opens one event stream. The first bytes set the client's reconnect delay and say hello. */
  connect(): Response {
    if (this.clients.size >= this.opts.maxClients) {
      return new Response(JSON.stringify({ error: { code: "busy", message: "Too many live connections" } }), {
        status: 503,
        headers: { "content-type": "application/json", "retry-after": "30" },
      });
    }
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>(
      undefined,
      new CountQueuingStrategy({ highWaterMark: this.opts.maxQueued }),
    );
    const writer = writable.getWriter();
    this.clients.add(writer);
    this.send(writer, "retry: 15000\n" + formatEvent("hello", { time: new Date().toISOString() }));
    this.ensureHeartbeat();
    return new Response(readable, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-store",
        "x-accel-buffering": "no",
      },
    });
  }

  /** Sends one event to every client; returns how many were connected. */
  broadcast(event: string, data: unknown): number {
    const chunk = formatEvent(event, data);
    for (const w of [...this.clients]) this.send(w, chunk);
    return this.clients.size;
  }

  private send(writer: WritableStreamDefaultWriter<Uint8Array>, text: string): void {
    // A reader that stopped reading fills its queue; drop it rather than buffer without bound.
    if (writer.desiredSize !== null && writer.desiredSize <= 0) return this.drop(writer);
    writer.write(encoder.encode(text)).catch(() => this.drop(writer));
  }

  private drop(writer: WritableStreamDefaultWriter<Uint8Array>): void {
    if (!this.clients.delete(writer)) return;
    writer.abort().catch(() => {});
    if (this.clients.size === 0 && this.heartbeat !== null) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  private ensureHeartbeat(): void {
    if (this.heartbeat !== null) return;
    // A comment line keeps proxies from closing an idle stream and exposes dead clients (their writes fail).
    this.heartbeat = setInterval(() => {
      for (const w of [...this.clients]) this.send(w, ": ping\n\n");
    }, this.opts.heartbeatMs);
  }

  close(): void {
    for (const w of [...this.clients]) this.drop(w);
  }
}
