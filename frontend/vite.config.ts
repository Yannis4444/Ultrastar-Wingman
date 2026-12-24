/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // `ws: true` also upgrades /api/v1/ws.
    proxy: { "/api": { target: "http://localhost:8080", ws: true } },
    // `links.test.ts` reads the documentation's sources to check the pages
    // the app links to, and `docs/zensical.toml` for the site's address. Vite
    // refuses a file outside this folder unless it is listed here, and
    // listing an entry replaces the default, this folder. The folder and not
    // the file: a file entry never matches the `?raw` import that reads it.
    fs: { allow: [".", "../docs"] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // Every stylesheet is empty in a test but the two whose text
    // `contrast.test.ts` reads: the tokens, and a surface that picks from them.
    css: { include: /src\/(index|components\/UserAchievements)\.css/ },
  },
});
