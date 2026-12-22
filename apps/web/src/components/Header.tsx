import { useEffect, useState } from "react";
import { useUi } from "../stores/ui";
import { newestSuccess, useData } from "../stores/data";
import { ago, sgt } from "../data/format";

const sgTime = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

const HEALTH = {
  loading: { label: "Map loading", dot: "bg-muted" },
  ok: { label: "Map tiles OK", dot: "bg-ok" },
  degraded: { label: "Map tiles degraded", dot: "bg-warn" },
} as const;

export function Header() {
  const now = useClock();
  const tileHealth = useUi((s) => s.tileHealth);
  const { leftOpen, rightOpen, setLeftOpen, setRightOpen } = useUi();
  const health = HEALTH[tileHealth];
  const sources = useData((s) => s.sources);
  const lastRun = newestSuccess("data" in sources ? sources.data : undefined);

  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-surface px-3 md:px-4">
      <button
        className="hidden rounded p-1 text-muted hover:bg-bg hover:text-ink md:block"
        onClick={() => setLeftOpen(!leftOpen)}
        aria-label={leftOpen ? "Collapse layer panel" : "Expand layer panel"}
        aria-pressed={leftOpen}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
      </button>

      <div className="flex items-center gap-2">
        <img src="/favicon.svg" alt="" className="h-6 w-6" />
        <div className="leading-tight">
          <h1 className="text-sm font-semibold tracking-tight">SG Observatory</h1>
          <p className="hidden text-[11px] text-muted sm:block">Singapore Environmental Intelligence</p>
        </div>
      </div>

      <div className="ml-auto flex items-center gap-4 text-xs text-muted">
        <span className="hidden lg:inline">
          Last data refresh:{" "}
          <span className="tabular text-ink" title={lastRun ? `${ago(lastRun, now)} (newest successful ingestion)` : undefined}>
            {lastRun ? `${sgt(lastRun, now)} SGT` : "none yet"}
          </span>
        </span>
        <span className="flex items-center gap-1.5" title={health.label}>
          <span className={`h-2 w-2 rounded-full ${health.dot}`} aria-hidden />
          <span className="hidden sm:inline">{health.label}</span>
        </span>
        <time className="tabular text-ink" dateTime={now.toISOString()} title="Singapore time (SGT, UTC+8)">
          {sgTime.format(now)} SGT
        </time>
      </div>

      <button
        className="hidden rounded p-1 text-muted hover:bg-bg hover:text-ink md:block"
        onClick={() => setRightOpen(!rightOpen)}
        aria-label={rightOpen ? "Collapse information panel" : "Expand information panel"}
        aria-pressed={rightOpen}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
      </button>
    </header>
  );
}
