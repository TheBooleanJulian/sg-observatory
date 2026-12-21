# Pending

## Decisions for Julian (block Phase 2)

1. **Hosting shape.** Recommended: one Cloudflare Worker (Hono instead of Fastify), Cron Triggers for ingestion,
   a Durable Object for SSE, Supabase schema `sg_observatory` via Hyperdrive, and R2. Alternative: keep Fastify in a
   Cloudflare Container. Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#hosting-needs-a-decision).
2. **PostGIS in the shared Supabase project.** Enabling the extension affects the whole shared database.
3. **Storage retention.** About 20 M observation rows a year. Proposed: raw for 90 days, hourly aggregates
   permanently, monthly partitions.
4. **Rain radar source.** data.gov.sg has none. The weather.gov.sg PNGs are not openly licensed. Options:
   ask NEA for permission, find another licensed composite, or ship without radar.
5. **Visibility.** Public or private repository? (`repos.toml` gets an entry when the GitHub repo is created.)

## Manual steps

- [ ] Request a free data.gov.sg API key (dashboard → API keys). It's needed before any history backfill.
- [ ] Request a NASA FIRMS MAP_KEY (Phase 5).
- [ ] Create the GitHub repository and push `main`, `dev` and the feature branch.

## Known gaps in Phase 1

- Building heights are OpenMapTiles approximations. About 7 in 10 Singapore buildings get a default height
  ([docs/MAP_DATA.md](docs/MAP_DATA.md)). The fix is the Phase 1b tile build.
- Landmark styling isn't done yet. It comes with the Phase 1b tile build.
- No end-to-end or component tests yet. Phase 1 was checked by rendering it in headless Edge (desktop overview,
  CBD at z15.6 with 885 extruded buildings, mobile 390×844 with the layer sheet).
