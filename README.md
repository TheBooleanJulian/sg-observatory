# SG Observatory

**Singapore Environmental Intelligence.** An interactive 2.5D digital twin of Singapore that will show live
environmental conditions, natural hazards and history directly on the map.

**Status:** Phase 2 of 6 in progress. The geographical foundation runs: a light-theme map with extruded buildings,
roads, parks, reservoirs, coastlines and offshore islands, camera controls, a layer registry and responsive panels.
The API Worker (Hono) ingests live data.gov.sg station readings and lightning into Postgres and serves them on
`/api/v1`, but it is **not deployed** and the map does not draw them yet. Until then every environmental layer and
metric in the UI is shown as unavailable.

## Run it

Requires Node 22.19+ (Wrangler's minimum). Clone **outside Google Drive**: npm installs break inside a Drive-synced folder.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (layer registry, camera, building-height rule, map style)
npm run typecheck
npm run build      # web build in apps/web/dist, then a dry-run bundle of the Worker
npm run dev:worker # Worker + built web app on http://localhost:8787 (no database: data routes answer 503)
```

Database tests use a throwaway local Postgres. `PG_BIN` points at a folder of Postgres binaries (`initdb`,
`pg_ctl`); nothing is installed system-wide:

```bash
PG_BIN=/path/to/pgsql/bin npm run db:local          # creates .pgdata, starts it on :54330, applies db/migrations
TEST_DATABASE_URL=postgres://postgres@127.0.0.1:54330/sg_observatory npm test
TEST_DATABASE_URL=... LIVE_DATAGOV=1 npm test       # also one real ingestion from data.gov.sg
PG_BIN=/path/to/pgsql/bin npm run db:local -- stop
```

Append `?debug` to the URL to expose the map instance as `window.__sgMap` for inspection.

## Layout

| Path | What |
|---|---|
| `apps/web` | React 19 + Vite + Tailwind v4 + MapLibre GL 6 + Zustand |
| `apps/worker` | Cloudflare Worker: Hono `/api/v1`, cron ingestion (data.gov.sg), serves `apps/web/dist` as static assets |
| `packages/shared` | Layer registry, camera presets, building-height rule, observation types and freshness, with tests |
| `db/migrations` | SQL for the `sg_observatory` schema (thebooleanjulian-db format) |
| `docs/` | [Architecture](docs/ARCHITECTURE.md) · [Data sources](docs/DATA_SOURCES.md) · [Source schemas](docs/API_SCHEMAS.md) · [Map data](docs/MAP_DATA.md) |
| `docs/samples/` | Real API responses captured for writing validators. Not live data |
| [`pending.md`](pending.md) | Open decisions and manual next steps |

## Rules the code keeps

- No fabricated readings: a missing value is *unavailable*, never zero.
- Forecasts, interpolations and scenarios are labelled as such.
- Every reading shows its source and observation time. Stale data is marked stale.
- API keys stay server-side.

## Attribution

Base map: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org/), data ©
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). Environmental data (from Phase 2):
[data.gov.sg](https://data.gov.sg), Singapore Open Data Licence.
