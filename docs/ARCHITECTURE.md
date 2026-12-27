# Architecture

Status: Phase 0 complete, Phase 1 (geographical foundation) built. 2026-12-21.

## Feasibility summary

| Area | Verdict | Why |
|---|---|---|
| 2.5D Singapore map | **Feasible, built** | OpenFreeMap tiles carry building footprints and heights. MapLibre extrudes them smoothly |
| Live weather (temperature, rain, humidity, wind, lightning, WBGT, UV, PSI, PM2.5, forecasts) | **Feasible** | All 13 endpoints answered on 2026-12-21. Shapes in [API_SCHEMAS.md](API_SCHEMAS.md) |
| History and replay | **Feasible, with care** | Store our own polls. The source also serves daily history (`?date=`), so backfill is possible within the rate limit |
| Rain radar | **Built, non-commercial** | RainViewer composite, about 1 km, every 10 min. NEA's own images stay outside the open licence |
| PUB flood alerts | **Feasible, built** | CAP 1.2 messages, verified against a real alert and cancellation from 2026-12-01 |
| Building heights up close | **Partial** | Only 2% of OSM buildings have a height. The plan in [MAP_DATA.md](MAP_DATA.md) lifts this with HDB data |
| Coastal tide / water level | **No open real-time source found** | Kept as a pending layer |
| Fire hotspots | **Built** | NASA FIRMS public 24 h files, no key needed |

## Hosting: decided 2026-12-21

The spec names Cloudflare Pages, a separate Node (Fastify) backend, PostgreSQL + PostGIS and S3 storage. The
workspace standard for new work is **Cloudflare Workers, plus a schema in the shared Supabase project via
Hyperdrive, plus R2**. New Zeabur services aren't allowed, and Pages is superseded by Workers static assets. The two
mostly line up, with one exception: **Fastify does not run on Workers.**

### Chosen: one Worker (Hono)

```mermaid
flowchart LR
  subgraph Sources
    DG[data.gov.sg v2 real-time]
    FI[NASA FIRMS]
    RD[RainViewer, Open-Meteo,<br/>adsb.lol]
  end

  subgraph CF[Cloudflare]
    CRON[Cron Triggers<br/>1–60 min per source] --> ING[Ingestion modules<br/>fetch → Zod → normalise → dedupe]
    ING --> HD[Hyperdrive]
    ING --> R2[(R2: Singapore PMTiles,<br/>planned)]
    ING --> DO[Durable Object<br/>SSE fan-out]
    API[Worker: Hono<br/>/api/v1/*  + static web assets] --> HD
    API --> DO
  end

  subgraph SB[Supabase: shared project]
    PG[(schema sg_observatory<br/>PostGIS · least-privilege role)]
  end

  HD --> PG
  DG --> ING
  FI --> ING
  RD -.-> ING

  WEB[Browser: React + MapLibre] -->|REST, TanStack Query| API
  WEB -->|EventSource| API
  WEB -->|vector tiles| OFM[OpenFreeMap → later R2 PMTiles]
```

- **Worker (Hono)** serves the built web app as static assets plus `/api/v1/*`. Hono replaces Fastify because it
  runs on Workers. Routes and Zod schemas are as the spec describes.
- **Cron Triggers** replace long-running Node workers. Each source module keeps its own interval, retries
  with exponential backoff, and an `ingestion_runs` row per run.
- **SSE:** one Durable Object holds the open `EventSource` connections. Ingestion posts *dataset changed*
  events to it, never single readings. This is one extra Cloudflare component, needed because a stateless Worker
  can't broadcast.
- **Postgres + PostGIS** sits in the `sg_observatory` schema of the shared Supabase project, through Hyperdrive, with
  plain SQL migrations in `db/migrations/` (the thebooleanjulian-db format, copied there to apply). No ORM:
  the spec's Drizzle was dropped to keep dependencies down; the queries live in one file (`apps/worker/src/db.ts`). Enabling the PostGIS extension affects the shared database, so it needs approval.
- **R2** will hold the Singapore PMTiles extract (Phase 1b). Radar tiles come straight from RainViewer.

