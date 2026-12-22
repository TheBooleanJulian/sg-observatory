import { create } from "zustand";
import {
  METRICS,
  activeFloodAlerts,
  latestAt,
  strikesAt,
  type FloodAlertsResponse,
  type FloodMessage,
  type HistoryResponse,
  type LatestResponse,
  type LightningResponse,
  type MetricId,
  type StrikeHistoryResponse,
} from "@sg-observatory/shared";
import { LIGHTNING_WINDOW_MINUTES, getJson, type LoadState } from "./data";

/**
 * Replay of the stored readings. A range is downloaded once; every moment is then computed from it, using only
 * readings that existed at that moment. While `view` is set, the whole interface reads from it instead of the live store.
 */
export const REPLAY_HOURS = [1, 6, 24, 72] as const;
export type ReplayHours = (typeof REPLAY_HOURS)[number];

/** Playback step per frame. Each range plays through in about 20 to 40 seconds. */
const STEP_MINUTES: Record<ReplayHours, number> = { 1: 1, 6: 5, 24: 10, 72: 30 };
export const FRAME_MS = 250;

export interface ReplayView {
  at: Date;
  latest: Record<MetricId, LoadState<LatestResponse>>;
  lightning: LoadState<LightningResponse>;
  floods: LoadState<FloodMessage[]>;
}

type Fetched<T> = Awaited<ReturnType<typeof getJson<T>>>;
interface Loaded {
  metrics: Map<MetricId, Fetched<HistoryResponse>>;
  strikes: Fetched<StrikeHistoryResponse>;
  floods: Fetched<FloodAlertsResponse>;
}

const METRIC_IDS = Object.keys(METRICS) as MetricId[];

function project<T, V>(r: Fetched<T> | undefined, f: (data: T) => V): LoadState<V> {
  if (!r) return { status: "error", message: "not loaded" };
  return r.ok ? { status: "ok", data: f(r.data) } : { status: r.unavailable ? "unavailable" : "error", message: r.message };
}

function viewAt(loaded: Loaded, ms: number): ReplayView {
  const at = new Date(ms);
  return {
    at,
    latest: Object.fromEntries(METRIC_IDS.map((m) => [m, project(loaded.metrics.get(m), (h) => latestAt(h, at))])) as ReplayView["latest"],
    lightning: project(loaded.strikes, (h) => strikesAt(h, at, LIGHTNING_WINDOW_MINUTES)),
    floods: project(loaded.floods, (h) => activeFloodAlerts(h.messages, at)),
  };
}

interface ReplayState {
  hours: ReplayHours | null;
  loading: boolean;
  error: string | null;
  from: number;
  to: number;
  playing: boolean;
  loaded: Loaded | null;
  view: ReplayView | null;

  start: (hours: ReplayHours) => Promise<void>;
  seek: (ms: number) => void;
  setPlaying: (playing: boolean) => void;
  step: () => void;
  goLive: () => void;
}

const LIVE = { hours: null, loading: false, error: null, playing: false, loaded: null, view: null } as const;

export const useReplay = create<ReplayState>((set, get) => ({
  ...LIVE,
  from: 0,
  to: 0,

  start: async (hours) => {
    set({ ...LIVE, hours, loading: true });
    const metrics: Loaded["metrics"] = new Map();
    // Three at a time: the database is shared and its connections are few.
    const queue = [...METRIC_IDS];
    const worker = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) metrics.set(m, await getJson<HistoryResponse>(`/api/v1/history?metric=${m}&hours=${hours}`));
    };
    await Promise.all([worker(), worker(), worker()]);
    const [strikes, floods] = await Promise.all([
      getJson<StrikeHistoryResponse>(`/api/v1/history/lightning?hours=${hours}`),
      getJson<FloodAlertsResponse>(`/api/v1/flood-alerts?hours=${hours}`),
    ]);
    const s = get();
    if (s.hours !== hours || !s.loading) return; // another range, or Live, was chosen meanwhile
    const answers = [...metrics.values(), strikes, floods];
    const failed = answers.find((r) => !r.ok);
    if (failed && !answers.some((r) => r.ok)) return set({ ...LIVE, hours, error: failed.ok ? null : failed.message });
    const loaded = { metrics, strikes, floods };
    const to = Math.floor(Date.now() / 60_000) * 60_000;
    set({ loading: false, from: to - hours * 3600_000, to, loaded, view: viewAt(loaded, to) });
  },
  seek: (ms) => {
    const { loaded, from, to } = get();
    if (loaded) set({ view: viewAt(loaded, Math.min(to, Math.max(from, ms))) });
  },
  setPlaying: (playing) => {
    const { view, to, from, seek } = get();
    if (!view) return;
    if (playing && view.at.getTime() >= to) seek(from); // play from the end means play again
    set({ playing });
  },
  step: () => {
    const { view, hours, to, seek } = get();
    if (!view || !hours) return;
    const next = view.at.getTime() + STEP_MINUTES[hours] * 60_000;
    seek(next);
    if (next >= to) set({ playing: false });
  },
  goLive: () => set(LIVE),
}));
