import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // npm run dev:worker serves the API on :8787; the Vite dev server forwards /api there.
  // API_PROXY points it somewhere else, e.g. the live site's read-only API for interface work.
  server: { proxy: { "/api": { target: process.env.API_PROXY ?? "http://127.0.0.1:8787", changeOrigin: Boolean(process.env.API_PROXY) } } },
  build: {
    // MapLibre alone is ~1 MB minified (~260 kB gzip) and sits in its own cached chunk.
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        // MapLibre is most of the bundle; keep it in its own long-cached chunk.
        manualChunks: (id) => (id.includes("maplibre-gl") ? "maplibre" : undefined),
      },
    },
  },
});