### Not chosen: the spec as written

Workers static assets for the web, Fastify in a **Cloudflare Container**, the same Supabase and R2. This keeps
Fastify but adds a container (cold starts, more cost, more to maintain). Take it only if a Node-only library
becomes necessary.

## Repository layout (as built)

```
apps/web/            React + Vite + Tailwind v4 + MapLibre 6 + Zustand
  src/app/           layout shell
  src/components/    header, layer panel, info panel, timeline
  src/features/map/  style, MapView, camera controls, MapLibre worker setup
  src/stores/        UI state (Zustand)
apps/worker/         Cloudflare Worker (Hono)
  src/app.ts         /api/v1 routes: health, sources, observations/latest, lightning, flood-alerts, history, stream
  src/sources.ts     source registry and cron routing
  src/datagov.ts     data.gov.sg client (retry on 429/5xx, key in header)
  src/normalise.ts   Zod validation + normalisation (families A to D)
  src/ingest.ts      one run per source → ingestion_runs
  src/db.ts          all SQL for the sg_observatory schema
  test/              unit tests on the captured samples, Postgres integration tests
packages/shared/     layer registry, camera presets, building-height rule, observation types (+ tests)
db/migrations/       schema SQL
scripts/db-local.mjs throwaway local Postgres for tests
docs/                this file, data sources, schemas, map data
```

Ingestion lives inside `apps/worker` and runs from its cron handler, not in a separate package. It moves out into a
package only if a second consumer appears. `packages/geospatial` waits until interpolation lands.

## Database schema (proposed, Phase 2/4)

The spec's tables are kept, with these changes:

- `stations` gets `valid_from` / `valid_to`, because station coordinates drift between days.
- `observations` gets `region_id` (PSI/PM2.5 are regional, not station readings) and
  `status` (`observed | forecast | estimated`), plus a **unique** `(source_id, coalesce(station_id, region_id), metric, observed_at)`.
  Indexes: BRIN on `observed_at`, B-tree on `(metric, station_id, observed_at desc)`.
- `lightning_strikes` is its own table (point geometry, `type`, `observed_at`). Strikes are events, not station readings.
- Flood messages are stored in `observations` (metric `flood_alert`, message in `metadata`), so phase 3 needed no
  migration. A `hazard_events` table waits for a second hazard source.
- `hazard_events.geometry` stays **null** unless the source supplies one. No polygons are generated around points.
- `radar_frames.bounding_box` must come from the source, or be measured and documented once. Never guessed.
- `ingestion_runs` as specified, plus `http_status` and `duration_ms`.

**Volume.** At poll cadence: rainfall 92 × 288 a day, plus temperature, humidity, wind speed and direction at
4 × 18 × 288 a day, plus WBGT 29 × 96 a day, comes to about **55,000 rows a day, roughly 20 million a year**. In the
**shared** Supabase project that was the main risk. **Decided 2026-12-22: keep everything 72 hours** (raw
observations, lightning strikes, run records). That caps the table at about 165,000 rows, so partitioning is not
needed. The Worker prunes once an hour, on the top-of-the-hour station cron. There are no long-term aggregates, so
history playback (phase 4) covers the last 72 h.

## Look and feel

The interface follows the Julian Unified UI. `apps/web/src/styles/tokens.css` and `tokens.ts` are copies of
`dist/` in thebooleanjulian-brand; re-copy them to update, never edit them.

- `index.css` gives the tokens Tailwind names (`bg-surface`, `text-accent`). Components use only those.
- WebGL can't read CSS variables, so `palette.ts` builds the map colours from the same tokens. Shades the tokens
  don't have (water, parks, roads) are mixes of two tokens. A test checks `tokens.ts` against `tokens.css` and the
  contrast of map text.
- A theme change recolours the running map in place (`applyMapTheme`), so readings and layer choices survive.
- Data colours are encodings, not interface colours: heat is one orange ramp, rain one blue ramp, each with its own
  dark and light steps. Lightning is yellow and fire orange, both outlined dark. Magenta marks the Live badge and dengue.
- Map labels use Noto Sans, because the tile provider serves only that font.

