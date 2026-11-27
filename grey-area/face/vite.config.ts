// The face page's build. `pnpm build` writes dist/, which face-server.py serves
// (grey-area/phase0/run-norns-mac.sh builds it first when it is missing or older than
// the sources). `pnpm dev` serves the page with live reload on http://localhost:5173,
// passing /api/ on to a running face server, so dropping files, the grid and the arc work too.
import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// the run script's face server (GA_FACE_PORT, 5557 by default)
const FACE_SERVER = `http://127.0.0.1:${process.env.GA_FACE_PORT || 5557}`;

export default defineConfig({
  // relative asset paths, so dist/ works from any folder or URL (face-server.py, a
  // plain static server, and later the native window and the web version)
  base: "./",
  plugins: [react(), tailwindcss()],
  // shadcn/ui's imports: @/components/ui/button is src/components/ui/button.tsx
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: {
    proxy: {
      "/api": {
        target: FACE_SERVER,
        changeOrigin: true,
        // face-server.py answers only its own page: present the dev page's calls as its own
        configure: (proxy) => {
          proxy.on("proxyReq", (req) => {
            if (req.getHeader("origin")) req.setHeader("origin", FACE_SERVER);
          });
        },
      },
    },
  },
});
