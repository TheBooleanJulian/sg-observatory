import type { MetricId } from "@sg-observatory/shared";
import { useData, LIGHTNING_WINDOW_MINUTES, type LoadState } from "../../stores/data";
import { useFloods, useLatest, useLightning, useReplayTime } from "../../data/useView";
import { useUi } from "../../stores/ui";
import { useTheme } from "../../stores/theme";
import { FRESHNESS, sgt } from "../../data/format";
import { dataOf, radarAt, useRegional } from "../../stores/regional";
import { fieldAt, gridTime, sampleField, SG_CENTER } from "@sg-observatory/shared";
import { BOLT_PATH, FIRE_ORANGE, FLAME_PATH, ICON_OUTLINE, LIGHTNING_YELLOW } from "./icons";
import { RAIN_RAMP, TEMPERATURE_RAMP } from "./dataLayers";

function Ramp({ stops, unit }: { stops: [number, string][]; unit: string }) {
  const gradient = `linear-gradient(to right, ${stops.map(([, c]) => c).join(", ")})`;
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  return (
    <div>
      <div className="h-2 rounded-sm" style={{ background: gradient }} aria-hidden />
      <div className="tabular mt-0.5 flex justify-between text-[10px] text-muted">
        <span>
          ≤{first[0]} {unit}
        </span>
        <span>
          ≥{last[0]} {unit}
        </span>
      </div>
    </div>
  );
}

/** "Observed 18:54 · Fresh", or why there is nothing to show. */
function Status({ state }: { state: LoadState<{ observedAt?: string | null; freshness?: keyof typeof FRESHNESS }> }) {
  if (state.status === "idle" || (state.status === "loading" && !state.data)) return <p className="text-[10px] text-muted">Loading…</p>;
  if (state.status === "unavailable") return <p className="text-[10px] text-muted">No data: {state.message}</p>;
  if (state.status === "error" && !state.data) return <p className="text-[10px] text-bad">Could not load: {state.message}</p>;
  const d = state.data;
  if (!d?.observedAt) return <p className="text-[10px] text-muted">No readings in the last 24 h</p>;
  const f = FRESHNESS[d.freshness ?? "unavailable"];
  return (
    <p className="tabular text-[10px] text-muted">
      Observed {sgt(d.observedAt)} · <span className={f.text}>{f.label}</span>
    </p>
  );
}

function Entry({ title, children, state, status }: { title: string; children?: React.ReactNode; state?: LoadState<any>; status?: React.ReactNode }) {
  return (
    <li className="py-1.5 first:pt-0 last:pb-0">
      <p className="text-[11px] font-medium text-ink">{title}</p>
      {children && <div className="mt-1">{children}</div>}
      {status ?? (state && <Status state={state} />)}
    </li>
  );
}

/** Lightning has no "latest reading": zero strikes is a normal answer. Say when the source was last checked. */
function LightningStatus() {
  const lightning = useLightning();
  const replaying = useReplayTime() !== null;
  const sources = useData((s) => s.sources);
  if (lightning.status === "unavailable") return <p className="text-[10px] text-muted">No data: {lightning.message}</p>;
  if (lightning.status === "error" && !lightning.data) return <p className="text-[10px] text-bad">Could not load: {lightning.message}</p>;
  if (!("data" in lightning) || !lightning.data) return <p className="text-[10px] text-muted">Loading…</p>;
  if (replaying) return <p className="tabular text-[10px] text-muted">{lightning.data.strikes.length} strikes</p>;
  const src = "data" in sources ? sources.data?.sources.find((x) => x.id === "datagov.lightning") : undefined;
  const f = FRESHNESS[src?.freshness ?? "unavailable"];
  return (
    <p className="tabular text-[10px] text-muted">
      {lightning.data.strikes.length} strikes · checked {sgt(src?.lastSuccessAt)} · <span className={f.text}>{f.label}</span>
    </p>
  );
}

function Icon({ path, fill }: { path: string; fill: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" aria-hidden>
      <path d={path} fill={fill} stroke={ICON_OUTLINE} strokeWidth={2} strokeLinejoin="round" paintOrder="stroke" />
    </svg>
  );
}

const NOTE = "text-[10px] text-muted";

