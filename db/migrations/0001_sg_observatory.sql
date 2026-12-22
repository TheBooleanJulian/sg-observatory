-- sg-observatory: real-time environmental observations for Singapore (data.gov.sg and later sources).
-- Written in the thebooleanjulian-db format. Applied to the shared Supabase project on 2026-12-22 as
-- thebooleanjulian-db/supabase/migrations/20261222100000_sg_observatory.sql. Locally, scripts/db-local.mjs applies it.
-- Later changes: add 0002_… here and a matching new migration there; never edit an applied one.
-- App role: sg_observatory_app (password via thebooleanjulian-db/scripts/provision.mjs).
--
-- Deliberately without PostGIS for now: points are plain lat/lon. A later migration can add
-- geometry(Point, 4326) columns generated from them once the extension is approved for the shared project.
-- Not partitioned: retention is 72 h (the Worker prunes hourly), so the tables stay around 165k rows.

create schema if not exists sg_observatory;

-- Station locations are versioned by coordinates: when a station moves (S219 drifts in the 5th decimal
-- between days), a new row starts and the old one keeps its last_seen.
create table if not exists sg_observatory.stations (
  id          bigint generated always as identity primary key,
  network     text not null,               -- 'nea'
  external_id text not null,               -- 'S109'
  name        text not null,
  lat         double precision not null check (lat between -90 and 90),
  lon         double precision not null check (lon between -180 and 180),
  first_seen  timestamptz not null,
  last_seen   timestamptz not null,
  unique (network, external_id, lat, lon)
);

-- One row per source reading. series_key is the station id, the region id or 'national', so the
-- dedup key stays a plain primary key: (source_id, series_key, metric, observed_at).
create table if not exists sg_observatory.observations (
  source_id           text not null,       -- 'datagov.air-temperature'
  series_key          text not null,
  station_external_id text,
  region_id           text,
  metric              text not null,       -- 'air_temperature'
  value               double precision not null,
  unit                text not null,
  observed_at         timestamptz not null,
  fetched_at          timestamptz not null,
  status              text not null check (status in ('observed', 'forecast', 'estimated')),
  quality             text not null check (quality in ('ok', 'suspect')),
  lat                 double precision,
  lon                 double precision,
  metadata            jsonb not null default '{}',
  primary key (source_id, series_key, metric, observed_at)
);
create index if not exists observations_observed_at_brin on sg_observatory.observations using brin (observed_at);
create index if not exists observations_metric_series_time on sg_observatory.observations (metric, series_key, observed_at desc);

-- Strikes are events, not station readings.
create table if not exists sg_observatory.lightning_strikes (
  observed_at timestamptz not null,
  lat         double precision not null check (lat between -90 and 90),
  lon         double precision not null check (lon between -180 and 180),
  type        text not null,
  description text not null,
  record_at   timestamptz not null,        -- the source record the strike came in
  fetched_at  timestamptz not null,
  primary key (observed_at, lat, lon, type)
);
create index if not exists lightning_strikes_observed_at on sg_observatory.lightning_strikes (observed_at desc);

create table if not exists sg_observatory.ingestion_runs (
  id            bigint generated always as identity primary key,
  source_id     text not null,
  started_at    timestamptz not null,
  finished_at   timestamptz not null,
  ok            boolean not null,
  http_status   integer,
  duration_ms   integer not null,
  rows_received integer not null default 0,
  rows_written  integer not null default 0,
  rows_rejected integer not null default 0,
  error         text
);
create index if not exists ingestion_runs_source_started on sg_observatory.ingestion_runs (source_id, started_at desc);

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'sg_observatory_app') then
    create role sg_observatory_app nologin;
  end if;
end $$;

revoke all on schema sg_observatory from public;
grant usage on schema sg_observatory to sg_observatory_app;
grant select, insert, update, delete on all tables in schema sg_observatory to sg_observatory_app;
grant usage, select on all sequences in schema sg_observatory to sg_observatory_app;
alter default privileges in schema sg_observatory grant select, insert, update, delete on tables to sg_observatory_app;
alter default privileges in schema sg_observatory grant usage, select on sequences to sg_observatory_app;
