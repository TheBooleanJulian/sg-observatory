// One Durable Object instance ("global") holds every open live-update stream. Ingestion posts a short
// "these sources changed" event after each cron run; browsers then re-fetch what they show. Readings
// themselves never travel over the stream.

import { DurableObject } from "cloudflare:workers";
import { Broadcaster } from "./broadcaster";
import type { Env } from "./db";

export class LiveHub extends DurableObject<Env> {
  private readonly hub = new Broadcaster();

  override async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/connect" && request.method === "GET") return this.hub.connect();
    if (pathname === "/publish" && request.method === "POST") {
      const event = await request.json();
      const delivered = this.hub.broadcast("update", event);
      return Response.json({ delivered });
    }
    return new Response("not found", { status: 404 });
  }
}
