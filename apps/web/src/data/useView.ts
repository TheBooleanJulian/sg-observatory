import { useMemo } from "react";
import { activeFloodAlerts, type FloodMessage } from "@sg-observatory/shared";
import { useData, type LoadState } from "../stores/data";
import { useReplay } from "../stores/replay";

/** What to show: the replayed moment when there is one, otherwise the live data. Components never choose themselves. */
export function useLatest() {
  const live = useData((s) => s.latest);
  return useReplay((s) => s.view?.latest) ?? live;
}

export function useLightning() {
  const live = useData((s) => s.lightning);
  return useReplay((s) => s.view?.lightning) ?? live;
}

/** The flood alerts in force now, or at the replayed moment. */
export function useFloods(): LoadState<FloodMessage[]> {
  const live = useData((s) => s.floods);
  const replayed = useReplay((s) => s.view?.floods);
  const active = useMemo<LoadState<FloodMessage[]>>(() => {
    if (live.status === "idle") return live;
    return { ...live, data: live.data && activeFloodAlerts(live.data.messages, new Date()) } as LoadState<FloodMessage[]>;
  }, [live]);
  return replayed ?? active;
}

/** The replayed moment, or null when live. */
export function useReplayTime(): Date | null {
  return useReplay((s) => s.view?.at ?? null);
}
