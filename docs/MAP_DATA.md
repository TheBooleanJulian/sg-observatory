# Map data

## Phase 1 (built): OpenFreeMap vector tiles

- Tiles: `https://tiles.openfreemap.org/planet` (OpenMapTiles schema, z0–14, overzoomed beyond 14). Free, no key,
  no usage limit published, and **no SLA**. Glyphs come from the same host.
- Layers used: `building` (`render_height`, `render_min_height`, `hide_3d`), `transportation` (`class`
  motorway/trunk/primary/…; Singapore expressways are `motorway`), `water`, `waterway`, `park`,
  `landcover`, `landuse`, `boundary` (`admin_level` 2, including maritime lines), `place`, `water_name`,
  `transportation_name`.
- Attribution, shown in the map: "OpenFreeMap © OpenMapTiles, data from OpenStreetMap" (ODbL).
- The base map is a custom style in `apps/web/src/features/map/style.ts`. No third-party style is loaded.

### Building heights: what the tiles give us

OpenStreetMap coverage in the Singapore box (1.15–1.48°N, 103.59–104.10°E, which includes a strip of southern
Johor and Batam), queried through Overpass on 2026-12-21:

| | Ways |
|---|---|
| Buildings | 186,497 |
| with `height` | 4,089 (2.2%) |
| with `building:levels` | 49,934 (26.8%) |

`render_height` is OpenMapTiles' value: `height`, else levels × a fixed storey height, else a small default.
So roughly 7 in 10 buildings get the default height. That's fine for HDB-dense estates seen from
afar, but wrong up close. The tile also doesn't say which of the three rules produced the height, so the UI
calls it an approximation.

## Target: self-built Singapore extract (Phase 1b / Phase 6)

This gives the spec's configurable height rule (`packages/shared/src/buildings.ts`) and removes the dependency
on an un-SLA'd host.

1. **Source:** Geofabrik `malaysia-singapore-brunei-latest.osm.pbf`, clipped to the Singapore box.
2. **Heights, in priority order:** OSM `height`, then OSM `building:levels` × configurable floor height, then
   **HDB `max_floor_lvl`** joined on `addr:housenumber` + `addr:street` (HDB blocks are the bulk of the
   unknowns), then Overture Maps buildings height where it overlaps, then the configurable estimate, then flat.
   Each feature carries a `height_source` attribute, and the UI shows it.
3. **Authoritative overlays:** URA Master Plan 2019 planning-area boundaries and land use (data.gov.sg, SODL)
   for the "neighbourhood" level, regional PSI polygons and flood-prone references.
4. **Build:** tippecanoe or Planetiler to a single PMTiles file (an estimated 30–60 MB for Singapore), hosted on
   R2 and read with the `pmtiles` protocol. That adds one small dependency, which needs approval at the time.
   Rebuild monthly from GitHub Actions.
5. **Landmarks:** a hand-curated list (Marina Bay Sands, Gardens by the Bay domes, Jewel, the Helix, …)
   with tuned colours or `building:part` geometry from OSM. These are styled, not modelled.

## Elevation (DEM)

Singapore's relief is small (Bukit Timah, 163 m), so terrain adds little to the overview and exaggeration would
mislead. A DEM matters for the **sea-level-rise scenario** layer only. Candidate: Copernicus GLO-30 (free, attribution).
Its 30 m cells and radar-derived surface heights are coarse for coastal inundation, which is one more reason that
layer is labelled hypothetical. Not used in Phase 1.

## Not used, and why

- **OneMap (SLA) base map:** raster tiles, so there are no building extrusions. Could be an optional
  "official base map" switch later. Its terms need checking first.
- **Virtual Singapore 3D city model:** not open data.
- **Building the whole map in Three.js:** ruled out by the spec. Three.js stays for effects (wind particles).
