import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => ({
  // Percorsi relativi: l'app funziona anche in una sottocartella (es. GitHub Pages).
  base: "./",
  worker: { format: "es" },
  build: { target: "es2022", assetsInlineLimit: 0 },
  plugins: [
    // `npm run dev:https`: certificato locale per provare la fotocamera dal telefono in rete locale.
    mode === "https" ? basicSsl() : null,
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      manifest: {
        name: "Scanner codici a barre e QR",
        short_name: "Scanner",
        description: "Legge codici a barre e QR (EAN, UPC, Code 128, QR, Data Matrix e altri), anche offline.",
        lang: "it",
        dir: "ltr",
        start_url: "./",
        scope: "./",
        display: "standalone",
        orientation: "portrait",
        background_color: "#0c0f15",
        theme_color: "#2f5bff",
        categories: ["utilities", "productivity", "shopping"],
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Tutto in cache, compreso il motore di decodifica .wasm: l'app funziona offline.
        globPatterns: ["**/*.{js,css,html,wasm,png,svg,webmanifest}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Foto dei prodotti: restano visibili in cronologia anche offline.
            urlPattern: ({ url }) => url.hostname === "images.openfoodfacts.org",
            handler: "CacheFirst",
            options: {
              cacheName: "foto-prodotti",
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
}));
