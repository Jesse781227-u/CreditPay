import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The app always calls /api on its own origin; locally that is the API on 8787.
const proxy = { "/api": "http://127.0.0.1:8787" };

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: 4318, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port: 4318, strictPort: true, proxy },
});