function Link({ href, children }: { href: string; children: string }) {
  return (
    <a className="text-accent hover:underline" href={href} target="_blank" rel="noopener">
      {children}
    </a>
  );
}

/** "Loading…", why there is nothing, or the given line. */
function regionalStatus(state: LoadState<unknown>, line: () => React.ReactNode) {
  if (dataOf(state) !== undefined) return <p className={`tabular ${NOTE}`}>{line()}</p>;
  if (state.status === "error" || state.status === "unavailable") return <p className="text-[10px] text-bad">Could not load: {state.message}</p>;
  return <p className={NOTE}>Loading…</p>;
}

/** RainViewer's Universal Blue scale, weak to strong echoes. */
const RADAR_COLOURS = "#cfc9b8, #88d0ea, #00a2dd, #005588, #ffe600, #ff9500, #d40000";

function RegionalEntries() {
  const visibility = useUi((s) => s.visibility);
  const { radar, grid, flights, fires, dengue } = useRegional((s) => s.data);
  const replayAt = useReplayTime();
  const at = replayAt ?? new Date();
  const g = dataOf(grid);
  const t = g && gridTime(g, at);
  const here = t && sampleField(g, fieldAt(g.pressure, t), SG_CENTER[0], SG_CENTER[1]);
  const liveOnly = <p className={NOTE}>Live only: not part of the replay.</p>;
  return (
    <>
      {visibility.radar && (
        <Entry
          title="Weather radar"
          status={regionalStatus(radar, () => {
            const f = radarAt(dataOf(radar), at);
            return f ? `Scanned ${sgt(new Date(f.time).toISOString())}` : replayAt ? "Radar covers the last 2 hours only" : "No recent scan";
          })}
        >
          <div className="h-2 rounded-sm" style={{ background: `linear-gradient(to right, ${RADAR_COLOURS})` }} aria-hidden />
          <p className={`mt-0.5 flex justify-between ${NOTE}`}><span>weak</span><span>strong echo</span></p>
          <p className={NOTE}>Weather data by <Link href="https://www.rainviewer.com/">RainViewer</Link></p>
        </Entry>
      )}
      {visibility.pressure && (
        <Entry
          title="Sea-level pressure, every 0.5 hPa"
          status={regionalStatus(grid, () => (here ? `${here.toFixed(1)} hPa at Singapore · for ${sgt(at.toISOString())}` : "No forecast for this moment"))}
        >
          <p className={NOTE}>ECMWF model, not measured. <Link href="https://open-meteo.com/">Open-Meteo.com</Link>, CC BY 4.0</p>
        </Entry>
      )}
      {visibility.flights && (
        <Entry
          title="Flights"
          status={replayAt ? liveOnly : regionalStatus(flights, () => {
            const f = dataOf(flights)!;
            return `${f.aircraft.filter((a) => !a.onGround).length} in the air · ${sgt(f.fetchedAt)}`;
          })}
        >
          <p className={NOTE}>
            Positions every 30 s, carried forward in between. Aircraft on the ground show from zoom 12. Data:{" "}
            <Link href="https://adsb.lol/">adsb.lol</Link> (ODbL)
          </p>
        </Entry>
      )}
      {visibility["fire-hotspots"] && (
        <Entry title="Fire hotspots, last 24 h" status={regionalStatus(fires, () => `${dataOf(fires)!.hotspots.length} seen by satellite · ${sgt(dataOf(fires)!.fetchedAt)}`)}>
          <p className={`flex items-center gap-1 ${NOTE}`}><Icon path={FLAME_PATH} fill={FIRE_ORANGE} /> heat source; not always a fire</p>
          <p className={NOTE}><Link href="https://firms.modaps.eosdis.nasa.gov/">NASA FIRMS</Link></p>
        </Entry>
      )}
      {visibility.dengue && (
        <Entry
          title="Dengue clusters"
          status={replayAt ? liveOnly : regionalStatus(dengue, () => {
            const c = dataOf(dengue)!.clusters;
            return `${c.length} clusters · ${c.reduce((n, x) => n + x.cases, 0)} cases`;
          })}
        >
          <p className={`flex items-center gap-1 ${NOTE}`}><span className="inline-block h-2 w-2 shrink-0 border border-live bg-live/40" aria-hidden /> stronger fill = more cases</p>
        </Entry>
      )}
    </>
  );
}

