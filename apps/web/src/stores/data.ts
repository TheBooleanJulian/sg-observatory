import { create } from "zustand";
import {
  METRICS,
  type ApiError,
  type FloodAlertsResponse,
  type LatestResponse,
  type LightningResponse,
  type MetricId,
  type SourcesResponse,
} from "@sg-observatory/shared";

/**
 * Readings from /api/v1, exactly as returned. "unavailable" means the API answered that it has no data
 * (no database yet, or 503); "error" means the request itself failed. Neither is ever turned into zeros.
 */
export type LoadState<T> =
  | { status: "idle" }
  | { status: "loading"; data?: T }
  | { status: "ok"; data: T }
  | { status: "unavailable"; message: string; data?: T }
  | { status: "error"; message: string; data?: T };

export type StreamState = "connecting" | "live" | "offline";

const METRIC_IDS = Object.keys(METRICS) as MetricId[];
export const LIGHTNING_WINDOW_MINUTES = 30;

export async function getJson<T>(path: string): Promise<{ ok: true; data: T } | { ok: false; unavailable: boolean; message: string }> {
  try {
    const res = await fetch(path, { headers: { accept: "application/json" } });
    const body = (await res.json().catch(() => null)) as T | ApiError | null;
    if (res.ok && body) return { ok: true, data: body as T };
    const message = (body as ApiError | null)?.error?.message ?? `HTTP ${res.status}`;
    return { ok: false, unavailable: res.status === 503, message };
  } catch (err) {
    return { ok: false, unavailable: false, message: (err as Error).message };
  }
}

function settle<T>(prev: LoadState<T>, r: Awaited<ReturnType<typeof getJson<T>>>): LoadState<T> {
  const data = "data" in prev ? prev.data : undefined;
  if (r.ok) return { status: "ok", data: r.data };
  return r.unavailable ? { status: "unavailable", message: r.message, data } : { status: "error", message: r.message, data };
}

interface DataState {
  latest: Record<MetricId, LoadState<LatestResponse>>;
  lightning: LoadState<LightningResponse>;
  /** PUB messages of the last 24 h; activeFloodAlerts picks the ones in force. */
  floods: LoadState<FloodAlertsResponse>;
  sources: LoadState<SourcesResponse>;
  stream: StreamState;
  /** When the browser last received anything from the API. */
  lastRefreshAt: string | null;

  refreshMetric: (metric: MetricId) => Promise<void>;
  refreshLightning: () => Promise<void>;
  refreshFloods: () => Promise<void>;
  refreshSources: () => Promise<void>;
  refreshAll: () => Promise<void>;
  setStream: (s: StreamState) => void;
}

const loading = <T,>(prev: LoadState<T>): LoadState<T> => ({ status: "loading", data: "data" in prev ? prev.data : undefined });

export const useData = create<DataState>((set, get) => ({
  latest: Object.fromEntries(METRIC_IDS.map((m) => [m, { status: "idle" }])) as Record<MetricId, LoadState<LatestResponse>>,
  lightning: { status: "idle" },
  floods: { status: "idle" },
  sources: { status: "idle" },
  stream: "connecting",
  lastRefreshAt: null,

  refreshMetric: async (metric) => {
    if (!METRIC_IDS.includes(metric)) return; // a newer Worker may announce metrics this page does not know
    set((s) => ({ latest: { ...s.latest, [metric]: loading(s.latest[metric]) } }));
    const r = await getJson<LatestResponse>(`/api/v1/observations/latest?metric=${metric}`);
    set((s) => ({
      latest: { ...s.latest, [metric]: settle(s.latest[metric], r) },
      lastRefreshAt: r.ok ? new Date().toISOString() : s.lastRefreshAt,
    }));
  },
  refreshLightning: async () => {
    set((s) => ({ lightning: loading(s.lightning) }));
    const r = await getJson<LightningResponse>(`/api/v1/lightning?minutes=${LIGHTNING_WINDOW_MINUTES}`);
    set((s) => ({ lightning: settle(s.lightning, r) }));
  },
  refreshFloods: async () => {
    set((s) => ({ floods: loading(s.floods) }));
    const r = await getJson<FloodAlertsResponse>("/api/v1/flood-alerts?hours=24");
    set((s) => ({ floods: settle(s.floods, r) }));
  },
  refreshSources: async () => {
    set((s) => ({ sources: loading(s.sources) }));
    const r = await getJson<SourcesResponse>("/api/v1/sources");
    set((s) => ({ sources: settle(s.sources, r) }));
  },
  refreshAll: async () => {
    const g = get();
    await Promise.all([...METRIC_IDS.map((m) => g.refreshMetric(m)), g.refreshLightning(), g.refreshFloods(), g.refreshSources()]);
  },
  setStream: (stream) => set({ stream }),
}));

/** The newest successful ingestion across all sources, from /api/v1/sources. */
export function newestSuccess(sources: SourcesResponse | undefined): string | null {
  let best: string | null = null;
  for (const s of sources?.sources ?? []) {
    if (s.lastSuccessAt && (best === null || Date.parse(s.lastSuccessAt) > Date.parse(best))) best = s.lastSuccessAt;
  }
  return best;
}
