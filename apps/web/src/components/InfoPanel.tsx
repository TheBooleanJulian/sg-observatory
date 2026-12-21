import { useUi, type SelectedBuilding } from "../stores/ui";

/** National metrics the overview will show once their connectors exist (spec section 11). */
const NATIONAL_METRICS = [
  "Temperature",
  "Rainfall",
  "WBGT",
  "UV index",
  "PSI",
  "PM2.5",
  "Active flood alerts",
  "Lightning (recent)",
];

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

function NationalSummary() {
  const tileHealth = useUi((s) => s.tileHealth);
  return (
    <>
      <section className="p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">National overview</p>
        <dl className="mt-2 divide-y divide-line">
          {NATIONAL_METRICS.map((m) => (
            <Row key={m} label={m}>
              <span className="text-muted">Unavailable</span>
            </Row>
          ))}
        </dl>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Environmental connectors arrive in phases 2 and 3. Metrics stay marked unavailable until real readings
          are ingested. Nothing here is estimated or filled with zeros.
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
          <Row label="data.gov.sg weather">
            <span className="text-muted">Not connected</span>
          </Row>
        </dl>
      </section>

      <section className="border-t border-line p-4 text-[12px] text-muted">
        Click a building to inspect it. Drag with the right mouse button, or use the pitch and bearing controls,
        to tilt and rotate the city.
      </section>
    </>
  );
}

export function InfoPanel() {
  const selection = useUi((s) => s.selection);
  return selection?.kind === "building" ? <BuildingDetails b={selection} /> : <NationalSummary />;
}