## API (Phase 2+)

The versioned routes from the spec, `/api/v1/...`. Every response carries `observedAt`, `fetchedAt` and `freshness`.
Errors use one shape: `{ error: { code, message } }`. Bounding box, time range, metric and pagination are query
parameters, validated with Zod.

### Regional sources

`/flights`, `/forecast-grid`, `/dengue` and `/fires` (`apps/worker/src/live.ts`) are fetched when someone asks, cached at the
edge and never stored. A browser asks only while the layer is on, the page is visible and, for flights, not replaying.
When a source fails, the last copy is served for a while with its own `fetchedAt`; after that the route answers 503.

- **Wind arrows** (`WindOverlay.tsx`) are a canvas over the map. Within 10 km of a station they follow the measurements,
  beyond 40 km the ECMWF forecast, and in between a blend (`windAt`). The legend says so. With "reduce motion" on, they
  stand still.
- **Isobars** come from the same grid: refined, lightly smoothed, then marching squares (`isobars`). Every 0.5 hPa.
- **Dew point** is calculated from a station's own temperature and humidity (`dewPoints`), never between stations.
- **In replay** the grid covers all 72 h, radar the last 2 h, and hotspots the satellite passes up to that moment. Flights
  and dengue clusters have no history and are hidden.

### Replay

`GET /api/v1/history?metric=&hours=&series=` and `/history/lightning?hours=` return stored readings with times as
minutes after the window start. Postgres builds the JSON and the Worker passes it through unparsed, which keeps it inside
the Worker CPU limit. The worst case (72 h of 92 rainfall stations) is 856 KB, 56 KB compressed.

The browser downloads a range once and computes each moment itself (`packages/shared/src/history.ts`): the last reading
at or before that moment, with freshness judged as of then. `stores/replay.ts` holds that view, and `data/useView.ts`
hands components either it or the live data, so nothing on screen can mix the two.

## Phased plan

| Phase | Scope | State |
|---|---|---|
| 0 | Research, inventory, schemas, this document | ✅ |
| 1 | Shell, light design system, 2.5D map, camera, layer registry, responsive panels | ✅ |
| 1b | Self-built Singapore PMTiles with the height rule and HDB enrichment | Planned |
| 2 | API Worker, DB schema, Family A + lightning connectors, station layers, source status | ✅ Live 2026-12-22: Worker, schema, family A + lightning, SSE hub, map layers, 72 h retention |
| 3 | WBGT, UV, PSI, PM2.5, flood alerts, flood-prone reference | ✅ Built, except flood-prone areas (no open geometry exists) |
| 4 | Charts and timeline replay over the stored 72 h, radar archive (if a source is approved) | ✅ Built |
| 5 | Moving wind, radar, isobars, dew point, flights, FIRMS, dengue, coastal | ✅ Built 2026-12-23, except coastal (no open source). Heat interpolation dropped: 18 stations are too few |
| 6 | Monitoring, uptime checks, end-to-end tests, performance pass | |

## Technical risks

1. **Free services without guarantees.** RainViewer and Open-Meteo are non-commercial, and any of them, adsb.lol too, may change or block us.
   Each layer fails on its own and says so.
2. **Shared database size.** Resolved by 72-hour retention (about 165k rows at steady state).
3. **OpenFreeMap has no SLA.** Mitigation: the PMTiles extract on R2 (Phase 1b).
4. **Flood alert schema** is verified on one alert only. "Update" messages are handled as CAP defines them, but none
   has been seen.
5. **Rate limits.** Fine for polling. Backfill needs a key and throttling.
6. **Station sparsity.** Only 18 temperature and wind stations. Interpolated surfaces must say so, and the wind
   particle field must not suggest a measured high-resolution flow.
7. **New major versions** (MapLibre 6, Vite 8, TypeScript 7). MapLibre 6 needs its worker URL set explicitly
   once bundled (`features/map/maplibre.ts`).
8. **Design system.** Resolved 2026-12-23: the spec's light/teal/Inter look was replaced by the Julian Unified UI
   (dark default plus light) on Julian's instruction. See "Look and feel" below.
