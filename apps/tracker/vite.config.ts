import { defineConfig, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createStateHandler } from "./state-store.mjs";

/** Serves the same state API in dev and preview as server.mjs does for the built bundle. */
function trackerState(): Plugin {
  const handle = createStateHandler();
  const middleware: Connect.NextHandleFunction = (request, response, next) => {
    handle(request, response).then((handled) => {
      if (!handled) next();
    }, next);
  };
  return {
    name: "tracker-state",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), trackerState()],
  base: "./",
  build: { outDir: "dist", sourcemap: false },
  server: { port: 4317, strictPort: true, watch: { ignored: ["**/data/tracker-state.json*"] } },
});
