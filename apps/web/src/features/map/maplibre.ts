/**
 * MapLibre 6 locates its web worker next to its own module URL. Once Vite bundles the
 * library that sibling file no longer exists, so ship the (self-contained) worker as an
 * asset and point MapLibre at it before any map is created.
 */
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(workerUrl);

export * from "maplibre-gl";
