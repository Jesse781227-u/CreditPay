import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Durable tracker state. One JSON file, merged per task field so two open tabs editing
 * different items never overwrite each other. Shared by `pnpm dev` and `pnpm start`.
 */
export const STATE_FILE =
  process.env.TRACKER_STATE_FILE ?? fileURLToPath(new URL("./data/tracker-state.json", import.meta.url));

const API_PATH = "/api/state";
const MAX_BODY = 1_000_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const TASK_ID = /^[A-Z]{2}-\d{2,4}$/;
const STREAMS = ["foundation", "identity", "vendors", "money", "repayments", "operations", "design"];
const STATUSES = ["todo", "active", "blocked", "done"];

const text = (max) => (value) => typeof value === "string" && value.length <= max;
const day = (value) =>
  typeof value === "string" && ISO_DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

const FIELDS = {
  title: (value) => text(200)(value) && value.trim() !== "",
  workstream: (value) => STREAMS.includes(value),
  start: day,
  end: day,
  status: (value) => STATUSES.includes(value),
  progress: (value) => Number.isFinite(value) && value >= 0 && value <= 100,
  owner: text(120),
  spec: text(120),
  gate: (value) => typeof value === "boolean",
  blocker: text(1000),
  detail: text(4000),
  note: text(10000),
  updatedAt: text(40),
};

export class StateError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Throws on anything the UI could not have produced. `null` clears a task's changes. */
export function validateTasks(tasks) {
  if (!isObject(tasks)) throw new StateError(400, "tasks must be an object");
  for (const [id, patch] of Object.entries(tasks)) {
    if (!TASK_ID.test(id)) throw new StateError(400, `invalid task id ${id}`);
    if (patch === null) continue;
    if (!isObject(patch)) throw new StateError(400, `invalid change for ${id}`);
    for (const [field, value] of Object.entries(patch)) {
      if (!Object.hasOwn(FIELDS, field) || !FIELDS[field](value)) {
        throw new StateError(400, `invalid ${field} on ${id}`);
      }
    }
  }
  return tasks;
}

function validateOps(ops) {
  if (!Array.isArray(ops)) throw new StateError(400, "ops must be an array");
  for (const op of ops) {
    if (!isObject(op)) throw new StateError(400, "invalid op");
    validateTasks(op.tasks);
  }
  return ops;
}

export function createStateStore(file = STATE_FILE) {
  let queue = Promise.resolve();

  async function read() {
    let raw;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return { revision: 0, tasks: {} };
      throw error;
    }
    try {
      const parsed = JSON.parse(raw);
      return { revision: Number(parsed.revision) || 0, tasks: validateTasks(parsed.tasks) };
    } catch (error) {
      // Never replace a file we cannot read: it may hold the only copy of the plan.
      throw new StateError(500, `tracker-state.json is not valid (${error.message}); repair or move it`);
    }
  }

  async function apply(ops) {
    validateOps(ops);
    const current = await read();
    let tasks = { ...current.tasks };

    for (const op of ops) {
      if (op.reset) {
        if (Object.keys(tasks).length > 0 && current.revision > 0) await copyFile(file, `${file}.before-reset`);
        tasks = {};
      }
      for (const [id, patch] of Object.entries(op.tasks)) {
        if (patch === null) delete tasks[id];
        else tasks[id] = { ...tasks[id], ...patch };
      }
    }

    const state = { revision: current.revision + 1, tasks };
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    await rename(`${file}.tmp`, file);
    return state;
  }

  return {
    read,
    /** Writes run one at a time so a read-modify-write never interleaves. */
    apply(ops) {
      const result = queue.then(() => apply(ops));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new StateError(413, "body too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new StateError(400, "body must be JSON");
  }
}

/** The returned handler resolves true when it has answered the request. */
export function createStateHandler(store = createStateStore()) {
  return async function handle(request, response) {
    if ((request.url ?? "/").split("?")[0] !== API_PATH) return false;

    const send = (status, body) => {
      response.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      response.end(JSON.stringify(body));
    };

    try {
      // Local tool without a login: the Host check stops DNS rebinding, and requiring JSON
      // makes other websites need a CORS preflight, which is never granted.
      const host = (request.headers.host ?? "").replace(/:\d+$/, "");
      if (host !== "localhost" && host !== "127.0.0.1") throw new StateError(403, "local access only");

      if (request.method === "GET") {
        send(200, await store.read());
      } else if (request.method === "PATCH") {
        if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
          throw new StateError(415, "JSON only");
        }
        const body = await readBody(request);
        send(200, await store.apply(body?.ops));
      } else {
        throw new StateError(405, "method not allowed");
      }
    } catch (error) {
      if (!(error instanceof StateError)) console.error(error);
      send(error.status ?? 500, {
        error: error instanceof StateError ? error.message : "could not access tracker state",
      });
    }
    return true;
  };
}
