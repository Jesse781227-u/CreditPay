import { describe, expect, it } from "vitest";
import { LAUNCH_TARGET, PLAN_END, TASKS, type Task } from "../src/data/plan";
import { daysUntil, todayISO } from "../src/lib/date";
import {
  appendOp,
  applyOps,
  applyOverrides,
  filterTasks,
  healthOf,
  nextTaskId,
  parseImport,
  progressChange,
  type Op,
} from "../src/lib/plan-state";

const find = (tasks: Task[], id: string) => tasks.find((task) => task.id === id) as Task;

describe("plan", () => {
  it("keeps launch day and every item on the timeline", () => {
    expect(PLAN_END >= LAUNCH_TARGET).toBe(true);
    for (const task of TASKS) expect(task.start <= task.end && task.end <= PLAN_END, task.id).toBe(true);
    expect(new Set(TASKS.map((task) => task.id)).size).toBe(TASKS.length);
  });
});

describe("status and progress", () => {
  it("moves the status when progress moves on not-started and done items", () => {
    expect(progressChange(find(TASKS, "FN-04"), 40)).toEqual({ status: "active", progress: 40 });
    expect(progressChange(find(TASKS, "FN-01"), 60)).toEqual({ status: "active", progress: 60 });
    expect(progressChange(find(TASKS, "MO-04"), 30)).toEqual({ progress: 30 });
    expect(progressChange(find(TASKS, "FN-04"), 100)).toEqual({ status: "done" });
  });

  it("restores earlier progress when a done item is reopened", () => {
    const ops: Op[] = [
      { tasks: { "VD-03": { progress: 70 } } },
      { tasks: { "VD-03": { status: "done" } } },
      { tasks: { "VD-03": { status: "active" } } },
    ];
    expect(find(applyOverrides(applyOps({}, ops)), "VD-03").progress).toBe(70);
  });

  it("hides the blocker once an item is no longer blocked", () => {
    expect(find(applyOverrides({}), "MO-04").blocker).toBeTruthy();
    expect(find(applyOverrides({ "MO-04": { status: "active" } }), "MO-04").blocker).toBeUndefined();
  });
});

describe("queued edits", () => {
  it("keeps clear-then-edit in order", () => {
    let ops = appendOp([], { tasks: { "FN-04": { note: "old", owner: "A" } } });
    ops = appendOp(ops, { tasks: { "FN-04": null } });
    ops = appendOp(ops, { tasks: { "FN-04": { note: "new" } } });
    expect(applyOps({ "FN-04": { owner: "B" } }, ops)).toEqual({ "FN-04": { note: "new" } });
  });

  it("folds typing into one step, including after a reset", () => {
    let ops = appendOp([], { reset: true, tasks: {} });
    ops = appendOp(ops, { tasks: { "FN-04": { note: "a" } } });
    ops = appendOp(ops, { tasks: { "FN-04": { note: "ab" } } });
    expect(ops).toEqual([{ reset: true, tasks: { "FN-04": { note: "ab" } } }]);
  });
});

describe("schedule health", () => {
  const base = find(TASKS, "FN-04"); // 7–18 Dec, not started

  it.each([
    ["2026-12-02", null],
    ["2026-12-08", "late-start"],
    ["2026-12-19", "overdue"],
  ])("on %s is %s", (today, expected) => {
    expect(healthOf(base, today)).toBe(expected);
  });

  it("flags active items close to due, and dates past launch", () => {
    expect(healthOf({ ...base, status: "active" }, "2026-12-12")).toBe("due-soon");
    expect(healthOf({ ...base, end: "2027-02-16" }, "2026-12-02")).toBe("past-launch");
    expect(healthOf({ ...base, status: "done" }, "2027-03-01")).toBeNull();
  });

  it("uses the local calendar day", () => {
    const justAfterMidnight = new Date(2026, 11, 2, 0, 15);
    expect(todayISO(justAfterMidnight)).toBe("2026-12-02");
    expect(daysUntil(LAUNCH_TARGET, justAfterMidnight)).toBe(75);
  });
});

describe("added items, search and import", () => {
  const added = { title: "Extra", workstream: "identity", start: "2026-12-05", end: "2026-12-06" } as const;

  it("numbers and shows added items", () => {
    expect(nextTaskId("identity", applyOverrides({}))).toBe("ID-06");
    expect(find(applyOverrides({ "ID-06": added }), "ID-06")).toMatchObject({ title: "Extra", status: "todo" });
  });

  it("searches blockers and notes", () => {
    const tasks = applyOverrides({ "FN-04": { note: "waiting on Neon invoice" } });
    expect(filterTasks(tasks, { workstream: "all", query: "invoice" }).map((task) => task.id)).toEqual(["FN-04"]);
  });

  it("round-trips an export", () => {
    const tasks = applyOverrides({ "ID-06": added, "FN-04": { status: "active", progress: 35, note: "n" } });
    expect(applyOverrides(parseImport(JSON.stringify({ tasks })))).toEqual(tasks);
    expect(parseImport(JSON.stringify({ tasks: applyOverrides({}) }))).toEqual({});
  });

  it("refuses bad files without importing part of them", () => {
    expect(() => parseImport("nope")).toThrow("not valid JSON");
    expect(() => parseImport("{}")).toThrow("not a tracker export");
    expect(() => parseImport(JSON.stringify({ tasks: [{ id: "FN-04", status: "maybe" }] }))).toThrow("status");
  });
});
