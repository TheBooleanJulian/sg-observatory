import { useEffect, useMemo, useRef, useState } from "react";
import { METRICS, lastAt, type HistoryResponse, type MetricId } from "@sg-observatory/shared";
import { getJson } from "../stores/data";
import { useReplay } from "../stores/replay";
import { useReplayTime } from "../data/useView";
import { formatValue, sgt } from "../data/format";

const W = 288;
const H = 112;
const PAD = { left: 30, right: 6, top: 8, bottom: 16 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

type Point = [number, number];

/** Splits a series where readings are missing, so a gap in the data is a gap in the line. */
export function segments(points: Point[], maxGap: number): Point[][] {
  const out: Point[][] = [];
  for (const p of points) {
    const run = out[out.length - 1];
    if (run && p[0] - run[run.length - 1]![0] <= maxGap) run.push(p);
    else out.push([p]);
  }
  return out;
}

/** Axis limits on round numbers. Rainfall and the indices start at zero; the others frame their own range. */
export function yDomain(values: number[], fromZero: boolean): [number, number] {
  const hi = Math.max(...values);
  const lo = fromZero ? 0 : Math.min(...values);
  const step = hi - lo > 20 ? 10 : hi - lo > 8 ? 5 : hi - lo > 2 ? 2 : 1;
  const top = Math.ceil(hi / step) * step;
  const bottom = Math.floor(lo / step) * step;
  return [bottom, top === bottom ? bottom + step : top];
}

/** One metric at one station or region, over the replay range or the last 24 h. */
export function HistoryChart({ seriesId, metric }: { seriesId: string; metric: MetricId }) {
  const hours = useReplay((s) => s.hours) ?? 24;
  const replayAt = useReplayTime();
  const [state, setState] = useState<{ key: string; data?: HistoryResponse; error?: string }>({ key: "" });
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const key = `${metric}/${seriesId}/${hours}`;
  const def = METRICS[metric];
  const bars = metric === "rainfall_5min";

  useEffect(() => {
    let stale = false;
    setHover(null);
    void getJson<HistoryResponse>(`/api/v1/history?metric=${metric}&hours=${hours}&series=${encodeURIComponent(seriesId)}`).then((r) => {
      if (!stale) setState(r.ok ? { key, data: r.data } : { key, error: r.message });
    });
    return () => {
      stale = true;
    };
  }, [key, metric, hours, seriesId]);

  const span = hours * 60;
  const points = state.data?.series[0]?.points ?? [];
  const plot = useMemo(() => {
    if (points.length === 0) return null;
    const [lo, hi] = yDomain(points.map((p) => p[1]), bars || def.scope !== "station");
    const x = (m: number) => PAD.left + (m / span) * PLOT_W;
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * PLOT_H;
    return { lo, hi, x, y };
  }, [points, span, bars, def.scope]);

  if (state.error) return <p className="mt-2 text-xs text-bad">Could not load history: {state.error}</p>;
  if (!state.data) return <p className="mt-2 text-xs text-muted" style={{ minHeight: H }}>Loading history</p>;
  if (!plot) return <p className="mt-2 text-xs text-muted">No stored readings in the last {hours} h.</p>;

  const { lo, hi, x, y } = plot;
  const from = Date.parse(state.data.from);
  const timeOf = (m: number) => sgt(new Date(from + m * 60_000).toISOString());
  const values = points.map((p) => p[1]);
  const active = hover === null ? null : points[hover];
  const gap = Math.max(30, (def.cadenceSeconds / 60) * 2);
  const cursor = replayAt ? (replayAt.getTime() - from) / 60_000 : null;

  const nearest = (clientX: number) => {
    const box = svg.current!.getBoundingClientRect();
    const m = (((clientX - box.left) / box.width) * W - PAD.left) * (span / PLOT_W);
    const i = Math.max(0, lastAt(points, m));
    return points[i + 1] && points[i + 1]![0] - m < m - points[i]![0] ? i + 1 : i;
  };
  const move = (delta: number) => setHover((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length - 1) + delta)));

  return (
    <figure className={`mt-2 ${state.key === key ? "" : "opacity-50"}`}>
      <figcaption className="flex h-5 items-baseline justify-between text-xs text-muted">
        {active ? (
          <>
            <span className="tabular text-ink">{formatValue(metric, active[1])}</span>
            <span className="tabular">{timeOf(active[0])}</span>
          </>
        ) : (
          <span>
            Last {hours} h: <span className="tabular text-ink">{formatValue(metric, Math.min(...values))}</span> to{" "}
            <span className="tabular text-ink">{formatValue(metric, Math.max(...values))}</span>
          </span>
        )}
      </figcaption>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-pan-y"
        role="img"
        tabIndex={0}
        aria-label={`${def.label}, last ${hours} hours: ${formatValue(metric, Math.min(...values))} to ${formatValue(metric, Math.max(...values))}. Use the arrow keys to read values.`}
        onPointerMove={(e) => setHover(nearest(e.clientX))}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          move(e.key === "ArrowLeft" ? -1 : 1);
        }}
      >
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            <text x={PAD.left - 5} y={y(v) + 3} textAnchor="end" className="fill-muted" style={{ font: "9px var(--font-mono)" }}>
              {Number(v.toFixed(1))}
            </text>
          </g>
        ))}
        {[0, 0.5, 1].map((f) => (
          <text key={f} x={PAD.left + f * PLOT_W} y={H - 3} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"} className="fill-muted" style={{ font: "9px var(--font-mono)" }}>
            {timeOf(f * span)}
          </text>
        ))}
        {cursor !== null && <line x1={x(cursor)} x2={x(cursor)} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="var(--magenta-ink)" />}
        {bars
          ? points.filter((p) => p[1] > 0).map((p) => <line key={p[0]} x1={x(p[0])} x2={x(p[0])} y1={y(0)} y2={y(p[1])} stroke="var(--cyan-ink)" strokeWidth={2} />)
          : segments(points, gap).map((run) =>
              run.length === 1 ? (
                <circle key={run[0]![0]} cx={x(run[0]![0])} cy={y(run[0]![1])} r={1.5} fill="var(--cyan-ink)" />
              ) : (
                <polyline key={run[0]![0]} points={run.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ")} fill="none" stroke="var(--cyan-ink)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              ),
            )}
        {active && (
          <g pointerEvents="none">
            <line x1={x(active[0])} x2={x(active[0])} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="var(--line-strong)" />
            <circle cx={x(active[0])} cy={y(active[1])} r={4} fill="var(--cyan-ink)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
      </svg>
    </figure>
  );
}
