import { useUi } from "../stores/ui";

const HEALTH = {
  loading: { label: "Map loading", dot: "bg-muted" },
  ok: { label: "Map tiles OK", dot: "bg-ok" },
  degraded: { label: "Map tiles degraded", dot: "bg-warn" },
} as const;

export function StatusBar() {
  const health = HEALTH[useUi((s) => s.tileHealth)];
  const fps = useUi((s) => s.renderFps);
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line bg-bg px-3 text-[11px] text-muted md:px-4">
      <span className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-full ${health.dot}`} aria-hidden />
        {health.label}
      </span>
      <span className="tabular hidden sm:inline" title="Map frames rendered in the last second. The map renders on demand, so this is 0 when it is still.">
        {fps} fps
      </span>
      <span className="ml-auto">
        Built by{" "}
        <a className="text-accent hover:underline" href="https://thebooleanjulian.dev">
          TheBooleanJulian
        </a>
      </span>
    </footer>
  );
}
