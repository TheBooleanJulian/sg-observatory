# Pending

## Decided

- 2026-12-21: hosting is one Cloudflare Worker with Hono (replacing Fastify), Cron Triggers, a Durable Object
  for SSE, Supabase schema `sg_observatory` via Hyperdrive, and R2. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#hosting-decided-2026-12-21).
- 2026-12-21: the repository is public.
- 2026-12-22: retention is 72 hours for observations, strikes and run records. No long-term aggregates.

## Decisions for Julian (block Phase 2)

1. **PostGIS in the shared Supabase project.** Enabling the extension affects the whole shared database.
2. **Rain radar source.** data.gov.sg has none. The weather.gov.sg PNGs are not openly licensed. Options:
   ask NEA for permission, find another licensed composite, or ship without radar.

## To put the Worker live (each step needs approval)

The code is ready. What is missing is infrastructure, in this order:

1. **`main` on GitHub.** Push it from the local clone (`git push origin main`; the agent's hook blocks it), then
   promote `dev` → `main` by PR.
2. **Database.** Copy `db/migrations/0001_sg_observatory.sql` into thebooleanjulian-db as
   `<yyyymmddhhmmss>_sg_observatory.sql` (PR), apply it with `scripts/apply.mjs`, then run
   `scripts/provision.mjs … sg_observatory`: it creates the `sg_observatory_app` login and the Hyperdrive config
   `sg-observatory-db`. Put that Hyperdrive id in `apps/worker/wrangler.jsonc` (the commented `hyperdrive` block).
3. **Hostname.** Add `"routes": [{ "pattern": "sg-observatory.thebooleanjulian.dev", "custom_domain": true }]` to
   `apps/worker/wrangler.jsonc` (or another name). Rollback is removing the route.
4. **Deploy.** Either `npm run deploy -w @sg-observatory/worker` once by hand, or connect Workers Builds to `main` with
   root directory `/`, build command `npm run build -w @sg-observatory/web`, deploy command
   `npx wrangler deploy --config apps/worker/wrangler.jsonc`, and **previews off**. (Root `/` without `--config`
   would publish the repository as static files; previews on gives every PR a failing check.)
5. Optional: `wrangler secret put DATAGOV_API_KEY` once the key arrives (raises the rate limit from 6 to 12+ calls
   per 10 s; not needed for the 6 calls per run made now).

Cost notes: cron runs (about 1,000 a day) and API requests sit well inside the Workers free tier. The Durable Object
is billed by wall-clock time while any browser has the page open (one instance, 128 MB): continuous use all day is
about 10,800 GB-s, under the free plan's 13,000 GB-s/day.

Without steps 1–3 the deployed Worker still serves the map and answers data routes with 503 `db_unavailable`;
the cron handler skips ingestion and logs why.

## Manual steps

- [ ] Request a free data.gov.sg API key (dashboard → API keys). It's needed before any history backfill.
- [ ] Request a NASA FIRMS MAP_KEY (Phase 5).
- [x] Create the GitHub repository and push `dev` and the feature branch.
- [ ] Create `main` on GitHub (from the initial commit `4db9d6e`, e.g. `git push origin main` from the local
      clone). The agent's push-to-main hook blocked it. It's needed before the first dev→main promotion.

## Known gaps in Phase 2 so far

- The live stream only says "these sources changed"; browsers then re-fetch (5 small requests per update). Fine for
  low traffic; an edge cache in front of `/api/v1/observations/latest` is the next step if traffic grows.
- The spec's TanStack Query is not used: one small Zustand store plus `fetch` covers the needs without the dependency.
- Lightning `type` "G" (cloud-to-ground) still unconfirmed: every strike captured so far is "C".

## Known gaps in Phase 1

- Building heights are OpenMapTiles approximations. About 7 in 10 Singapore buildings get a default height
  ([docs/MAP_DATA.md](docs/MAP_DATA.md)). The fix is the Phase 1b tile build.
- Landmark styling isn't done yet. It comes with the Phase 1b tile build.
- No end-to-end or component tests yet. Phase 1 was checked by rendering it in headless Edge (desktop overview,
  CBD at z15.6 with 885 extruded buildings, mobile 390×844 with the layer sheet). The dark panels in those captures
  were most likely the Dark Reader extension on this machine; run Edge with `--disable-extensions` next time.
