import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GH Pages serves the site under /homepage/; override with VITE_BASE ("/" for
// <user>.github.io root deploys). In dev, /ws and /api proxy to the local
// worker container (SHELL_SERVER_PORT, default 8787) so the frontend can use
// same-origin URLs.
const port = process.env.SHELL_SERVER_PORT ?? "8787";
export default defineConfig({
  base: process.env.VITE_BASE ?? "/homepage/",
  plugins: [react()],
  server: {
    proxy: {
      "/ws": { target: `ws://localhost:${port}`, ws: true },
      "/api": { target: `http://localhost:${port}`, changeOrigin: true },
    },
  },
});
