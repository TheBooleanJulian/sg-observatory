// One ingestion run per source: fetch → validate → normalise → write → record the run.

import { fetchDatagov, SourceError } from "./datagov";
import { insertObservations, insertStrikes, recordRun, upsertStations, type Sql } from "./db";
import { normaliseLightningPayload, normaliseStationPayload } from "./normalise";
import type { SourceDefinition } from "./sources";

export interface IngestDeps {
  sql: Sql;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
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
    if (src.kind === "station") {
      const batch = normaliseStationPayload(res.body, src, fetchedAt);
      received = batch.received;
      rejected = batch.rejected;
      await upsertStations(deps.sql, batch.stations, fetchedAt);
      written = await insertObservations(deps.sql, batch.observations);
    } else {
      const batch = normaliseLightningPayload(res.body);
      received = batch.received;
      rejected = batch.rejected;
      written = await insertStrikes(deps.sql, batch.strikes, fetchedAt);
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
  for (const src of sources) out.push(await runSource(src, deps));
  return out;
}
