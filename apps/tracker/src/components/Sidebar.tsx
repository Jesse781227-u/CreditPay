import type { Task, Workstream, WorkstreamId } from "../data/plan";
import { STATUS_LABEL, type Status } from "../data/plan";
import { formatDay, todayISO } from "../lib/date";
import { HEALTH_LABEL, healthOf, type Health } from "../lib/plan-state";
import type { SaveState } from "../lib/store";

interface SidebarProps {
  workstreams: Workstream[];
  tasks: Task[];
  active: WorkstreamId | "all";
  onSelect: (id: WorkstreamId | "all") => void;
  query: string;
  onQuery: (value: string) => void;
  onOpenTask: (id: string) => void;
  saveState: SaveState;
  saveError: string | null;
}

const LEGEND: Status[] = ["done", "active", "blocked", "todo"];
const URGENCY: Health[] = ["overdue", "past-launch", "late-start", "due-soon"];

const SAVE_LABEL: Record<SaveState, string> = {
  loading: "Loading…",
  saving: "Saving…",
  saved: "Saved to the project",
  browser: "Tracker server not reachable. Edits are kept in this browser and saved when it is back.",
  error: "Not saved",
};

function averageProgress(tasks: Task[]): number {
  if (tasks.length === 0) return 0;
  return Math.round(tasks.reduce((sum, task) => sum + task.progress, 0) / tasks.length);
}

export function Sidebar({
  workstreams,
  tasks,
  active,
  onSelect,
  query,
  onQuery,
  onOpenTask,
  saveState,
  saveError,
}: SidebarProps) {
  const today = todayISO();
  const attention = tasks
    .flatMap((task) => {
      const health = healthOf(task, today);
      return health ? [{ task, health }] : [];
    })
    .sort((a, b) => URGENCY.indexOf(a.health) - URGENCY.indexOf(b.health) || a.task.end.localeCompare(b.task.end));
  const blocked = tasks.filter((task) => task.status === "blocked");

  return (
    <aside className="sidebar">
      <div className="sidebar-section">
        <label className="search">
          <span className="search-label">Search</span>
          <input
            type="search"
            value={query}
            placeholder="Task, owner, id…"
            onChange={(event) => onQuery(event.target.value)}
          />
        </label>
      </div>

      <div className="sidebar-section">
        <p className="sidebar-heading">Workstreams</p>
        <button
          type="button"
          className={`ws-row${active === "all" ? " is-active" : ""}`}
          onClick={() => onSelect("all")}
        >
          <span className="ws-swatch" style={{ background: "var(--ink)" }} />
          <span className="ws-name">All work</span>
          <span className="ws-count">{tasks.length}</span>
          <span className="ws-progress">
            <span style={{ width: `${averageProgress(tasks)}%` }} />
          </span>
        </button>

        {workstreams.map((workstream) => {
          const items = tasks.filter((task) => task.workstream === workstream.id);
          if (items.length === 0) return null;
          return (
            <button
              key={workstream.id}
              type="button"
              className={`ws-row${active === workstream.id ? " is-active" : ""}`}
              onClick={() => onSelect(workstream.id)}
            >
              <span className="ws-swatch" style={{ background: workstream.hue }} />
              <span className="ws-name">{workstream.short}</span>
              <span className="ws-count">{items.length}</span>
              <span className="ws-progress">
                <span style={{ width: `${averageProgress(items)}%`, background: workstream.hue }} />
              </span>
            </button>
          );
        })}
      </div>

      <div className="sidebar-section">
        <p className="sidebar-heading">
          Schedule <span className="heading-count">{attention.length}</span>
        </p>
        {attention.length === 0 ? (
          <p className="sidebar-empty">Nothing overdue or due this week.</p>
        ) : (
          <ul className="blocked-list">
            {attention.map(({ task, health }) => (
              <li key={task.id}>
                <button
                  type="button"
                  className={`blocked-item attention-${health}`}
                  onClick={() => onOpenTask(task.id)}
                >
                  <span className="blocked-id">
                    {task.id} · {HEALTH_LABEL[health]}
                  </span>
                  <span className="blocked-title">{task.title}</span>
                  <span className="blocked-reason">Due {formatDay(task.end)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="sidebar-section">
        <p className="sidebar-heading">
          Blocked <span className="heading-count">{blocked.length}</span>
        </p>
        {blocked.length === 0 ? (
          <p className="sidebar-empty">Nothing blocked.</p>
        ) : (
          <ul className="blocked-list">
            {blocked.map((task) => (
              <li key={task.id}>
                <button type="button" className="blocked-item" onClick={() => onOpenTask(task.id)}>
                  <span className="blocked-id">{task.id}</span>
                  <span className="blocked-title">{task.title}</span>
                  {task.blocker ? <span className="blocked-reason">{task.blocker}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="sidebar-section sidebar-legend">
        <p className="sidebar-heading">Legend</p>
        <ul>
          {LEGEND.map((status) => (
            <li key={status}>
              <span className={`legend-dot status-${status}`} />
              {STATUS_LABEL[status]}
            </li>
          ))}
        </ul>
      </div>

      <p className={`sidebar-footnote save-${saveState}`} role="status">
        {SAVE_LABEL[saveState]}
        {saveError ? `: ${saveError}` : ""}
      </p>
    </aside>
  );
}
