// Real API captures from docs/samples (see docs/samples/README.md). Tests use them so the normalisers are
// checked against what data.gov.sg actually sends, not against shapes we imagined.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../../../docs/samples/2026-12-21/", import.meta.url));

export function sample(name: string): unknown {
  return JSON.parse(readFileSync(dir + name + ".json", "utf8"));
}

/** The 2025-11-20 lightning record is a bare record; wrap it in the real-time envelope it came in. */
export function lightningEnvelope(): unknown {
  return { code: 0, data: { records: [sample("lightning-record-2025-11-20")] }, errorMsg: "" };
}

/** PUB's flash flood alert of 2026-12-01 (Pesawat Drive) and its cancellation. */
export function floodSample(): unknown {
  return JSON.parse(readFileSync(dir + "../flood-alerts-2026-12-01.json", "utf8"));
}

/** A fetch that serves samples by path, as data.gov.sg would. */
export function sampleFetch(overrides: Record<string, unknown> = {}): typeof fetch {
  const byPath: Record<string, unknown> = {
    "/air-temperature": sample("air-temperature"),
    "/rainfall": sample("rainfall"),
    "/relative-humidity": sample("relative-humidity"),
    "/wind-speed": sample("wind-speed"),
    "/wind-direction": sample("wind-direction"),
    "/weather?api=lightning": lightningEnvelope(),
    "/weather?api=wbgt": sample("weather_api_wbgt"),
    "/psi": sample("psi"),
    "/pm25": sample("pm25"),
    "/uv": sample("uv"),
    "/weather/flood-alerts": floodSample(),
    ...overrides,
  };
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname.replace("/v2/real-time/api", "") + url.search;
    if (!(path in byPath)) return new Response(JSON.stringify({ code: 28, data: null, errorMsg: "Route not found" }), { status: 404 });
    return new Response(JSON.stringify(byPath[path]), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}
