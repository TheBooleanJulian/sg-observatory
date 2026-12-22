import { useState } from "react";
import { METRICS, bandOf, dewPoints, type FloodMessage, type LatestReading, type MetricId } from "@sg-observatory/shared";
import { useUi, type SelectedBuilding, type SelectedDengue, type SelectedFire, type SelectedFlight, type SelectedFlood, type SelectedRegion, type SelectedStation, type SelectedStrike } from "../stores/ui";
import { useData, LIGHTNING_WINDOW_MINUTES } from "../stores/data";
import { useFloods, useLatest, useLightning, useReplayTime } from "../data/useView";
import { FRESHNESS, LEVEL_TEXT, ago, formatValue, sgt } from "../data/format";
import { dataOf, useRegional } from "../stores/regional";
import { altitudeLabel } from "../features/map/regionalLayers";
import { HistoryChart } from "./HistoryChart";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[13px]">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular text-right">{children}</dd>
    </div>
  );
}

function BuildingDetails({ b }: { b: SelectedBuilding }) {
  const select = useUi((s) => s.select);
  return (
    <section className="p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="label text-muted">Building</p>
          <h2 className="title mt-0.5 text-lg leading-6">Selected footprint</h2>
        </div>
        <button className="rounded px-2 py-1 text-xs text-muted hover:bg-raised hover:text-ink" onClick={() => select(null)}>
          Clear
        </button>
      </div>
      <dl className="mt-3 divide-y divide-line">
        <Row label="Rendered height">{b.heightM === null ? "Unknown" : `${b.heightM} m`}</Row>
        {b.minHeightM ? <Row label="Base height">{b.minHeightM} m</Row> : null}
        <Row label="Location">
          {b.lngLat[1].toFixed(5)}°N, {b.lngLat[0].toFixed(5)}°E
        </Row>
        {b.hide3d && <Row label="3D">Hidden (building part)</Row>}
      </dl>
      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        Height comes from the OpenMapTiles <code>render_height</code> field, derived from the OpenStreetMap
        <code> height</code> or <code>building:levels</code> tags, with a default where neither is mapped. It is an
        approximation, not a survey measurement. © OpenStreetMap contributors.
      </p>
    </section>
  );
}


function Freshness({ f }: { f: keyof typeof FRESHNESS }) {
  const x = FRESHNESS[f];
  return <span className={x.text}>{x.label}</span>;
}

function Heading({ kicker, title, onClear }: { kicker: string; title: string; onClear?: () => void }) {
  return (
    <div className="flex items-start justify-between">
      <div>
        <p className="label text-muted">{kicker}</p>
        <h2 className="title mt-0.5 text-lg leading-6">{title}</h2>
      </div>
      {onClear && (
        <button className="rounded px-2 py-1 text-xs text-muted hover:bg-raised hover:text-ink" onClick={onClear}>
          Clear
        </button>
      )}
    </div>
  );
}

const STATION_METRICS: MetricId[] = ["air_temperature", "relative_humidity", "wind_speed", "wind_direction", "rainfall_5min", "wbgt"];
const REGION_METRICS: MetricId[] = ["psi_24h", "pm25_1h"];

/** The advisory band as a word in its status colour. */
function BandLabel({ metric, value }: { metric: MetricId; value: number }) {
  const band = bandOf(metric, value);
  return band ? <span className={LEVEL_TEXT[band.level]}>{band.label}</span> : null;
}

