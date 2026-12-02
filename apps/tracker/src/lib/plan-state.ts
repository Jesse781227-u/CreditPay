import {
  LAUNCH_TARGET,
  TASKS,
  WORKSTREAMS,
  type Status,
  type Task,
  type WorkstreamId,
} from "../data/plan";
import { diffDays, parseISO } from "./date";

export type Override = Partial<Omit<Task, "id">> & { updatedAt?: string };
export type Overrides = Record<string, Override>;
/** `null` clears every change on that task. */
export type Changes = Record<string, Override | null>;
/** One step on its way to the project file. Steps are applied in order. */
export interface Op {
  reset?: boolean;
  tasks: Changes;
}

const SEED = new Map(TASKS.map((task) => [task.id, task]));
const STATUSES: Status[] = ["todo", "active", "blocked", "done"];

export function isSeeded(id: string): boolean {
  return SEED.has(id);
}

/** Status is authoritative: only done is 100%, and not started is always 0%. */
function normalise(task: Task): Task {
  const progress =
    task.status === "done" ? 100 : task.status === "todo" ? 0 : Math.max(0, Math.min(95, task.progress));
  return {
    ...task,
    progress,
    end: task.end < task.start ? task.start : task.end,
    blocker: task.status === "blocked" ? task.blocker : undefined,
  };
}

/** Seeded plan plus saved changes. Ids outside the seed are items added in the tracker. */
export function applyOverrides(overrides: Overrides): Task[] {
  const tasks = TASKS.map((task) => normalise({ ...task, ...overrides[task.id] }));
  for (const [id, value] of Object.entries(overrides)) {
    const { title, workstream, start, end } = value;
    if (isSeeded(id) || !title || !workstream || !start || !end) continue;
    tasks.push(
      normalise({ status: "todo", progress: 0, owner: "", detail: "", ...value, id, title, workstream, start, end }),
    );
  }
  return tasks;
}

export function applyOps(overrides: Overrides, ops: Op[]): Overrides {
  let next = { ...overrides };
  for (const op of ops) {
    if (op.reset) next = {};
    for (const [id, change] of Object.entries(op.tasks)) {
      if (change === null) delete next[id];
      else next[id] = { ...next[id], ...change };
    }
  }
  return next;
}

/** Adds a change, folding it into the previous step when that cannot alter the outcome. */
export function appendOp(ops: Op[], op: Op): Op[] {
  const last = ops[ops.length - 1];
  const clears = (step: Op) => Object.values(step.tasks).includes(null);
  if (!last || op.reset || clears(last) || clears(op)) return [...ops, op];

  const tasks = { ...last.tasks };
  for (const [id, change] of Object.entries(op.tasks)) tasks[id] = { ...tasks[id], ...change };
  return [...ops.slice(0, -1), { ...last, tasks }];
}

/** Moving the slider also moves the status, so the control is never dead. */
export function progressChange(task: Task, value: number): Override {
  const progress = Math.max(0, Math.min(100, value));
  if (progress === 100) return { status: "done" };
  return task.status === "blocked" ? { progress } : { status: "active", progress };
}

export function nextTaskId(workstream: WorkstreamId, tasks: Task[]): string {
  const prefix = TASKS.find((task) => task.workstream === workstream)?.id.slice(0, 2) ?? "XX";
  const highest = tasks
    .filter((task) => task.id.startsWith(`${prefix}-`))
    .reduce((max, task) => Math.max(max, Number(task.id.slice(3)) || 0), 0);
  return `${prefix}-${String(highest + 1).padStart(2, "0")}`;
}

export type Health = "overdue" | "past-launch" | "late-start" | "due-soon";

export const HEALTH_LABEL: Record<Health, string> = {
  overdue: "Overdue",
  "past-launch": "Ends after launch",
  "late-start": "Late start",
  "due-soon": "Due soon",
};

/** The most urgent schedule signal for a task, or null when it is on track. */
export function healthOf(task: Task, today: string): Health | null {
  if (task.status === "done") return null;
  if (task.end < today) return "overdue";
  if (task.end > LAUNCH_TARGET) return "past-launch";
  if (task.status === "todo" && task.start < today) return "late-start";
  if (diffDays(parseISO(today), parseISO(task.end)) <= 7) return "due-soon";
  return null;
}

export interface Filter {
  workstream: WorkstreamId | "all";
  query: string;
}

/** One search definition for every view. */
export function filterTasks(tasks: Task[], { workstream, query }: Filter): Task[] {
  const needle = query.trim().toLowerCase();
  return tasks.filter((task) => {
    if (workstream !== "all" && task.workstream !== workstream) return false;
    if (!needle) return true;
    const stream = WORKSTREAMS.find((item) => item.id === task.workstream);
    return [task.id, task.title, task.owner, stream?.name, task.detail, task.blocker, task.note, task.spec]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

/** Same limits as the server, so an import is either fully accepted or refused here. */
export const LIMITS = { title: 200, owner: 120, spec: 120, blocker: 1000, detail: 4000, note: 10000 } as const;

export function isDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

/**
 * Reads an exported snapshot (old or new format) and returns only what differs from the
 * seed. Throws a readable message rather than importing half a file.
 */
export function parseImport(text: string): Overrides {
  let data: { tasks?: unknown } | null;
  try {
    data = JSON.parse(text) as { tasks?: unknown } | null;
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  if (!Array.isArray(data?.tasks)) throw new Error("That file is not a tracker export.");

  const result: Overrides = {};
  for (const item of data.tasks as (Record<string, unknown> | null)[]) {
    const id = item?.id;
    if (!item || typeof id !== "string" || !/^[A-Z]{2}-\d{2,4}$/.test(id)) {
      throw new Error("The export contains an item without a valid id.");
    }

    const seed = SEED.get(id);
    const base = seed ? (normalise(seed) as unknown as Record<string, unknown>) : {};
    const override: Record<string, unknown> = {};
    const keep = (key: string, valid: boolean) => {
      if (item[key] === undefined) return;
      if (!valid) throw new Error(`${id} has an invalid ${key}.`);
      if (item[key] !== base[key]) override[key] = item[key];
    };

    for (const [key, max] of Object.entries(LIMITS)) {
      const value = item[key];
      keep(key, typeof value === "string" && value.length <= max && (key !== "title" || value.trim() !== ""));
    }
    keep("workstream", WORKSTREAMS.some((stream) => stream.id === item.workstream));
    keep("start", isDay(item.start));
    keep("end", isDay(item.end));
    keep("status", STATUSES.includes(item.status as Status));
    keep("progress", typeof item.progress === "number" && item.progress >= 0 && item.progress <= 100);
    keep("gate", typeof item.gate === "boolean");

    // Progress on these statuses is derived, so it is never a real difference.
    if (item.status === "done" || item.status === "todo") delete override.progress;
    if (!seed && !(item.title && item.workstream && item.start && item.end)) {
      throw new Error(`${id} is missing a title, workstream or dates.`);
    }
    if (Object.keys(override).length > 0) result[id] = override as Override;
  }
  return result;
}
