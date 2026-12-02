import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LAUNCH_TARGET, PLAN_START, type Status, type Task } from "../data/plan";
import { todayISO } from "./date";
import {
  appendOp,
  applyOps,
  applyOverrides,
  nextTaskId,
  parseImport,
  progressChange,
  type Changes,
  type Op,
  type Override,
  type Overrides,
} from "./plan-state";

const CACHE_KEY = "creditpay.launch-tracker.v1";
const PENDING_KEY = "creditpay.launch-tracker.pending";
const MIGRATED_KEY = "creditpay.launch-tracker.migrated";
const API = "/api/state";
const SAVE_DELAY = 400;

/** browser: no state API was reachable, so edits wait in this browser until one is. */
export type SaveState = "loading" | "saving" | "saved" | "browser" | "error";

function readStored<T>(key: string, fallback: T): T {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    if (parsed === null || typeof parsed !== "object") return fallback;
    return Array.isArray(parsed) === Array.isArray(fallback) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be unavailable in private mode; the project file still has the data */
  }
}

/** The server answered but refused, as opposed to not being there. */
class Refused extends Error {}

async function request(init?: RequestInit): Promise<Overrides> {
  const response = await fetch(API, init);
  if (!(response.headers.get("content-type") ?? "").includes("application/json")) {
    throw new Error("no state API on this host");
  }
  const body = (await response.json()) as { tasks?: Overrides; error?: string };
  if (!response.ok || !body.tasks) throw new Refused(body.error ?? "Save failed");
  return body.tasks;
}

function patchInit(ops: Op[], keepalive = false): RequestInit {
  return {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ops }),
    keepalive,
  };
}

export interface TrackerApi {
  tasks: Task[];
  saveState: SaveState;
  saveError: string | null;
  setStatus: (id: string, status: Status) => void;
  setProgress: (id: string, progress: number) => void;
  update: (id: string, change: Override) => void;
  addTask: (task: Omit<Task, "id" | "status" | "progress">) => string;
  clearTask: (id: string) => void;
  resetAll: () => void;
  exportJson: () => void;
  importJson: (text: string) => number;
}

/** Seeded plan plus saved changes, kept in the project file with a local safety copy. */
export function useTracker(): TrackerApi {
  const [overrides, setOverrides] = useState<Overrides>(() => readStored<Overrides>(CACHE_KEY, {}));
  const [saveState, setSaveState] = useState<SaveState>("loading");
  const [saveError, setSaveError] = useState<string | null>(null);

  const pending = useRef<Op[] | null>(null);
  pending.current ??= readStored<Op[]>(PENDING_KEY, []);
  const busy = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  const tasks = useMemo(() => applyOverrides(overrides), [overrides]);
  const latestTasks = useRef(tasks);
  latestTasks.current = tasks;

  useEffect(() => writeStored(CACHE_KEY, overrides), [overrides]);

  const setPending = useCallback((ops: Op[]) => {
    pending.current = ops;
    writeStored(PENDING_KEY, ops);
  }, []);

  /** Sends queued edits, or just reloads the project file when there are none. */
  const sync = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    window.clearTimeout(timer.current);

    const sent = pending.current ?? [];
    pending.current = []; // the stored copy keeps `sent` until the server confirms it
    if (sent.length > 0) setSaveState("saving");

    try {
      const saved = await request(sent.length > 0 ? patchInit(sent) : undefined);
      setPending(pending.current);
      // Edits made while the request was in flight stay on top of the saved copy.
      setOverrides(applyOps(saved, pending.current));
      setSaveError(null);
      setSaveState("saved");
    } catch (error) {
      setPending([...sent, ...pending.current]);
      setSaveError(error instanceof Refused ? error.message : null);
      setSaveState(error instanceof Refused ? "error" : "browser");
      return;
    } finally {
      busy.current = false;
    }
    if (pending.current.length > 0) void sync();
  }, [setPending]);

  const queue = useCallback(
    (op: Op) => {
      // While a save is in flight, keep the stored copy complete: sent ops are re-stored on
      // failure, and the local cache below always holds the edited result.
      pending.current = appendOp(pending.current ?? [], op);
      if (!busy.current) writeStored(PENDING_KEY, pending.current);
      setOverrides((current) => applyOps(current, [op]));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void sync(), SAVE_DELAY);
    },
    [sync],
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      // Once per browser: carry over work saved by the earlier browser-only tracker, for
      // any item the project file does not know about yet.
      if (readStored<{ done?: boolean }>(MIGRATED_KEY, {}).done !== true) {
        try {
          const saved = await request();
          const legacy = readStored<Overrides>(CACHE_KEY, {});
          const queued = applyOps({}, pending.current ?? []);
          const missing: Changes = {};
          for (const [id, value] of Object.entries(legacy)) {
            if (!saved[id] && !queued[id]) missing[id] = value;
          }
          if (cancelled) return;
          if (Object.keys(missing).length > 0) setPending([{ tasks: missing }, ...(pending.current ?? [])]);
          writeStored(MIGRATED_KEY, { done: true });
        } catch {
          /* sync() reports the failure */
        }
      }
      if (!cancelled) await sync();
    })();

    const onFocus = () => void sync();
    const onHide = () => {
      const ops = pending.current ?? [];
      if (ops.length > 0 && !busy.current) void fetch(API, patchInit(ops, true)).catch(() => undefined);
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("pagehide", onHide);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pagehide", onHide);
    };
  }, [sync, setPending]);

  const update = useCallback(
    (id: string, change: Override) =>
      queue({ tasks: { [id]: { ...change, updatedAt: new Date().toISOString() } } }),
    [queue],
  );

  const setStatus = useCallback((id: string, status: Status) => update(id, { status }), [update]);

  const setProgress = useCallback(
    (id: string, progress: number) => {
      const task = latestTasks.current.find((item) => item.id === id);
      if (task) update(id, progressChange(task, progress));
    },
    [update],
  );

  const addTask = useCallback(
    (task: Omit<Task, "id" | "status" | "progress">) => {
      const id = nextTaskId(task.workstream, latestTasks.current);
      update(id, { ...task, status: "todo", progress: 0 });
      return id;
    },
    [update],
  );

  const clearTask = useCallback((id: string) => queue({ tasks: { [id]: null } }), [queue]);
  const resetAll = useCallback(() => queue({ reset: true, tasks: {} }), [queue]);

  const importJson = useCallback(
    (text: string) => {
      const imported = parseImport(text);
      queue({ reset: true, tasks: imported });
      return Object.keys(imported).length;
    },
    [queue],
  );

  const exportJson = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      planStart: PLAN_START,
      launchTarget: LAUNCH_TARGET,
      tasks: latestTasks.current,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `creditpay-launch-${todayISO()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, []);

  return {
    tasks,
    saveState,
    saveError,
    setStatus,
    setProgress,
    update,
    addTask,
    clearTask,
    resetAll,
    exportJson,
    importJson,
  };
}
