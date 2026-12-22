# Pending

## Decided

- 2026-12-21: hosting is one Cloudflare Worker with Hono (replacing Fastify), Cron Triggers, a Durable Object
  for SSE, Supabase schema `sg_observatory` via Hyperdrive, and R2. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#hosting-decided-2026-12-21).
- 2026-12-21: the repository is public.
- 2026-12-22: retention is 72 hours for observations, strikes and run records. No long-term aggregates.

- 2026-12-23: radar comes from RainViewer (non-commercial, credited), which closes the rain radar decision.
- 2026-12-23: the interface follows the Julian Unified UI, replacing the spec's light/teal/Inter look.

## Decisions for Julian

1. **PostGIS in the shared Supabase project.** Enabling the extension affects the whole shared database.
2. **Commercial use.** RainViewer and Open-Meteo are free for non-commercial use only. Decide on paid plans or
   other sources before this site ever carries ads, subscriptions or client work.

## To put the Worker live (each step needs approval)

The code is ready. What is missing is infrastructure, in this order:

1. [x] **`main` on GitHub** (2026-12-22): pushed by hand; release 0.1.0 promoted by PR #5.
2. [x] **Database** (2026-12-22): thebooleanjulian-db PR #25/#26, migration `20261222100000` applied with `--only`,
   `provision.mjs` created the `sg_observatory_app` login and Hyperdrive `sg-observatory-db`; id in `wrangler.jsonc`.
3. [x] **Hostname:** `sg-observatory.thebooleanjulian.dev` custom domain in `wrangler.jsonc`. Rollback is removing it.
4. [x] **Deploy** (2026-12-22): first deploy by hand, then Workers Builds connected to `main` (previews off); its
   first build deployed successfully. Crons started firing about 10 minutes after the first deploy. Settings, for reference:
   Either `npm run deploy -w @sg-observatory/worker` once by hand, or connect Workers Builds to `main` with
   root directory `/`, build command `npm run build -w @sg-observatory/web`, deploy command
   `npx wrangler deploy --config apps/worker/wrangler.jsonc`, and **previews off**. (Root `/` without `--config`
   would publish the repository as static files; previews on gives every PR a failing check.)
5. [x] **`DATAGOV_API_KEY`** (2026-12-23): set as a Worker secret. Before it, most runs had HTTP 429 on 1–2 calls;
   with it, every source ran clean from 01:25 to 01:52 SGT. To replace the key:
   `npx wrangler secret put DATAGOV_API_KEY --config apps/worker/wrangler.jsonc`.

Cost notes: cron runs (about 1,000 a day) and API requests sit well inside the Workers free tier. The Durable Object
is billed by wall-clock time while any browser has the page open (one instance, 128 MB): continuous use all day is
about 10,800 GB-s, under the free plan's 13,000 GB-s/day.

Without steps 1–3 the deployed Worker still serves the map and answers data routes with 503 `db_unavailable`;
the cron handler skips ingestion and logs why.

## Manual steps

- [x] Request a free data.gov.sg API key (set 2026-12-23).
- [x] NASA FIRMS: no key needed, the public 24 h files are enough.
- [x] Create the GitHub repository and push `dev` and the feature branch.
- [x] Create `main` on GitHub (pushed by hand 2026-12-22).

## Phases 3 and 4: what is left

- [ ] Flood-prone areas: PUB's open dataset has yearly totals only. A layer needs the places from PUB's PDF geocoded
  by hand, with PUB's permission to reuse the list.
- [x] Rain radar: RainViewer, 2026-12-23.
- [ ] Replay shows only what was stored, so gaps from HTTP 429 show as stale or missing readings. The API key fixes that.
- [ ] CAP "Update" flood messages are handled but have never been seen.

## Phase 5: what is left

- [ ] Coastal water level: no open real-time source found.
- [ ] Radar is soft when zoomed in: RainViewer's free tiles stop at zoom 7.
- [ ] **Flights need a free adsb.lol key.** Without it the layer says "Could not load" on the live site. Request an "adhoc"
  key at [adsb.lol/request](https://www.adsb.lol/request), then
  `npx wrangler secret put ADSB_LOL_API_KEY --config apps/worker/wrangler.jsonc`. The code already sends it.

## Known gaps in Phase 2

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
