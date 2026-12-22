import { withDb } from "thebooleanjulian-bot-core/db";
import { createApp } from "./app";
import { hasDatabase, type Env } from "./db";
import { runSources } from "./ingest";
import { sourcesForCron } from "./sources";

const app = createApp();

export default {
  fetch: app.fetch,

  async scheduled(controller, env) {
    const sources = sourcesForCron(controller.cron);
    if (sources.length === 0) return;
    if (!hasDatabase(env)) {
      console.log(JSON.stringify({ event: "ingest-skipped", reason: "no database configured", cron: controller.cron }));
      return;
    }
    await withDb(env, null, (sql) => runSources(sources, { sql, apiKey: env.DATAGOV_API_KEY }));
  },
} satisfies ExportedHandler<Env>;