const REGIONAL = ["radar", "pressure", "flights", "fire-hotspots", "dengue"];

/** Legend for the data layers that are switched on. Hidden when none are. */
export function MapLegend() {
  const visibility = useUi((s) => s.visibility);
  const theme = useTheme((s) => s.theme);
  const latest = useLatest();
  const floods = useFloods();
  const activeFloods = "data" in floods ? floods.data?.length : undefined;
  const m = (id: MetricId) => latest[id];

  const entries = [
    visibility.temperature && (
      <Entry key="t" title="Air temperature (°C)" state={m("air_temperature")}>
        <Ramp stops={TEMPERATURE_RAMP[theme]} unit="°C" />
      </Entry>
    ),
    visibility.rainfall && (
      <Entry key="r" title="Rainfall, 5-min total (mm)" state={m("rainfall_5min")}>
        <Ramp stops={RAIN_RAMP[theme]} unit="mm" />
        <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted">
          <span className="inline-block h-2 w-2 rounded-full border border-faint bg-surface" aria-hidden /> ring = 0 mm (dry)
        </p>
      </Entry>
    ),
    visibility.humidity && <Entry key="h" title="Relative humidity (%)" state={m("relative_humidity")} />,
    visibility["dew-point"] && (
      <Entry key="d" title="Dew point (°C)" state={m("relative_humidity")}>
        <p className="text-[10px] text-muted">Calculated from each station's temperature and humidity.</p>
      </Entry>
    ),
    visibility.wind && (
      <Entry key="w" title="Wind (10-min mean, m/s)" state={m("wind_speed")}>
        <p className="text-[10px] text-muted">
          Arrows move where the wind blows. Numbers are NEA stations; moving arrows follow them nearby and the ECMWF forecast
          (<Link href="https://open-meteo.com/">Open-Meteo.com</Link>, CC BY 4.0) further out.
        </p>
      </Entry>
    ),
    visibility.lightning && (
      <Entry key="l" title={`Lightning, last ${LIGHTNING_WINDOW_MINUTES} min`} status={<LightningStatus />}>
        <p className="flex items-start gap-1 text-[10px] text-muted">
          <Icon path={BOLT_PATH} fill={LIGHTNING_YELLOW} />
          strike, fading with age; includes Johor and Riau
        </p>
      </Entry>
    ),
    visibility.wbgt && (
      <Entry key="b" title="Heat stress (WBGT, °C)" state={m("wbgt")}>
        <ul className="space-y-0.5 text-[10px] text-muted">
          {([["bg-ok", "Low, below 31"], ["bg-warn", "Moderate, 31 to 32.9"], ["bg-bad", "High, 33 and above"]] as const).map(([dot, text]) => (
            <li key={text} className="flex items-center gap-1">
              <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden /> {text}
            </li>
          ))}
        </ul>
      </Entry>
    ),
    visibility.psi && (
      <Entry key="p" title="PSI (24-hour), by region" state={m("psi_24h")}>
        <p className="text-[10px] text-muted">Text marks the region, not a sensor.</p>
      </Entry>
    ),
    visibility.pm25 && <Entry key="q" title="PM2.5 (1-hour, µg/m³), by region" state={m("pm25_1h")} />,
    visibility["flood-alerts"] && Boolean(activeFloods) && (
      <Entry key="f" title="Flood alerts" status={<p className="text-[10px] text-muted">{activeFloods} active, from PUB</p>}>
        <p className="flex items-center gap-1 text-[10px] text-muted">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-bad" aria-hidden /> alert location, not the flooded area
        </p>
      </Entry>
    ),
    REGIONAL.some((id) => visibility[id]) && <RegionalEntries key="regional" />,
  ].filter(Boolean);

  if (entries.length === 0) return null;
  return (
    <aside
      aria-label="Map legend"
      className="absolute bottom-14 right-3 z-10 hidden max-h-[45%] w-52 overflow-y-auto rounded-md border border-line bg-surface/95 p-2.5  sm:block"
    >
      <ul className="divide-y divide-line">{entries}</ul>
      <p className="mt-1.5 text-[10px] leading-snug text-muted">data.gov.sg (NEA, PUB), Singapore Open Data Licence</p>
    </aside>
  );
}
