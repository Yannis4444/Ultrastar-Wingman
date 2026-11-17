/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // `ws: true` also upgrades /api/v1/ws.
    proxy: { "/api": { target: "http://localhost:8080", ws: true } },
    // `links.test.ts` reads the documentation's sources to check the pages
    // the app links to. Vite refuses a file outside this folder unless it is
    // listed here, and listing an entry replaces the default, this folder.
    fs: { allow: [".", "../docs/user"] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
  },
});
