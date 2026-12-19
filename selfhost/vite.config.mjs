// Bundles the two data proxies the hosted site runs into plain modules the
// self-hosted server can import. Vite is used because it is already here;
// nothing else in this build is shared with the site's own config.
import { defineConfig } from "vite";

export default defineConfig({
  // The site's static files are copied by the Dockerfile, not by this build.
  publicDir: false,
  build: {
    ssr: true,
    outDir: "selfhost",
    emptyOutDir: false,
    rollupOptions: {
      input: { adsb: "functions/api/adsb/[[path]].ts", wx: "functions/api/wx/[[path]].ts" },
      output: { entryFileNames: "[name].mjs", chunkFileNames: "[name]-[hash].mjs" },
    },
  },
});
