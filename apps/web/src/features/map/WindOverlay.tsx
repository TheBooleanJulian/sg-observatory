import { useEffect, useMemo, useRef } from "react";
import type { Map as MlMap } from "maplibre-gl";
import { REGION_BOUNDS, fieldAt, gridTime, sampleField, stationWinds, windAt } from "@sg-observatory/shared";
import { useLatest, useReplayTime } from "../../data/useView";
import { dataOf, useRegional } from "../../stores/regional";
import { useTheme } from "../../stores/theme";
import { mapPalette } from "../../styles/palette";

/** Screen speed: every arrow moves a little so calm areas read as calm, not frozen. Pixels per second. */
const speedPx = (ms: number) => 8 + 9 * ms;
const lengthPx = (ms: number) => Math.min(34, 8 + 3.2 * ms);
const LIFE_S = 5;
const FADE_S = 0.8;
/** Below this the direction means nothing. */
const CALM_MS = 0.2;

interface Particle {
  lon: number;
  lat: number;
  age: number;
  life: number;
}

/**
 * Moving wind arrows, drawn on a canvas over the map. They follow the station measurements near Singapore and the
 * model elsewhere (windAt in shared). Positions are geographic, so they stay put while the camera moves.
 */
export function WindOverlay({ map }: { map: MlMap }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useLatest();
  const grid = dataOf(useRegional((s) => s.data.grid));
  const replayAt = useReplayTime();
  const theme = useTheme((s) => s.theme);

  const field = useMemo(() => {
    const stations = stationWinds(dataOf(latest.wind_speed), dataOf(latest.wind_direction));
    const t = grid && gridTime(grid, replayAt ?? new Date());
    const uv = t && { u: fieldAt(grid.u, t), v: fieldAt(grid.v, t) };
    const model = uv
      ? (lon: number, lat: number) => {
          const u = sampleField(grid!, uv.u, lon, lat);
          const v = sampleField(grid!, uv.v, lon, lat);
          return u === null || v === null ? null : { u, v };
        }
      : null;
    return (lon: number, lat: number) => windAt(stations, model, lon, lat);
  }, [latest.wind_speed, latest.wind_direction, grid, replayAt]);

  // The loop reads the field through a ref, so new readings bend the flow instead of restarting it.
  const current = useRef(field);
  current.current = field;
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ink = mapPalette(theme).text;
    const outline = mapPalette(theme).halo;
    let particles: Particle[] = [];
    let [width, height] = [0, 0];

    const spawn = (): Particle => {
      const p = map.unproject([Math.random() * width, Math.random() * height]);
      const life = LIFE_S * (0.6 + 0.8 * Math.random());
      return { lon: p.lng, lat: p.lat, age: 0, life };
    };
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = el.clientWidth;
      height = el.clientHeight;
      el.width = Math.round(width * dpr);
      el.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(650, Math.round((width * height) / 1700));
      particles = Array.from({ length: count }, () => {
        const p = spawn();
        return { ...p, age: reduced ? p.life / 2 : Math.random() * p.life };
      });
    };

    const draw = (dt: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const degPerPx = 360 / (512 * 2 ** map.getZoom());
      const [[w, s], [e, n]] = REGION_BOUNDS;
      for (let k = 0; k < particles.length; k++) {
        let p = particles[k]!;
        p.age += dt;
        const at = map.project([p.lon, p.lat]);
        const outside = at.x < -20 || at.y < -20 || at.x > width + 20 || at.y > height + 20 || p.lon < w || p.lon > e || p.lat < s || p.lat > n;
        if (!reduced && (p.age > p.life || outside)) {
          p = particles[k] = spawn();
          continue;
        }
        const wind = current.current(p.lon, p.lat);
        const speed = wind ? Math.hypot(wind.u, wind.v) : 0;
        if (!wind || speed < CALM_MS) continue;
        const [ux, uy] = [wind.u / speed, wind.v / speed];
        p.lon += ux * speedPx(speed) * degPerPx * dt;
        p.lat += uy * speedPx(speed) * degPerPx * dt;
        const len = lengthPx(speed) * degPerPx;
        const tip = map.project([p.lon, p.lat]);
        const tail = map.project([p.lon - ux * len, p.lat - uy * len]);
        const alpha = 0.75 * Math.min(1, p.age / FADE_S, (p.life - p.age) / FADE_S);
        if (alpha <= 0) continue;

        const angle = Math.atan2(tip.y - tail.y, tip.x - tail.x);
        const head = 4.5;
        ctx.beginPath();
        ctx.moveTo(tail.x, tail.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.moveTo(tip.x - head * Math.cos(angle - 0.5), tip.y - head * Math.sin(angle - 0.5));
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(tip.x - head * Math.cos(angle + 0.5), tip.y - head * Math.sin(angle + 0.5));
        ctx.globalAlpha = alpha * 0.5;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    resize();
    const observer = new ResizeObserver(() => {
      resize();
      if (reduced) draw(0);
    });
    observer.observe(el);

    // Reduced motion: still arrows, redrawn when the camera or the data changes.
    if (reduced) {
      const still = () => draw(0);
      const respawn = () => {
        resize();
        draw(0);
      };
      redraw.current = still;
      still();
      map.on("move", still);
      map.on("moveend", respawn);
      return () => {
        observer.disconnect();
        redraw.current = () => {};
        map.off("move", still);
        map.off("moveend", respawn);
      };
    }

    // After a real zoom the old arrows are bunched together or mostly off screen, so spread them again.
    let seededZoom = map.getZoom();
    const reseed = () => {
      if (Math.abs(map.getZoom() - seededZoom) < 0.5) return;
      seededZoom = map.getZoom();
      resize();
    };
    map.on("zoomend", reseed);

    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      draw(Math.min(0.1, (now - last) / 1000));
      last = now;
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      map.off("zoomend", reseed);
      observer.disconnect();
    };
  }, [map, theme]);

  useEffect(() => redraw.current(), [field]);

  return <canvas ref={canvas} aria-hidden data-testid="wind-overlay" className="pointer-events-none absolute inset-0 z-[1] h-full w-full" />;
}
