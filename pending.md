# Pending

## Decided

- 2026-12-21: hosting is one Cloudflare Worker with Hono (replacing Fastify), Cron Triggers, a Durable Object
  for SSE, Supabase schema `sg_observatory` via Hyperdrive, and R2. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#hosting-decided-2026-12-21).
- 2026-12-21: the repository is public.

## Decisions for Julian (block Phase 2)

1. **PostGIS in the shared Supabase project.** Enabling the extension affects the whole shared database.
2. **Storage retention.** About 20 M observation rows a year. Proposed: raw for 90 days, hourly aggregates
   permanently, monthly partitions.
3. **Rain radar source.** data.gov.sg has none. The weather.gov.sg PNGs are not openly licensed. Options:
   ask NEA for permission, find another licensed composite, or ship without radar.

## To put the Worker live (each step needs approval)

1. Copy `db/migrations/0001_sg_observatory.sql` into thebooleanjulian-db as `<yyyymmddhhmmss>_sg_observatory.sql`
   (PR), then apply it with `scripts/apply.mjs`.
2. Run `scripts/provision.mjs … sg_observatory` there: creates the login for `sg_observatory_app` and the
   Hyperdrive config `sg-observatory-db`.
3. Put the Hyperdrive id in `apps/worker/wrangler.jsonc` (the commented `hyperdrive` block).
4. Pick a hostname (e.g. `sg-observatory.thebooleanjulian.dev`), add the route, connect Workers Builds to `main`.
5. Optional: `wrangler secret put DATAGOV_API_KEY` once the key arrives.

Without steps 1–3 the deployed Worker still serves the map and answers data routes with 503 `db_unavailable`;
the cron handler skips ingestion and logs why.

## Manual steps

- [ ] Request a free data.gov.sg API key (dashboard → API keys). It's needed before any history backfill.
- [ ] Request a NASA FIRMS MAP_KEY (Phase 5).
- [x] Create the GitHub repository and push `dev` and the feature branch.
- [ ] Create `main` on GitHub (from the initial commit `4db9d6e`, e.g. `git push origin main` from the local
      clone). The agent's push-to-main hook blocked it. It's needed before the first dev→main promotion.

## Known gaps in Phase 2 so far

- No Durable Object / SSE stream yet; no map layers drawing the API data yet.
- No retention job yet (waits on the retention decision). The tables are not partitioned: the app role only has
  DML, so it couldn't create partitions itself.
- Lightning `type` "G" (cloud-to-ground) still unconfirmed: every strike captured so far is "C".

## Known gaps in Phase 1

- Building heights are OpenMapTiles approximations. About 7 in 10 Singapore buildings get a default height
  ([docs/MAP_DATA.md](docs/MAP_DATA.md)). The fix is the Phase 1b tile build.
- Landmark styling isn't done yet. It comes with the Phase 1b tile build.
- No end-to-end or component tests yet. Phase 1 was checked by rendering it in headless Edge (desktop overview,
  CBD at z15.6 with 885 extruded buildings, mobile 390×844 with the layer sheet). The dark panels in those captures
  were most likely the Dark Reader extension on this machine; run Edge with `--disable-extensions` next time.
