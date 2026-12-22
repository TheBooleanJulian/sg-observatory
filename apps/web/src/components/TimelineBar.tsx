import { useEffect } from "react";
import { useData } from "../stores/data";
import { FRAME_MS, REPLAY_HOURS, useReplay } from "../stores/replay";
import { sgtFull } from "../data/format";

const STREAM = {
  live: { label: "Live", title: "Receiving live updates", cls: "bg-live-soft text-live", dot: "bg-live" },
  connecting: { label: "Connecting", title: "Connecting to live updates; data still refreshes every 5 minutes", cls: "bg-raised text-muted", dot: "bg-muted" },
  offline: { label: "Not live", title: "Live updates unavailable; data refreshes every 5 minutes", cls: "bg-raised text-muted", dot: "bg-muted" },
} as const;

/** Live, or a replay of the stored readings (up to 72 h). */
export function TimelineBar() {
  const stream = STREAM[useData((s) => s.stream)];
  const { hours, loading, error, from, to, playing, view, start, seek, setPlaying, step, goLive } = useReplay();

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(step, FRAME_MS);
    return () => window.clearInterval(t);
  }, [playing, step]);

  return (
    <section aria-label="Timeline" className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line bg-surface px-3 py-1.5 text-xs md:px-4">
      {hours === null ? (
        <span className={`label flex h-8 items-center gap-1.5 rounded-full px-3 ${stream.cls}`} title={stream.title}>
          <span className={`h-1.5 w-1.5 rounded-full ${stream.dot}`} aria-hidden />
          {stream.label}
        </span>
      ) : (
        <button className="control label h-8 px-3" onClick={goLive}>
          Go live
        </button>
      )}

      <div role="group" aria-label="Replay range" className="flex overflow-hidden rounded-md border border-line-strong">
        {REPLAY_HOURS.map((h) => (
          <button
            key={h}
            className={`tabular h-[30px] border-l border-line-strong px-2.5 first:border-l-0 ${hours === h ? "bg-cyan text-on-accent" : "text-ink hover:bg-raised"}`}
            aria-pressed={hours === h}
            onClick={() => void start(h)}
          >
            {h} h
          </button>
        ))}
      </div>

      {hours === null && <span className="hidden text-muted sm:inline">Pick a range to replay stored readings.</span>}
      {loading && <span className="text-muted" role="status">Loading {hours} h of readings</span>}
      {error && <span className="text-bad" role="alert">Could not load history: {error}. Try again.</span>}

      {view && (
        <div className="order-last flex w-full min-w-0 items-center gap-3 sm:order-none sm:w-auto sm:flex-1">
          <button className="control flex h-8 w-8 shrink-0 items-center justify-center" onClick={() => setPlaying(!playing)} aria-label={playing ? "Pause replay" : "Play replay"}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
              {playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2 1l9 5-9 5z" />}
            </svg>
          </button>
          <input
            type="range"
            className="min-w-0 flex-1 accent-accent"
            min={from}
            max={to}
            step={60_000}
            value={view.at.getTime()}
            aria-label="Replay time"
            aria-valuetext={`${sgtFull(view.at)} SGT`}
            onChange={(e) => {
              setPlaying(false);
              seek(Number(e.target.value));
            }}
          />
          <time className="tabular shrink-0 text-ink" dateTime={view.at.toISOString()}>
            {sgtFull(view.at)}
          </time>
        </div>
      )}
    </section>
  );
}
