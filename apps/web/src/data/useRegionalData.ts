import { useEffect } from "react";
import { useReplay } from "../stores/replay";
import { useRegional, type RegionalKey } from "../stores/regional";
import { useUi } from "../stores/ui";

const MIN = 60_000;
/** Which layers need a source, and how often to ask again while one of them is on. */
const NEEDS: { key: RegionalKey; layers: string[]; everyMs: number; liveOnly?: boolean }[] = [
  { key: "flights", layers: ["flights"], everyMs: 30_000, liveOnly: true },
  { key: "grid", layers: ["wind", "pressure"], everyMs: 60 * MIN },
  { key: "radar", layers: ["radar"], everyMs: 5 * MIN },
  { key: "fires", layers: ["fire-hotspots"], everyMs: 30 * MIN },
  { key: "dengue", layers: ["dengue"], everyMs: 60 * MIN },
];

/** Regional sources load only while their layer is on and the page is visible. */
export function useRegionalData(): void {
  const wanted = useUi((s) => NEEDS.filter((n) => n.layers.some((l) => s.visibility[l])).map((n) => n.key).join());
  const replaying = useReplay((s) => s.view !== null);
  useEffect(() => {
    const active = NEEDS.filter((n) => wanted.split(",").includes(n.key) && !(replaying && n.liveOnly));
    const lastAsked = new Map<RegionalKey, number>();
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      for (const n of active) {
        // A failed source is asked again after a minute at most, not after an hour.
        const failed = ["error", "unavailable"].includes(useRegional.getState().data[n.key].status);
        if (Date.now() - (lastAsked.get(n.key) ?? 0) < (failed ? Math.min(n.everyMs, MIN) : n.everyMs) - 500) continue;
        lastAsked.set(n.key, Date.now());
        void useRegional.getState().refresh(n.key);
      }
    };
    ask();
    const timer = window.setInterval(ask, 10_000);
    document.addEventListener("visibilitychange", ask);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [wanted, replaying]);
}
