# Data-source inventory

Checked on **2026-12-21** by calling each endpoint, not only by reading docs. Response shapes are in
[API_SCHEMAS.md](API_SCHEMAS.md). "Cadence" is what the live data showed unless marked *documented*.

## Access and limits: data.gov.sg

- Base URL: `https://api-open.data.gov.sg/v2/real-time/api`
- **Rate limit:** counted per 10 seconds. Without a key: 6 real-time calls. Dev key: 12. Prod key: 30
  ([rate-limit page](https://guide.data.gov.sg/developer-guide/api-overview/api-rate-limits)). Exceeding it
  returns HTTP 429. The guide says enforcement began on 31 Dec 2025 and that the limits are still being tuned.
  A key goes in the `x-api-key` header.
- **History:** `?date=YYYY-MM-DD` returns a whole day, 25 records per page, followed through `paginationToken`.
  `?date=YYYY-MM-DDTHH:mm:ss` returns the reading at that moment. Both worked for dates a year back (tested
  2025-11-20 and 2025-12-01). The docs do not say how far back history goes. Backfill is possible, but
  only at about 0.6 calls per second without a key.
- **Licence:** Singapore Open Data Licence, which allows commercial use. Attribute data.gov.sg and the agency (NEA, PUB).
  The guide gives no exact wording. Use "Contains information from <dataset> accessed on <date> from data.gov.sg,
  which is made available under the Singapore Open Data Licence". That matches the licence's own attribution clause,
  which needs confirming from the licence text before launch.

## Real-time endpoints

| Dataset | Path | Live today | Spatial unit | Observed cadence | Poll at | Notes |
|---|---|---|---|---|---|---|
| Air temperature | `/air-temperature` | ✅ | 18 stations | 1-min readings (`DBT 1M F`) | 5 min | `deg C` |
| Rainfall | `/rainfall` | ✅ | 92 stations | 5-min totals (`TB1 Rainfall 5 Minute Total F`) | 5 min | `mm` per 5 min. Missing station = no reading, not zero |
| Relative humidity | `/relative-humidity` | ✅ | 18 stations | 1 min | 5 min | `percentage` |
| Wind speed | `/wind-speed` | ✅ | 18 stations | 1 min (10-min average) | 5 min | **knots**: normalise to m/s |
| Wind direction | `/wind-direction` | ✅ | 18 stations | 1 min (10-min average) | 5 min | degrees, direction wind comes *from* |
| UV index | `/uv` | ✅ | **national** (one value) | hourly | 60 min | No location. Must never be drawn as a field |
| PSI | `/psi` | ✅ | 5 regions | hourly | 15 min | Also has sub-indices and pollutant concentrations per region |
| PM2.5 | `/pm25` | ✅ | 5 regions | hourly (*documented*) | 15 min | Docs list a `national` key. Today's response has only 5 regions |
| Lightning | `/weather?api=lightning` | ✅ | strike points | 2–3 min (*documented* 2.5–3 min) | 2 min | Strikes include Johor/Riau. `type` C = cloud-to-cloud, G = cloud-to-ground (to confirm) |
| WBGT | `/weather?api=wbgt` | ✅ | 29 stations | 15 min (*documented*) | 15 min | Values and coordinates are **strings**. Carries `heatStress` category |
| PUB flood alerts | `/weather/flood-alerts` | ✅ (empty) | alert points (expected) | records every 2 min | 10 min (one response covers 50 min) | CAP 1.2 messages. See below |
| 2-hour forecast | `/two-hr-forecast` | ✅ | 47 areas | every 30 min | 30 min | Forecast, never shown as observation. snake_case keys |
| 24-hour forecast | `/twenty-four-hr-forecast` | ✅ | national + 5 regions × 4 periods | a few times a day | 60 min | Forecast |
| Weather radar | `/weather-radar-images` | ❌ **404** | none | none | none | Not in the v2 API. See below |

### When each source is polled

Everything runs on the two existing crons; `SLOW` in `apps/worker/src/sources.ts` holds the minutes. Without a key the
Worker pauses 1.5 s between calls and retries a 429 twice.

| Source | Minutes past the hour |
|---|---|
| Temperature, rainfall, humidity, wind | every 5 |
| Lightning | every 2 |
| WBGT | :10, :25, :40, :55 |
| UV | :15, :45 |
| PSI, PM2.5 | :20, :50 (values appear about 15 min past the hour) |
| Flood alerts | :04, :14, :24, … |

### Gaps found

1. **Flood alerts: solved 2026-12-23.** The docs give no schema, but the history for 2026-12-01 holds a real alert and
   its cancellation, in CAP 1.2 form. Each has a circle (centre and radius). The map marks the centre only: the radius
   is an alert area, not the extent of the flood. An alert without coordinates is listed, never mapped. An alert whose
   cancellation we never see stops counting as active after 4 h.
2. **Weather radar is not on data.gov.sg.** The PNG frames on weather.gov.sg answer
   (`/files/rainarea/50km/v2/dpsri_70km_<YYYYMMDDHHmm>0000dBR.dpsri.png`, HTTP 200), but they are **not** under
   the Singapore Open Data Licence. Their geographic bounds are not published either. Solved 2026-12-23 with RainViewer
   (below).
3. **Rate limits shape the backfill.** About 14 endpoints at their poll cadence come to roughly 600 calls an hour,
   well inside the limit. A one-year rainfall backfill is about 365 days × 12 pages, roughly 4,400 calls, a couple
   of hours without a key. Get a free key before any backfill.

## Regional sources

Added and called on 2026-12-23. Fetched on demand and never stored.

| Source | Use | Access and limits | Terms | Cached |
|---|---|---|---|---|
| [RainViewer](https://www.rainviewer.com/api.html) `weather-maps.json` + tiles | Weather radar, last 2 h, every 10 min | No key, CORS open, called by the browser. Tiles stop at zoom 7 (beyond it they are a "not supported" picture) | **Personal, educational and small community use.** Credit with link required | by the browser |
| [Open-Meteo](https://open-meteo.com/en/terms) `v1/forecast`, model `ecmwf_ifs025` | Pressure and 10 m wind on a 1° grid (156 points), 72 h back | No key. 10,000 calls a day, and each point counts as one: about 1,250 a day per edge location in use | **Non-commercial**, CC BY 4.0 credit | 3 h |
| [adsb.fi](https://github.com/adsbfi/opendata) `v3/lat/lon/dist` | Aircraft within 250 NM | No key, 1 request a second | **Personal, non-commercial**, credit with link required | 9 s |
| [adsb.lol](https://api.adsb.lol/docs) `v2/point` | Used only when adsb.fi fails | No key: 500 requests a day per IP | ODbL 1.0 | 9 s |
| [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/active_fire/) South-East Asia 24 h CSV, three VIIRS satellites | Fire hotspots | Public files, **no MAP_KEY needed** | Open data, credit requested | 30 min |
| data.gov.sg: Dengue clusters (NEA) `d_dbfabf16158d1b0e1c420627c0819168` | Cluster outlines and case counts | `poll-download`, then a signed GeoJSON link | SODL | 3 h |

airplanes.live now needs a key and OpenSky limits anonymous use to a small daily budget, so neither is used.

## Other sources

| Source | Use | Access | Licence | Status |
|---|---|---|---|---|
| data.gov.sg: Flood-prone areas (PUB) | Reference layer | Datastore search | SODL | **Not usable as a layer** (checked 2026-12-23): yearly hectare totals only. The list of places is a PDF on pub.gov.sg, outside the open licence, with no geometry |
| data.gov.sg: HDB Property Information | Building height enrichment (`max_floor_lvl` per block, `blk_no` + `street`, no geometry) | Datastore search, checked | SODL | Map-data plan, step 3 |
| URA Master Plan 2019 planning areas and land use | Authoritative boundaries and land use | data.gov.sg GeoJSON | SODL | Map-data plan |
| PUB water-level sensors | Drain and canal levels (not coastal) | data.gov.sg | SODL | Possible Phase 5 stand-in |
| Coastal tide / sea level | Coastal layer | **No open real-time source found.** MPA tide tables are published as documents, not an API | none | Open: provider to be confirmed |
| Sea-level-rise scenarios | Hypothetical layer | Derived from DEM + scenario value | Depends on DEM | Phase 5. Always labelled hypothetical |

## Freshness thresholds (initial)

The default is **fresh** within 2× the source cadence, **delayed** up to 4×, **stale** after that, and
**unavailable** when there's no valid observation in 24 h. Thresholds are set per metric in the connector
config, so UV (hourly) and lightning (2 min) are judged differently.

The cadence used is never shorter than the 5-minute poll. A source's normal publishing lag is subtracted
first: rainfall's 5-minute totals appear 6–11 minutes after their timestamp (observed 2026-12-21/22), so rainfall
carries a 10-minute allowance (`publishLagSeconds` in `packages/shared/src/observations.ts`).
