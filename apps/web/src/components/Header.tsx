import { useEffect, useState } from "react";
import { useUi } from "../stores/ui";
import { useTheme } from "../stores/theme";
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

const ICON = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8 } as const;
const iconButton = "h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-accent";

export function Header() {
  const now = useClock();
  const { leftOpen, rightOpen, setLeftOpen, setRightOpen } = useUi();
  const { theme, toggle } = useTheme();
  const sources = useData((s) => s.sources);
  const lastRun = newestSuccess("data" in sources ? sources.data : undefined);
  const other = theme === "dark" ? "light" : "dark";

  return (
    <header className="relative flex h-12 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 md:px-4">
      <button
        className={`${iconButton} hidden md:flex`}
        onClick={() => setLeftOpen(!leftOpen)}
        aria-label={leftOpen ? "Collapse layer panel" : "Expand layer panel"}
        aria-pressed={leftOpen}
      >
        <svg {...ICON}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
      </button>

      <a className="shrink-0" href="https://thebooleanjulian.dev" title="TheBooleanJulian">
        <img src="/favicon.svg" alt="TheBooleanJulian" className="h-8 w-8 rounded-md" />
      </a>
      <div className="min-w-0">
        <h1 className="title truncate text-[15px] uppercase leading-5 tracking-wide">SG Observatory</h1>
        <p className="hidden text-[11px] leading-4 text-muted sm:block">Singapore Environmental Intelligence</p>
      </div>

      <div className="ml-auto flex items-center gap-4 text-xs text-muted">
        <span className="hidden lg:inline">
          Last data refresh{" "}
          <span className="tabular text-ink" title={lastRun ? `${ago(lastRun, now)} (newest successful ingestion)` : undefined}>
            {lastRun ? `${sgt(lastRun, now)} SGT` : "none yet"}
          </span>
        </span>
        <time className="tabular whitespace-nowrap text-ink" dateTime={now.toISOString()} title="Singapore time (SGT, UTC+8)">
          <span className="hidden sm:inline">{sgTime.format(now)} </span>
          <span className="sm:hidden">{sgt(now.toISOString(), now)} </span>SGT
        </time>
      </div>

      <button className={`${iconButton} flex`} onClick={toggle} aria-label={`Switch to ${other} theme`} title={`Switch to ${other} theme`}>
        {theme === "dark" ? (
          <svg {...ICON}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5" /></svg>
        ) : (
          <svg {...ICON}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" /></svg>
        )}
      </button>
      <button
        className={`${iconButton} hidden md:flex`}
        onClick={() => setRightOpen(!rightOpen)}
        aria-label={rightOpen ? "Collapse information panel" : "Expand information panel"}
        aria-pressed={rightOpen}
      >
        <svg {...ICON}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
      </button>
      <span className="signal absolute inset-x-0 -bottom-px h-px" aria-hidden />
    </header>
  );
}
