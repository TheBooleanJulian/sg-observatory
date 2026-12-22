// One ingestion run per source: fetch → validate → normalise → write → record the run.

import { fetchDatagov, SourceError } from "./datagov";
import { insertFloodMessages, insertObservations, insertStrikes, recordRun, upsertStations, type Sql } from "./db";
import {
  normaliseFloodPayload,
  normaliseLightningPayload,
  normaliseRegionPayload,
  normaliseStationPayload,
  normaliseUvPayload,
  normaliseWbgtPayload,
} from "./normalise";
import type { SourceDefinition } from "./sources";

export interface IngestDeps {
  sql: Sql;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** Pause between sources, to stay under the keyless rate limit. */
  gapMs?: number;
}

export interface RunSummary {
  sourceId: string;
  ok: boolean;
  received: number;
  written: number;
  rejected: number;
  error: string | null;
}

export async function runSource(src: SourceDefinition, deps: IngestDeps): Promise<RunSummary> {
  const now = deps.now ?? (() => new Date());
  const started = now();
  let httpStatus: number | null = null;
  let received = 0;
  let written = 0;
  let rejected = 0;
  let error: string | null = null;

  try {
    const res = await fetchDatagov(src.path, { apiKey: deps.apiKey, fetchImpl: deps.fetchImpl, sleep: deps.sleep });
    httpStatus = res.httpStatus;
    const fetchedAt = now().toISOString();
    switch (src.kind) {
      case "station":
      case "wbgt": {
        const batch = src.kind === "wbgt" ? normaliseWbgtPayload(res.body, src, fetchedAt) : normaliseStationPayload(res.body, src, fetchedAt);
        ({ received, rejected } = batch);
        await upsertStations(deps.sql, batch.stations, fetchedAt);
        written = await insertObservations(deps.sql, batch.observations);
        break;
      }
      case "region":
      case "uv": {
        const batch = src.kind === "uv" ? normaliseUvPayload(res.body, src, fetchedAt) : normaliseRegionPayload(res.body, src, fetchedAt);
        ({ received, rejected } = batch);
        written = await insertObservations(deps.sql, batch.observations);
        break;
      }
      case "lightning": {
        const batch = normaliseLightningPayload(res.body);
        ({ received, rejected } = batch);
        written = await insertStrikes(deps.sql, batch.strikes, fetchedAt);
        break;
      }
      case "flood": {
        const batch = normaliseFloodPayload(res.body);
        ({ received, rejected } = batch);
        written = await insertFloodMessages(deps.sql, src.id, batch.messages, fetchedAt);
        break;
      }
    }
  } catch (err) {
    error = String((err as Error).message ?? err).slice(0, 500);
    if (err instanceof SourceError && err.httpStatus != null) httpStatus = err.httpStatus;
  }

  const finished = now();
  const summary: RunSummary = { sourceId: src.id, ok: error === null, received, written, rejected, error };
  try {
    await recordRun(deps.sql, {
      sourceId: src.id,
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
      ok: summary.ok,
      httpStatus,
      durationMs: finished.getTime() - started.getTime(),
      rowsReceived: received,
      rowsWritten: written,
      rowsRejected: rejected,
      error,
    });
  } catch (err) {
    console.error(`ingest ${src.id}: could not record run: ${(err as Error).message}`);
  }
  console.log(JSON.stringify({ event: "ingest", ...summary }));
  return summary;
}

/** Sequential on purpose: without a key data.gov.sg allows 6 calls per 10 s. */
export async function runSources(sources: SourceDefinition[], deps: IngestDeps): Promise<RunSummary[]> {
  const out: RunSummary[] = [];
  for (const [i, src] of sources.entries()) {
    if (i > 0 && deps.gapMs) await new Promise((r) => setTimeout(r, deps.gapMs));
    out.push(await runSource(src, deps));
  }
  return out;
}
