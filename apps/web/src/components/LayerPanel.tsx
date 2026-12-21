import { LAYER_CATEGORIES, layersInCategory, type MapLayerDefinition } from "@sg-observatory/shared";
import { useUi } from "../stores/ui";

function LayerRow({ layer }: { layer: MapLayerDefinition }) {
  const on = useUi((s) => s.visibility[layer.id] ?? false);
  const toggle = useUi((s) => s.toggleLayer);
  const pending = layer.status === "pending";

  return (
    <li>
      <label
        className={`relative flex items-center justify-between gap-3 rounded px-2 py-1.5 text-[13px] ${pending ? "cursor-not-allowed text-muted" : "cursor-pointer hover:bg-bg"}`}
        title={pending ? `Connector arrives in phase ${layer.phase}. Nothing is shown until real data is available.` : layer.attribution}
      >
        <span className="min-w-0">
          <span className="block truncate">{layer.label}</span>
          {pending && <span className="block text-[11px]">Not connected yet · phase {layer.phase}</span>}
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
          className={`relative h-4 w-7 shrink-0 rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-accent ${on ? "bg-accent" : "bg-line"} ${pending ? "opacity-50" : ""}`}
        >
          <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-[left] ${on ? "left-3.5" : "left-0.5"}`} />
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
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{cat.label}</h2>
              {available.length > 0 && (
                <button className="text-[11px] text-accent hover:underline" onClick={() => setCategory(cat.id, !allOn)}>
                  {allOn ? "Hide all" : "Show all"}
                </button>
              )}
            </div>
            <ul>
              {layers.map((layer) => (
                <LayerRow key={layer.id} layer={layer} />
              ))}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
