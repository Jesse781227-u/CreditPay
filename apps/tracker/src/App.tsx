import { useEffect, useMemo, useState } from "react";
import { BoardView } from "./components/BoardView";
import { GatesView } from "./components/GatesView";
import { Header } from "./components/Header";
import { NewTaskPanel } from "./components/NewTaskPanel";
import { Sidebar } from "./components/Sidebar";
import { TaskPanel } from "./components/TaskPanel";
import { TimelineView } from "./components/TimelineView";
import { LAUNCH_TARGET, WORKSTREAMS, type WorkstreamId } from "./data/plan";
import { daysUntil, todayISO } from "./lib/date";
import { filterTasks, healthOf } from "./lib/plan-state";
import { useTracker } from "./lib/store";
import type { View } from "./types";

function viewFromHash(): View {
  const hash = window.location.hash.replace("#", "");
  return hash === "board" || hash === "gates" ? hash : "timeline";
}

export default function App() {
  const tracker = useTracker();
  const [view, setView] = useState<View>(() => viewFromHash());
  const [workstream, setWorkstream] = useState<WorkstreamId | "all">("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const onHashChange = () => setView(viewFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const changeView = (next: View) => {
    setView(next);
    window.history.replaceState(null, "", `#${next}`);
  };

  const { tasks } = tracker;
  const today = todayISO();
  const stats = useMemo(() => {
    const total = tasks.length;
    return {
      total,
      done: tasks.filter((task) => task.status === "done").length,
      blocked: tasks.filter((task) => task.status === "blocked").length,
      overdue: tasks.filter((task) => healthOf(task, today) === "overdue").length,
      progress: total === 0 ? 0 : Math.round(tasks.reduce((sum, task) => sum + task.progress, 0) / total),
    };
  }, [tasks, today]);

  const visible = useMemo(() => filterTasks(tasks, { workstream, query }), [tasks, workstream, query]);
  const selectedTask = tasks.find((task) => task.id === selected);

  const importFile = async (file: File) => {
    const text = await file.text();
    if (!window.confirm("Replace every current change with the contents of this file?")) return;
    try {
      tracker.importJson(text);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Import failed.");
    }
  };

  return (
    <div className="app">
      <Header
        daysLeft={daysUntil(LAUNCH_TARGET)}
        progress={stats.progress}
        doneCount={stats.done}
        total={stats.total}
        blockedCount={stats.blocked}
        overdueCount={stats.overdue}
        view={view}
        onView={changeView}
        onAdd={() => setAdding(true)}
        onExport={tracker.exportJson}
        onImport={(file) => void importFile(file)}
        onReset={() => {
          if (window.confirm("Discard every change, added item and note, and go back to the seeded plan?")) {
            tracker.resetAll();
          }
        }}
      />

      <div className="app-body">
        <Sidebar
          workstreams={WORKSTREAMS}
          tasks={tasks}
          active={workstream}
          onSelect={setWorkstream}
          query={query}
          onQuery={setQuery}
          onOpenTask={setSelected}
          saveState={tracker.saveState}
          saveError={tracker.saveError}
        />

        <main className="content">
          {view === "timeline" ? <TimelineView tasks={visible} onOpen={setSelected} /> : null}
          {view === "board" ? <BoardView tasks={visible} onOpen={setSelected} /> : null}
          {view === "gates" ? <GatesView allTasks={tasks} tasks={visible} onOpen={setSelected} /> : null}
        </main>
      </div>

      {selectedTask ? (
        <TaskPanel
          key={selectedTask.id}
          task={selectedTask}
          onClose={() => setSelected(null)}
          onStatus={tracker.setStatus}
          onProgress={tracker.setProgress}
          onUpdate={tracker.update}
          onClear={tracker.clearTask}
        />
      ) : null}
      {adding ? (
        <NewTaskPanel
          workstream={workstream === "all" ? "foundation" : workstream}
          onClose={() => setAdding(false)}
          onAdd={(task) => {
            setAdding(false);
            setSelected(tracker.addTask(task));
          }}
        />
      ) : null}
    </div>
  );
}
