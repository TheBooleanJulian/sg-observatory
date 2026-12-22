import { useData } from "../stores/data";

const STREAM = {
  live: { label: "Live", title: "Receiving live updates", cls: "bg-live-soft text-live", dot: "bg-live" },
  connecting: { label: "Connecting", title: "Connecting to live updates; data still refreshes every 5 minutes", cls: "bg-bg text-muted", dot: "bg-muted" },
  offline: { label: "Not live", title: "Live updates unavailable; data refreshes every 5 minutes", cls: "bg-bg text-muted", dot: "bg-muted" },
} as const;

/**
 * Bottom timeline. Phase 1 has only the live state: historical ranges need stored
 * observations (phase 4), and replay must read them rather than animate current values.
 */
export function TimelineBar() {
  const stream = STREAM[useData((s) => s.stream)];
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-t border-line bg-surface px-3 text-xs md:px-4">
      <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${stream.cls}`} title={stream.title}>
        <span className={`h-1.5 w-1.5 rounded-full ${stream.dot}`} aria-hidden />
        {stream.label}
      </span>
      <div role="group" aria-label="Time range" className="flex overflow-hidden rounded-md border border-line-strong">
        {["1h", "6h", "24h", "Custom"].map((r) => (
          <button key={r} disabled className="border-l border-line px-2.5 py-1 text-muted first:border-l-0 disabled:cursor-not-allowed" title="History playback (the last 72 h) arrives in phase 4.">
            {r}
          </button>
        ))}
      </div>
      <span className="hidden text-muted sm:inline">History playback (the last 72 h) arrives in phase 4.</span>
    </div>
  );
}
