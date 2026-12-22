import type { MetricId } from "@sg-observatory/shared";
import { useData, LIGHTNING_WINDOW_MINUTES, type LoadState } from "../../stores/data";
import { useFloods, useLatest, useLightning, useReplayTime } from "../../data/useView";
import { useUi } from "../../stores/ui";
import { useTheme } from "../../stores/theme";
import { FRESHNESS, sgt } from "../../data/format";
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
    visibility.wind && (
      <Entry key="w" title="Wind (10-min mean, m/s)" state={m("wind_speed")}>
        <p className="text-[10px] text-muted">Arrow points where the wind blows to; size grows with speed.</p>
      </Entry>
    ),
    visibility.lightning && (
      <Entry key="l" title={`Lightning, last ${LIGHTNING_WINDOW_MINUTES} min`} status={<LightningStatus />}>
        <p className="flex items-center gap-1 text-[10px] text-muted">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-live" aria-hidden />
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
  ].filter(Boolean);

  if (entries.length === 0) return null;
  return (
    <aside
      aria-label="Map legend"
      className="absolute bottom-8 right-3 z-10 hidden max-h-[45%] w-52 overflow-y-auto rounded-md border border-line bg-surface/95 p-2.5  sm:block"
    >
      <ul className="divide-y divide-line">{entries}</ul>
      <p className="mt-1.5 text-[10px] leading-snug text-muted">data.gov.sg (NEA, PUB), Singapore Open Data Licence</p>
    </aside>
  );
}
