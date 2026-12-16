import { defineConfig } from "vite";
import { devtools } from "@tanstack/devtools-vite";
import { AIRPORTS } from "./src/sim/airports";
import { SCENARIOS } from "./src/sim/scenarios";
import { RECORDED_REPLAYS } from "./src/sim/recorded-replays";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    tailwindcss(),
    tanstackStart({
      spa: { enabled: true, maskPath: "/?shell" },
      // Without this every URL served the same shell: one title, no
      // description, no canonical, identical HTML for five distinct pages.
      // Prerendering gives each route real HTML with its own head.
      // A page that fails to prerender fails the build. With failOnError off,
      // a runner on which every fetch failed built 0 pages, exited 0, and
      // every deploy from 2026-12-15 on shipped a site with no HTML.
      prerender: { enabled: true, crawlLinks: true },
      sitemap: { enabled: true, host: "https://atc.fbritoferreira.com" },
      pages: [
        { path: "/", prerender: { enabled: true } },
        { path: "/about", prerender: { enabled: true } },
        { path: "/squawks", prerender: { enabled: true } },
        { path: "/live", prerender: { enabled: true } },
        ...Object.keys(AIRPORTS).map((icao) => ({
          path: `/live/${icao}`,
          prerender: { enabled: true },
        })),
        // Every replay, not only the three the front page links to: the
        // others are reached from a menu, which the crawler cannot follow.
        ...SCENARIOS.filter((s) => s.incident && s.id.startsWith("incident-")).map((s) => ({
          path: `/replay/${s.id}`,
          prerender: { enabled: true },
        })),
        ...RECORDED_REPLAYS.map((r) => ({
          path: `/replay/${r.id}`,
          prerender: { enabled: true },
        })),
      ],
    }),
    viteReact(),
  ],
  // Prerendering starts a preview server and fetches each page from it. Left
  // at "localhost" the server and the fetch can resolve the name to different
  // address families: on the CI runner the fetch went to 127.0.0.1 and was
  // refused. A literal address leaves nothing to resolve.
  preview: { host: "127.0.0.1" },
  server: {
    proxy: {
      "/api/adsb": {
        target: "https://api.adsb.lol",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/adsb/, ""),
      },
      "/api/wx": {
        target: "https://aviationweather.gov",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/wx/, "/api"),
      },
    },
  },
});

export default config;
