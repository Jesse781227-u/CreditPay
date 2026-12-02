import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createStateHandler } from "./state-store.mjs";

/**
 * Static host for the built tracker plus its state API. No dependencies:
 * `pnpm build && pnpm start`.
 */
const root = resolve(fileURLToPath(new URL("./dist", import.meta.url)));
const port = Number(process.env.PORT ?? 4317);
const handleState = createStateHandler();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

function reply(response, status, message) {
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" }).end(message);
}

async function handle(request, response) {
  if (await handleState(request, response)) return;

  let requested;
  try {
    requested = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
  } catch {
    return reply(response, 400, "Bad request");
  }

  const candidate = resolve(join(root, requested === "/" ? "/index.html" : requested));
  if (!candidate.startsWith(root + sep)) return reply(response, 403, "Forbidden");

  let body;
  try {
    body = await readFile(candidate);
  } catch {
    // Views live in the URL hash, so an unknown path is a genuine 404.
    const unbuilt = requested === "/" || requested === "/index.html";
    return reply(response, 404, unbuilt ? "Build the tracker first: pnpm build" : "Not found");
  }
  response.writeHead(200, {
    "content-type": MIME[extname(candidate)] ?? "application/octet-stream",
    "cache-control": "no-cache",
  });
  response.end(body);
}

const server = createServer((request, response) => {
  handle(request, response).catch((error) => {
    console.error(error);
    if (response.headersSent) response.destroy();
    else reply(response, 500, "Server error");
  });
});

server.on("error", (error) => {
  if (error.code !== "EADDRINUSE") throw error;
  console.error(`Port ${port} is already in use. Stop the other tracker or set PORT.`);
  process.exit(1);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`CreditPay launch tracker: http://127.0.0.1:${port}`);
});
