import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

export default defineConfig(({ mode }) => ({
  // Percorsi relativi: l'app funziona anche in una sottocartella (es. GitHub Pages).
  base: "./",
  plugins: [mode === "https" ? basicSsl() : null],
  worker: { format: "es" },
  build: { target: "es2022", assetsInlineLimit: 0 },
}));
