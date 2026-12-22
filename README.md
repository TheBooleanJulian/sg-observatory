# SG Observatory

**Singapore Environmental Intelligence.** An interactive 2.5D digital twin of Singapore that will show live
environmental conditions, natural hazards and history directly on the map.

**Status:** Phase 2 of 6 built, **not deployed yet** (go-live steps in [`pending.md`](pending.md)). A light-theme
2.5D map of Singapore with extruded buildings, camera controls, a layer registry and responsive panels, plus live
weather from data.gov.sg: air temperature, rainfall, humidity, wind and lightning, drawn per station with the
observation time and freshness. One Cloudflare Worker (Hono) ingests every 2–5 minutes into Postgres, keeps 72 hours,
serves `/api/v1`, and pushes "data changed" events to open browsers over Server-Sent Events (a Durable Object).
WBGT, UV, air quality and flood alerts arrive in phase 3 and are shown as unavailable until then.

## Screenshots

![Map of Singapore with weather stations, layer switches and the national overview](docs/screenshots/map.jpg)

## Run it

Requires Node 22.19+ (Wrangler's minimum). Clone **outside Google Drive**: npm installs break inside a Drive-synced folder.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (layer registry, camera, building-height rule, map style)
npm run typecheck
npm run build      # web build in apps/web/dist, then a dry-run bundle of the Worker
npm run dev:worker # Worker + built web app on http://localhost:8787 (needs the local-DB variable below)
                   # with both running, `npm run dev` on :5173 proxies /api to :8787
```

Database tests use a throwaway local Postgres. `PG_BIN` points at a folder of Postgres binaries (`initdb`,
`pg_ctl`); nothing is installed system-wide:

```bash
PG_BIN=/path/to/pgsql/bin npm run db:local          # creates .pgdata, starts it on :54330, applies db/migrations
TEST_DATABASE_URL=postgres://postgres@127.0.0.1:54330/sg_observatory npm test
TEST_DATABASE_URL=... LIVE_DATAGOV=1 npm test       # also one real ingestion from data.gov.sg
PG_BIN=/path/to/pgsql/bin npm run db:local -- stop
```

`wrangler dev` never talks to the production database. Point its Hyperdrive binding at the local one:

```bash
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://postgres:local@127.0.0.1:54330/sg_observatory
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
