import { useState } from "react";
import { METRICS, type LatestReading, type MetricId } from "@sg-observatory/shared";
import { useUi, type SelectedBuilding, type SelectedStation, type SelectedStrike } from "../stores/ui";
import { useData, LIGHTNING_WINDOW_MINUTES } from "../stores/data";
import { FRESHNESS, ago, sgt } from "../data/format";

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
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Building</p>
          <h2 className="mt-0.5 text-base font-semibold">Selected footprint</h2>
        </div>
        <button className="rounded px-2 py-1 text-xs text-muted hover:bg-bg hover:text-ink" onClick={() => select(null)}>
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
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{kicker}</p>
        <h2 className="mt-0.5 text-base font-semibold">{title}</h2>
      </div>
      {onClear && (
        <button className="rounded px-2 py-1 text-xs text-muted hover:bg-bg hover:text-ink" onClick={onClear}>
          Clear
        </button>
      )}
    </div>
  );
}

const STATION_METRICS: MetricId[] = ["air_temperature", "relative_humidity", "wind_speed", "wind_direction", "rainfall_5min"];

function formatValue(metric: MetricId, v: number): string {
  if (metric === "wind_direction") return `${Math.round(v)}° (from)`;
  const digits = metric === "relative_humidity" ? 0 : 1;
  return `${v.toFixed(digits)} ${METRICS[metric].unit}`;
}

function StationDetails({ st }: { st: SelectedStation }) {
  const select = useUi((s) => s.select);
  const latest = useData((s) => s.latest);
  const rows = STATION_METRICS.map((m) => {
    const st8 = latest[m];
    const r = "data" in st8 ? st8.data?.readings.find((x) => x.stationExternalId === st.stationExternalId) : undefined;
    return { m, r };
  });
  return (
    <section className="p-4">
      <Heading kicker={`Weather station ${st.stationExternalId}`} title={st.name} onClear={() => select(null)} />
      <dl className="mt-3 divide-y divide-line">
        {rows.map(({ m, r }) => (
          <Row key={m} label={METRICS[m].label}>
            {r ? (
              <span>
                {formatValue(m, r.value)}
                <span className="block text-[11px] text-muted">
                  {sgt(r.observedAt)} · <Freshness f={r.freshness} />
                </span>
              </span>
            ) : (
              <span className="text-muted">Not reported</span>
            )}
          </Row>
        ))}
        <Row label="Location">
          {st.lngLat[1].toFixed(4)}°N, {st.lngLat[0].toFixed(4)}°E
        </Row>
      </dl>
      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        Observed values from NEA's station network via data.gov.sg (Singapore Open Data Licence). Not every station
        measures every quantity; "Not reported" means no reading in the last 24 h, not zero. Wind speed is converted
        from knots.
      </p>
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

/** min–max across stations, never an average presented as "the" national value. */
function range(readings: LatestReading[] | undefined, digits: number, unit: string): string | null {
  const live = (readings ?? []).filter((r) => r.freshness !== "unavailable");
  if (live.length === 0) return null;
  const vals = live.map((r) => r.value);
  return `${Math.min(...vals).toFixed(digits)}–${Math.max(...vals).toFixed(digits)} ${unit}`;
}

function StationTable() {
  const [metric, setMetric] = useState<MetricId>("air_temperature");
  const state = useData((s) => s.latest[metric]);
  const select = useUi((s) => s.select);
  const readings = "data" in state && state.data ? [...state.data.readings].sort((a, b) => a.stationName.localeCompare(b.stationName)) : [];
  return (
    <details className="border-t border-line p-4">
      <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wider text-muted">Station readings (table)</summary>
      <select
        className="mt-2 w-full rounded border border-line bg-surface px-2 py-1 text-xs"
        value={metric}
        onChange={(e) => setMetric(e.target.value as MetricId)}
        aria-label="Quantity"
      >
        {STATION_METRICS.map((m) => (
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
              <th className="py-1 font-normal">Station</th>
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
                    onClick={() => select({ kind: "station", stationExternalId: r.stationExternalId, name: r.stationName, lngLat: [r.lon, r.lat] })}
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

const LATER = ["WBGT", "UV index", "PSI", "PM2.5", "Active flood alerts"];

function NationalSummary() {
  const tileHealth = useUi((s) => s.tileHealth);
  const latest = useData((s) => s.latest);
  const lightning = useData((s) => s.lightning);
  const sources = useData((s) => s.sources);
  const r = (m: MetricId) => ("data" in latest[m] ? latest[m].data?.readings : undefined);

  const rain = r("rainfall_5min")?.filter((x) => x.freshness !== "unavailable");
  const raining = rain?.filter((x) => x.value > 0).length;
  const strikes = "data" in lightning ? lightning.data?.strikes.length : undefined;
  const unavailable = <span className="text-muted">Unavailable</span>;
  const db = "data" in sources ? sources.data?.database : undefined;

  return (
    <>
      <section className="p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">National overview</p>
        <dl className="mt-2 divide-y divide-line">
          <Row label="Temperature (station range)">{range(r("air_temperature"), 1, "°C") ?? unavailable}</Row>
          <Row label="Humidity (station range)">{range(r("relative_humidity"), 0, "%") ?? unavailable}</Row>
          <Row label="Rainfall, last 5 min">
            {rain && rain.length > 0 ? `${raining} of ${rain.length} stations wet` : unavailable}
          </Row>
          <Row label="Wind (station range)">{range(r("wind_speed"), 1, "m/s") ?? unavailable}</Row>
          <Row label={`Lightning, last ${LIGHTNING_WINDOW_MINUTES} min`}>{strikes === undefined ? unavailable : `${strikes} strikes`}</Row>
          {LATER.map((m) => (
            <Row key={m} label={m}>
              <span className="text-muted">Unavailable · phase 3</span>
            </Row>
          ))}
        </dl>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Ranges span the stations that reported in the last 24 h. Nothing here is estimated or filled with zeros.
        </p>
      </section>

      <section className="border-t border-line p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Data sources</p>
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
        Click a station or a building to inspect it. Drag with the right mouse button, or use the pitch and bearing
        controls, to tilt and rotate the city.
      </section>
    </>
  );
}

export function InfoPanel() {
  const selection = useUi((s) => s.selection);
  if (selection?.kind === "building") return <BuildingDetails b={selection} />;
  if (selection?.kind === "station") return <StationDetails st={selection} />;
  if (selection?.kind === "strike") return <StrikeDetails s={selection} />;
  return <NationalSummary />;
}
