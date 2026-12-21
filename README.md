# SG Observatory

**Singapore Environmental Intelligence.** An interactive 2.5D digital twin of Singapore that will show live
environmental conditions, natural hazards and history directly on the map.

**Status:** Phase 1 of 6. The geographical foundation runs: a light-theme map with extruded buildings, roads,
parks, reservoirs, coastlines and offshore islands, camera controls, a layer registry and responsive panels.
**No environmental data is connected yet.** Every environmental layer and metric is shown as unavailable until its
connector lands (Phase 2 onward).

## Run it

Requires Node 22+. Clone **outside Google Drive**: npm installs break inside a Drive-synced folder.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (layer registry, camera, building-height rule, map style)
npm run typecheck
npm run build      # production build in apps/web/dist
```

Append `?debug` to the URL to expose the map instance as `window.__sgMap` for inspection.

## Layout

| Path | What |
|---|---|
| `apps/web` | React 19 + Vite + Tailwind v4 + MapLibre GL 6 + Zustand |
| `packages/shared` | Layer registry, camera presets, building-height rule, with tests |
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