/** A weather station or an air quality region: what it reports now, and its stored history. */
function PlaceDetails({ place }: { place: SelectedStation | SelectedRegion }) {
  const select = useUi((s) => s.select);
  const latest = useLatest();
  const region = place.kind === "region";
  const [picked, setPicked] = useState<MetricId | null>(null);
  const rows = (region ? REGION_METRICS : STATION_METRICS).map((m) => {
    const state = latest[m];
    const r = "data" in state ? state.data?.readings.find((x) => x.stationExternalId === place.stationExternalId) : undefined;
    return { m, r };
  });
  const dew = region ? undefined : dewPoints(dataOf(latest.air_temperature), dataOf(latest.relative_humidity)).find((r) => r.stationExternalId === place.stationExternalId && r.freshness !== "unavailable");
  const reported = rows.filter((x) => x.r);
  const missing = rows.filter((x) => !x.r).map((x) => METRICS[x.m].label.toLowerCase().replace("wbgt", "WBGT").replace("psi", "PSI").replace("pm2.5", "PM2.5"));
  // Direction is circular, so a line through it would mislead; it stays a number.
  const chartable: MetricId[] = reported.map((x) => x.m).filter((m) => m !== "wind_direction");
  const metric = picked && chartable.includes(picked) ? picked : chartable[0];
  return (
    <section className="p-4">
      <Heading kicker={region ? "Air quality region" : `Weather station ${place.stationExternalId}`} title={place.name} onClear={() => select(null)} />
      <dl className="mt-3 divide-y divide-line">
        {reported.map(({ m, r }) => (
          <Row key={m} label={METRICS[m].label}>
            {formatValue(m, r!.value)} <BandLabel metric={m} value={r!.value} />
            <span className="block text-[11px] text-muted">
              {sgt(r!.observedAt)} · <Freshness f={r!.freshness} />
            </span>
          </Row>
        ))}
        {dew && (
          <Row label="Dew point (calculated)">
            {dew.value.toFixed(1)} °C
            <span className="block text-[11px] text-muted">
              {sgt(dew.observedAt)} · <Freshness f={dew.freshness} />
            </span>
          </Row>
        )}
        {!region && (
          <Row label="Location">
            {place.lngLat[1].toFixed(4)}°N, {place.lngLat[0].toFixed(4)}°E
          </Row>
        )}
      </dl>
      {missing.length > 0 && <p className="mt-2 text-[11px] leading-relaxed text-muted">No reading in the last 24 h: {missing.join(", ")}.</p>}

      {metric && (
        <div className="mt-4 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="label text-muted">History</h3>
            <select className="control h-8 min-w-0 px-2 text-xs" value={metric} onChange={(e) => setPicked(e.target.value as MetricId)} aria-label="Quantity to chart">
              {chartable.map((m) => (
                <option key={m} value={m}>
                  {METRICS[m].label}
                </option>
              ))}
            </select>
          </div>
          <HistoryChart seriesId={place.stationExternalId} metric={metric} />
        </div>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        {region
          ? "NEA reports one value for the whole region; the label marks the region, not a sensor. Bands are NEA's."
          : "Observed values from NEA's station network. Not every station measures every quantity. Wind speed is converted from knots."}{" "}
        data.gov.sg, Singapore Open Data Licence.
      </p>
    </section>
  );
}

function FloodDetails({ sel }: { sel: SelectedFlood }) {
  const select = useUi((s) => s.select);
  const floods = useFloods();
  const at = useReplayTime() ?? undefined;
  const a = "data" in floods ? floods.data?.find((x) => x.identifier === sel.identifier) : undefined;
  if (!a) {
    return (
      <section className="p-4">
        <Heading kicker="Flood alert" title="No longer active" onClear={() => select(null)} />
      </section>
    );
  }
  return (
    <section className="p-4">
      <Heading kicker={a.headline || "Flood alert"} title={a.area.replace(/, Singapore$/, "")} onClear={() => select(null)} />
      <p className="mt-3 text-[13px] leading-relaxed">{a.description}</p>
      {a.instruction && <p className="mt-2 text-[13px] leading-relaxed text-bad">{a.instruction}</p>}
      <dl className="mt-3 divide-y divide-line">
        <Row label="Issued">
          {sgt(a.observedAt, at)} ({ago(a.observedAt, at)})
        </Row>
        <Row label="Severity">{a.severity || "Not stated"}</Row>
      </dl>
      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        PUB via data.gov.sg. The marker is the point PUB gives, not the extent of the flood. For decisions, check PUB's own channels.
      </p>
    </section>
  );
}

function FloodList({ alerts }: { alerts: FloodMessage[] }) {
  const select = useUi((s) => s.select);
  return (
    <section className="border-b border-line p-4" role="alert">
      <p className="label text-bad">! Active flood alerts</p>
      <ul className="mt-2 space-y-2">
        {alerts.map((a) => (
          <li key={a.identifier}>
            <button className="w-full text-left text-[13px] hover:text-accent" onClick={() => select({ kind: "flood", identifier: a.identifier, lngLat: a.lat !== null && a.lon !== null ? [a.lon, a.lat] : null })}>
              {a.area.replace(/, Singapore$/, "") || a.description}
              <span className="tabular block text-[11px] text-muted">Issued {sgt(a.observedAt)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StrikeDetails({ s }: { s: SelectedStrike }) {
  const select = useUi((st) => st.select);
  return (
    <section className="p-4">
      <Heading kicker="Lightning strike" title={s.text || s.type} onClear={() => select(null)} />
      <dl className="mt-3 divide-y divide-line">
        <Row label="Observed">{sgt(s.observedAt)} ({ago(s.observedAt)})</Row>
        <Row label="Type code">{s.type}</Row>
        <Row label="Location">
          {s.lngLat[1].toFixed(4)}°N, {s.lngLat[0].toFixed(4)}°E
        </Row>
      </dl>
      <p className="mt-3 text-[11px] leading-relaxed text-muted">NEA lightning observations via data.gov.sg.</p>
    </section>
  );
}

const Position = ({ at }: { at: [number, number] }) => (
  <Row label="Location">
    {at[1].toFixed(4)}°N, {at[0].toFixed(4)}°E
  </Row>
);
const Note = ({ children }: { children: React.ReactNode }) => <p className="mt-3 text-[11px] leading-relaxed text-muted">{children}</p>;

function FlightDetails({ sel }: { sel: SelectedFlight }) {
  const select = useUi((s) => s.select);
  const res = dataOf(useRegional((s) => s.data.flights));
  const replaying = useReplayTime() !== null;
  const a = replaying ? undefined : res?.aircraft.find((x) => x.hex === sel.hex);
  if (!a) {
    return (
      <section className="p-4">
        <Heading kicker="Aircraft" title={replaying ? "Not part of the replay" : "No longer received"} onClear={() => select(null)} />
      </section>
    );
  }
  const none = <span className="text-muted">Not sent</span>;
  return (
    <section className="p-4">
      <Heading kicker="Aircraft" title={a.callsign ?? a.registration ?? a.hex.toUpperCase()} onClear={() => select(null)} />
      <dl className="mt-3 divide-y divide-line">
        <Row label="Type">{a.type ?? none}</Row>
        <Row label="Registration">{a.registration ?? none}</Row>
        <Row label="Altitude">{altitudeLabel(a.altitudeFt, a.onGround)}</Row>
        <Row label="Ground speed">{a.speedKt === null ? none : `${Math.round(a.speedKt)} kt`}</Row>
        <Row label="Heading over ground">{a.track === null ? none : `${Math.round(a.track)}°`}</Row>
        <Row label="Climb rate">{a.climbFpm === null ? none : `${a.climbFpm} ft/min`}</Row>
        <Position at={[a.lon, a.lat]} />
        <Row label="Received">{sgt(res!.fetchedAt)}</Row>
      </dl>
      <Note>Broadcast by the aircraft (ADS-B) and collected by volunteers through adsb.lol (ODbL 1.0). Between updates the map carries
        the aircraft forward along its track. Coverage is not complete; not for navigation.</Note>
    </section>
  );
}

function DengueDetails({ s }: { s: SelectedDengue }) {
  const select = useUi((st) => st.select);
  return (
    <section className="p-4">
      <Heading kicker="Dengue cluster" title={`${s.cases} cases`} onClear={() => select(null)} />
      <p className="mt-3 text-[13px] leading-relaxed">{s.locality}</p>
      <dl className="mt-3 divide-y divide-line">
        <Row label="Updated">{sgt(s.updatedAt)}</Row>
      </dl>
      <Note>NEA via data.gov.sg, Singapore Open Data Licence. The outline is NEA's cluster boundary.</Note>
    </section>
  );
}

function FireDetails({ s }: { s: SelectedFire }) {
  const select = useUi((st) => st.select);
  return (
    <section className="p-4">
      <Heading kicker="Fire hotspot" title={`${s.confidence === "high" ? "High" : "Nominal"} confidence`} onClear={() => select(null)} />
      <dl className="mt-3 divide-y divide-line">
        <Row label="Observed">
          {sgt(s.observedAt)} ({ago(s.observedAt)})
        </Row>
        <Row label="Radiative power">{s.frpMw === null ? "Not given" : `${s.frpMw} MW`}</Row>
        <Row label="Satellite">{s.satellite}</Row>
        <Position at={s.lngLat} />
      </dl>
      <Note>NASA FIRMS, VIIRS 375 m near real-time. A hotspot is a heat source: gas flares and industry show up too. Low-confidence detections are left out.</Note>
    </section>
  );
}

/** min–max across stations, never an average presented as "the" national value. */
function range(readings: LatestReading[] | undefined, digits: number, unit: string): string | null {
  const live = (readings ?? []).filter((r) => r.freshness !== "unavailable");
  if (live.length === 0) return null;
  const vals = live.map((r) => r.value);
  return `${Math.min(...vals).toFixed(digits)}–${Math.max(...vals).toFixed(digits)} ${unit}`;
}

function StationTable() {
  const [metric, setMetric] = useState<MetricId>("air_temperature");
  const state = useLatest()[metric];
  const select = useUi((s) => s.select);
  const readings = "data" in state && state.data ? [...state.data.readings].sort((a, b) => a.stationName.localeCompare(b.stationName)) : [];
  return (
    <details className="border-t border-line p-4">
      <summary className="cursor-pointer label text-muted">Readings (table)</summary>
      <select
        className="mt-2 w-full control h-8 px-2 text-xs"
        value={metric}
        onChange={(e) => setMetric(e.target.value as MetricId)}
        aria-label="Quantity"
      >
        {[...STATION_METRICS, ...REGION_METRICS].map((m) => (
          <option key={m} value={m}>
            {METRICS[m].label}
          </option>
        ))}
      </select>
      {readings.length === 0 ? (
        <p className="mt-2 text-xs text-muted">No readings available.</p>
      ) : (
        <table className="tabular mt-2 w-full text-[12px]">
          <thead>
            <tr className="text-left text-[11px] text-muted">
              <th className="py-1 font-normal">Place</th>
              <th className="py-1 text-right font-normal">Value</th>
              <th className="py-1 text-right font-normal">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {readings.map((r) => (
              <tr key={r.stationExternalId}>
                <td className="py-1">
                  <button
                    className="text-left hover:text-accent hover:underline"
                    onClick={() => r.lat !== null && r.lon !== null && select({ kind: METRICS[metric].scope === "region" ? "region" : "station", stationExternalId: r.stationExternalId, name: r.stationName, lngLat: [r.lon, r.lat] })}
                  >
                    {r.stationName}
                  </button>
                </td>
                <td className="py-1 text-right">{formatValue(metric, r.value)}</td>
                <td className={`py-1 text-right ${FRESHNESS[r.freshness].text}`} title={FRESHNESS[r.freshness].label}>
                  {sgt(r.observedAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

/** The range across places plus the band of the highest value, since that is the one that matters to someone there. */
function BandedRange({ metric, readings }: { metric: MetricId; readings: LatestReading[] | undefined }) {
  const vals = (readings ?? []).filter((r) => r.freshness !== "unavailable").map((r) => r.value);
  if (vals.length === 0) return <span className="text-muted">Unavailable</span>;
  const [lo, hi] = [Math.min(...vals), Math.max(...vals)];
  const text = lo === hi ? formatValue(metric, hi) : `${lo.toFixed(METRICS[metric].digits)}–${formatValue(metric, hi)}`;
  return (
    <>
      {text} <BandLabel metric={metric} value={hi} />
    </>
  );
}

function NationalSummary() {
  const tileHealth = useUi((s) => s.tileHealth);
  const latest = useLatest();
  const lightning = useLightning();
  const floods = useFloods();
  const alerts = "data" in floods ? floods.data : undefined;
  const replayAt = useReplayTime();
  const sources = useData((s) => s.sources);
  const r = (m: MetricId) => ("data" in latest[m] ? latest[m].data?.readings : undefined);

  const rain = r("rainfall_5min")?.filter((x) => x.freshness !== "unavailable");
  const raining = rain?.filter((x) => x.value > 0).length;
  const strikes = "data" in lightning ? lightning.data?.strikes.length : undefined;
  const unavailable = <span className="text-muted">Unavailable</span>;
  const db = "data" in sources ? sources.data?.database : undefined;

  return (
    <>
      {alerts && alerts.length > 0 && <FloodList alerts={alerts} />}
      <section className="p-4">
        <p className="label text-muted">{replayAt ? "National overview, replayed" : "National overview"}</p>
        <dl className="mt-2 divide-y divide-line">
          <Row label="Temperature (station range)">{range(r("air_temperature"), 1, "°C") ?? unavailable}</Row>
          <Row label="Humidity (station range)">{range(r("relative_humidity"), 0, "%") ?? unavailable}</Row>
          <Row label="Dew point (station range)">{range(dewPoints(dataOf(latest.air_temperature), dataOf(latest.relative_humidity)), 1, "°C") ?? unavailable}</Row>
          <Row label="Rainfall, last 5 min">
            {rain && rain.length > 0 ? `${raining} of ${rain.length} stations wet` : unavailable}
          </Row>
          <Row label="Wind (station range)">{range(r("wind_speed"), 1, "m/s") ?? unavailable}</Row>
          <Row label={`Lightning, last ${LIGHTNING_WINDOW_MINUTES} min`}>{strikes === undefined ? unavailable : `${strikes} strikes`}</Row>
          <Row label="Heat stress (WBGT)"><BandedRange metric="wbgt" readings={r("wbgt")} /></Row>
          <Row label="UV index"><BandedRange metric="uv_index" readings={r("uv_index")} /></Row>
          <Row label="PSI, 24-hour"><BandedRange metric="psi_24h" readings={r("psi_24h")} /></Row>
          <Row label="PM2.5, 1-hour"><BandedRange metric="pm25_1h" readings={r("pm25_1h")} /></Row>
          <Row label="Active flood alerts">{alerts === undefined ? unavailable : alerts.length === 0 ? "None" : <span className="text-bad">{alerts.length}</span>}</Row>
        </dl>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Ranges span the places that reported in the 24 h before {replayAt ? "the replayed moment" : "now"}; bands describe
          the highest value. UV is published 07:00 to 19:00. Nothing is estimated or filled with zeros.
        </p>
      </section>

      <section className="border-t border-line p-4">
        <p className="label text-muted">Data sources</p>
        <dl className="mt-2 divide-y divide-line">
          <Row label="Base map (OpenFreeMap)">
            <span className={tileHealth === "ok" ? "text-ok" : tileHealth === "degraded" ? "text-warn" : "text-muted"}>
              {tileHealth === "ok" ? "Fresh" : tileHealth === "degraded" ? "Degraded" : "Loading"}
            </span>
          </Row>
          {db && db !== "connected" ? (
            <Row label="data.gov.sg">
              <span className="text-muted">{db === "not-configured" ? "Not connected yet" : "Database error"}</span>
            </Row>
          ) : (
            ("data" in sources ? sources.data?.sources : undefined)?.map((src) => (
              <Row key={src.id} label={src.label}>
                <span title={src.lastError ?? undefined}>
                  <Freshness f={src.freshness} />
                  <span className="block text-[11px] text-muted">{src.lastError ? "Last run failed" : `checked ${ago(src.lastSuccessAt)}`}</span>
                </span>
              </Row>
            ))
          )}
          {sources.status === "error" && !("data" in sources && sources.data) && (
            <Row label="API">
              <span className="text-bad">Unreachable</span>
            </Row>
          )}
        </dl>
      </section>

      <StationTable />

      <section className="border-t border-line p-4 text-[12px] text-muted">
        Select a station, region or building to inspect it. Drag with the right mouse button, or use the pitch and bearing
        controls, to tilt and rotate the city.
      </section>
    </>
  );
}

export function InfoPanel() {
  const selection = useUi((s) => s.selection);
  if (selection?.kind === "building") return <BuildingDetails b={selection} />;
  if (selection?.kind === "station") return <PlaceDetails key={selection.stationExternalId} place={selection} />;
  if (selection?.kind === "region") return <PlaceDetails key={selection.stationExternalId} place={selection} />;
  if (selection?.kind === "flood") return <FloodDetails sel={selection} />;
  if (selection?.kind === "strike") return <StrikeDetails s={selection} />;
  if (selection?.kind === "flight") return <FlightDetails sel={selection} />;
  if (selection?.kind === "dengue") return <DengueDetails s={selection} />;
  if (selection?.kind === "fire") return <FireDetails s={selection} />;
  return <NationalSummary />;
}
