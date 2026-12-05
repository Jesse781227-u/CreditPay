import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The site always calls /api on its own origin; locally that is proxied to the API
// (the waitlist Worker, on 8789 by default; set API_PORT to change it).
const proxy = { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8789}` };

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: 4319, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port: 4319, strictPort: true, proxy },
});
