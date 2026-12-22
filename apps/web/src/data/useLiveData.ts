import { useEffect } from "react";
import type { LiveUpdateEvent } from "@sg-observatory/shared";
import { useData } from "../stores/data";

/** Safety net when the stream is down or silent: re-fetch everything this often. */
const FALLBACK_POLL_MS = 5 * 60_000;

/**
 * Loads all readings once, then follows /api/v1/stream. Each "update" event names the sources that just ran;
 * only those are re-fetched. On every (re)connect everything is re-fetched, to catch up on missed events.
 */
export function useLiveData(): void {
  useEffect(() => {
    const store = useData.getState();
    void store.refreshAll();

    let source: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      source = new EventSource("/api/v1/stream");
      let first = true;
      source.addEventListener("hello", () => {
        store.setStream("live");
        if (!first) void store.refreshAll();
        first = false;
      });
      source.addEventListener("update", (e) => {
        let event: LiveUpdateEvent;
        try {
          event = JSON.parse((e as MessageEvent<string>).data) as LiveUpdateEvent;
        } catch {
          return;
        }
        for (const s of event.sources) {
          if (s.metric) void store.refreshMetric(s.metric);
          else if (s.kind === "lightning") void store.refreshLightning();
          else if (s.kind === "flood") void store.refreshFloods();
        }
        void store.refreshSources();
      });
      // EventSource reconnects by itself (after the server's "retry"); this only reflects the state.
      source.onerror = () => store.setStream(source?.readyState === EventSource.CLOSED ? "offline" : "connecting");
    } else {
      store.setStream("offline");
    }

    const poll = window.setInterval(() => void useData.getState().refreshAll(), FALLBACK_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void useData.getState().refreshAll();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      source?.close();
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
