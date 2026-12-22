import { LAYER_CATEGORIES, METRICS, bandOf, layersInCategory, type MapLayerDefinition } from "@sg-observatory/shared";
import { useUi } from "../stores/ui";
import { useFloods, useLatest, useLightning, useReplayTime } from "../data/useView";
import { dataOf, radarAt, useRegional } from "../stores/regional";
import { LEVEL_TEXT, formatValue, sgt } from "../data/format";

/** Which /api/v1 metric feeds a data layer, for the status line under its name. */
const LAYER_METRIC = {
  temperature: "air_temperature",
  rainfall: "rainfall_5min",
  humidity: "relative_humidity",
  "dew-point": "relative_humidity",
  wind: "wind_speed",
  wbgt: "wbgt",
  uv: "uv_index",
  psi: "psi_24h",
  pm25: "pm25_1h",
} as const;

function DataStatus({ layerId }: { layerId: string }) {
  const metric = LAYER_METRIC[layerId as keyof typeof LAYER_METRIC];
  const latest = useLatest();
  const lightning = useLightning();
  const floods = useFloods();
  const state = metric ? latest[metric] : layerId === "flood-alerts" ? floods : lightning;
  if (state.status === "unavailable") return <span className="block text-[11px] text-muted">No data yet</span>;
  if (state.status === "error" && !state.data) return <span className="block text-[11px] text-bad">Could not load</span>;
  const d = "data" in state ? state.data : undefined;
  if (!d) return null;
  if (Array.isArray(d)) return <span className={`block text-[11px] ${d.length > 0 ? "text-bad" : "text-muted"}`}>{d.length > 0 ? `${d.length} active` : "None active"}</span>;
  if ("strikes" in d) return <span className="tabular block text-[11px] text-muted">{d.strikes.length} strikes</span>;
  const live = d.readings.filter((r) => r.freshness !== "unavailable").length;
  return (
    <span className="tabular block text-[11px] text-muted">
      {live > 0 ? `${METRICS[d.metric].scope === "national" ? "National" : `${live} ${METRICS[d.metric].scope}s`} · ${sgt(d.observedAt)}` : "No recent readings"}
    </span>
  );
}

const REGIONAL_KEY = { radar: "radar", pressure: "grid", flights: "flights", "fire-hotspots": "fires", dengue: "dengue" } as const;

/** Regional sources load only while their layer is on, so there is nothing to say before that. */
function RegionalStatus({ layerId }: { layerId: string }) {
  const data = useRegional((s) => s.data);
  const replayAt = useReplayTime();
  const on = useUi((s) => s.visibility[layerId] ?? false);
  const state = data[REGIONAL_KEY[layerId as keyof typeof REGIONAL_KEY]];
  if (!on) return null;
  const line = (text: string) => <span className="tabular block text-[11px] text-muted">{text}</span>;
  if (dataOf<unknown>(state) === undefined) {
    return state.status === "idle" ? line("Loading…") : <span className="block text-[11px] text-bad">Could not load</span>;
  }
  if (layerId === "radar") {
    const f = radarAt(dataOf(data.radar), replayAt ?? new Date());
    return line(f ? sgt(new Date(f.time).toISOString()) : "No scan for this time");
  }
  if (layerId === "pressure") return line("Forecast model");
  if (layerId === "fire-hotspots") return line(`${dataOf(data.fires)!.hotspots.length} in 24 h`);
  if (replayAt) return line("Live only");
  if (layerId === "flights") return line(`${dataOf(data.flights)!.aircraft.length} aircraft · ${sgt(dataOf(data.flights)!.fetchedAt)}`);
  return line(`${dataOf(data.dengue)!.clusters.length} clusters`);
}

/** A single national value: shown here and in the overview, never on the map. */
function PanelValueRow({ layer }: { layer: MapLayerDefinition }) {
  const metric = LAYER_METRIC[layer.id as keyof typeof LAYER_METRIC];
  const state = useLatest()[metric];
  const r = "data" in state ? state.data?.readings.find((x) => x.freshness !== "unavailable") : undefined;
  const band = r && bandOf(metric, r.value);
  return (
    <li className="flex items-center justify-between gap-3 px-2 py-1.5 text-[13px]" title={layer.attribution}>
      <span>
        {layer.label}
        <DataStatus layerId={layer.id} />
      </span>
      {r && band && (
        <span className="text-right">
          <span className="tabular">{formatValue(metric, r.value)}</span> <span className={LEVEL_TEXT[band.level]}>{band.label}</span>
        </span>
      )}
    </li>
  );
}

function LayerRow({ layer }: { layer: MapLayerDefinition }) {
  const on = useUi((s) => s.visibility[layer.id] ?? false);
  const toggle = useUi((s) => s.toggleLayer);
  const pending = layer.status === "pending";

  return (
    <li>
      <label
        className={`relative flex items-center justify-between gap-3 rounded px-2 py-1.5 text-[13px] ${pending ? "cursor-not-allowed text-muted" : "cursor-pointer hover:bg-raised"}`}
        title={pending ? "Nothing is shown until real data is available." : layer.attribution}
      >
        <span className="min-w-0">
          <span className="block truncate">{layer.label}</span>
          {pending && <span className="block text-[11px]">{layer.note ?? `Not connected yet · phase ${layer.phase}`}</span>}
          {!pending && layer.source === "api" && <DataStatus layerId={layer.id} />}
          {!pending && layer.source === "regional" && <RegionalStatus layerId={layer.id} />}
        </span>
        <input
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={on}
          disabled={pending}
          onChange={() => toggle(layer.id)}
        />
        <span
          aria-hidden
          className={`relative h-[18px] w-8 shrink-0 rounded-full border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-accent ${on ? "border-cyan bg-cyan" : "border-line-strong bg-transparent"} ${pending ? "opacity-50" : ""}`}
        >
          <span className={`absolute top-0.5 h-3 w-3 rounded-full transition-[left] ${on ? "left-4 bg-on-accent" : "left-0.5 bg-muted"}`} />
        </span>
      </label>
    </li>
  );
}

export function LayerPanel() {
  const setCategory = useUi((s) => s.setCategory);
  const visibility = useUi((s) => s.visibility);

  return (
    <nav aria-label="Map layers" className="flex flex-col gap-4 p-3">
      {LAYER_CATEGORIES.map((cat) => {
        const layers = layersInCategory(cat.id);
        const available = layers.filter((l) => l.status === "available");
        const allOn = available.length > 0 && available.every((l) => visibility[l.id]);
        return (
          <section key={cat.id}>
            <div className="mb-1 flex items-center justify-between px-2">
              <h2 className="label text-muted">{cat.label}</h2>
              {available.length > 0 && (
                <button className="text-[11px] text-accent hover:underline" onClick={() => setCategory(cat.id, !allOn)}>
                  {allOn ? "Hide all" : "Show all"}
                </button>
              )}
            </div>
            <ul>
              {layers.map((layer) => (layer.status === "panel" ? <PanelValueRow key={layer.id} layer={layer} /> : <LayerRow key={layer.id} layer={layer} />))}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
