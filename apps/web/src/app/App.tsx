import { Header } from "../components/Header";
import { LayerPanel } from "../components/LayerPanel";
import { InfoPanel } from "../components/InfoPanel";
import { TimelineBar } from "../components/TimelineBar";
import { MapView } from "../features/map/MapView";
import { useUi } from "../stores/ui";
import { useLiveData } from "../data/useLiveData";

/**
 * Desktop: 260px layers | map | 320px information, timeline along the bottom; both sidebars collapse.
 * Mobile: full-screen map, a floating layers button and a bottom sheet.
 */
export function App() {
  const { leftOpen, rightOpen, mobileSheet, setMobileSheet } = useUi();
  useLiveData();

  return (
    <div className="flex h-full flex-col">
      <Header />
      <div className="relative flex min-h-0 flex-1">
        {leftOpen && (
          <aside className="hidden w-[260px] shrink-0 overflow-y-auto border-r border-line bg-surface md:block">
            <LayerPanel />
          </aside>
        )}

        <main className="relative min-w-0 flex-1">
          <MapView />

          {/* Mobile controls */}
          <div className="absolute bottom-4 left-3 z-10 flex gap-2 md:hidden">
            <button className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium shadow" onClick={() => setMobileSheet(mobileSheet === "layers" ? "closed" : "layers")}>
              Layers
            </button>
            <button className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium shadow" onClick={() => setMobileSheet(mobileSheet === "info" ? "closed" : "info")}>
              Summary
            </button>
          </div>
        </main>

        {rightOpen && (
          <aside className="hidden w-[320px] shrink-0 overflow-y-auto border-l border-line bg-surface md:block">
            <InfoPanel />
          </aside>
        )}

        {mobileSheet !== "closed" && (
          <div className="absolute inset-x-0 bottom-0 z-20 max-h-[60%] overflow-y-auto rounded-t-2xl border-t border-line bg-surface shadow-2xl md:hidden" role="dialog" aria-label={mobileSheet === "layers" ? "Map layers" : "Summary"}>
            <div className="sticky top-0 flex items-center justify-between border-b border-line bg-surface px-4 py-2">
              <span className="text-sm font-semibold">{mobileSheet === "layers" ? "Layers" : "Summary"}</span>
              <button className="text-sm text-accent" onClick={() => setMobileSheet("closed")}>Close</button>
            </div>
            {mobileSheet === "layers" ? <LayerPanel /> : <InfoPanel />}
          </div>
        )}
      </div>
      <TimelineBar />
    </div>
  );
}
