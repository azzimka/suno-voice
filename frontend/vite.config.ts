import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { sonaPwa } from "./pwa/sona-pwa-plugin";

const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8")
) as { version?: string };

export default defineConfig({
  plugins: [react(), sonaPwa(pkg.version ?? "0.0.1")],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version ?? "0.0.1"),
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:8000",
        ws: true,
      },
    },
  },
});
