import { RETENTION_HOURS, type LiveUpdateEvent } from "@sg-observatory/shared";
import { withDb } from "thebooleanjulian-bot-core/db";
import { createApp, HUB_NAME } from "./app";
import { hasDatabase, pruneOlderThan, type Env } from "./db";
import { runSources, type RunSummary } from "./ingest";
import { ALL_SOURCES, isRetentionTick, sourcesForCron } from "./sources";

export { LiveHub } from "./hub";

const app = createApp();

/** Tells every open browser which sources just ran. Failing to notify never fails the ingestion. */
async function publish(env: Env, summaries: RunSummary[]): Promise<void> {
  if (!env.LIVE_HUB || summaries.length === 0) return;
  const event: LiveUpdateEvent = {
    at: new Date().toISOString(),
    sources: summaries.map((s) => {
      const src = ALL_SOURCES.find((d) => d.id === s.sourceId);
      return {
        sourceId: s.sourceId,
        kind: src?.kind ?? "station",
        metric: src && "metric" in src ? src.metric : null,
        ok: s.ok,
        written: s.written,
      };
    }),
  };
  try {
    const stub = env.LIVE_HUB.get(env.LIVE_HUB.idFromName(HUB_NAME));
    await stub.fetch("https://hub/publish", { method: "POST", body: JSON.stringify(event) });
  } catch (err) {
    console.error(`publish: ${(err as Error).message}`);
  }
}

export default {
  fetch: app.fetch,

  async scheduled(controller, env) {
    const sources = sourcesForCron(controller.cron, controller.scheduledTime);
    if (sources.length === 0) return;
    if (!hasDatabase(env)) {
      console.log(JSON.stringify({ event: "ingest-skipped", reason: "no database configured", cron: controller.cron }));
      return;
    }
    const summaries = await withDb(env, null, async (sql) => {
      const runs = await runSources(sources, { sql, apiKey: env.DATAGOV_API_KEY, gapMs: env.DATAGOV_API_KEY ? 0 : 1_500 });
      if (isRetentionTick(controller.cron, controller.scheduledTime)) {
        const deleted = await pruneOlderThan(sql, RETENTION_HOURS);
        console.log(JSON.stringify({ event: "retention", hours: RETENTION_HOURS, deleted }));
      }
      return runs;
    });
    await publish(env, summaries);
  },
} satisfies ExportedHandler<Env>;
