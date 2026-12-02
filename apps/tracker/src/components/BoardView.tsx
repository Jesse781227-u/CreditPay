import { STATUS_LABEL, WORKSTREAMS, type Status, type Task } from "../data/plan";
import { formatRange, todayISO } from "../lib/date";
import { HEALTH_LABEL, healthOf } from "../lib/plan-state";

interface BoardViewProps {
  tasks: Task[];
  onOpen: (id: string) => void;
}

const COLUMNS: Status[] = ["todo", "active", "blocked", "done"];

function streamOf(task: Task) {
  return WORKSTREAMS.find((stream) => stream.id === task.workstream);
}

export function BoardView({ tasks, onOpen }: BoardViewProps) {
  const today = todayISO();

  return (
    <div className="board">
      {COLUMNS.map((status) => {
        const items = tasks
          .filter((task) => task.status === status)
          .sort((a, b) => a.start.localeCompare(b.start));
        return (
          <section key={status} className={`board-column status-${status}`}>
            <header className="board-column-head">
              <span className={`legend-dot status-${status}`} />
              <h2>{STATUS_LABEL[status]}</h2>
              <span className="board-count">{items.length}</span>
            </header>

            <div className="board-column-body">
              {items.length === 0 ? (
                <p className="board-empty">Nothing here.</p>
              ) : (
                items.map((task) => {
                  const stream = streamOf(task);
                  const health = healthOf(task, today);
                  return (
                    <article
                      key={task.id}
                      className="card"
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpen(task.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onOpen(task.id);
                        }
                      }}
                    >
                      <div className="card-top">
                        <span className="card-id">{task.id}</span>
                        {task.gate ? <span className="chip chip-gate">Gate</span> : null}
                        {health ? <span className={`chip health-${health}`}>{HEALTH_LABEL[health]}</span> : null}
                      </div>
                      <h3 className="card-title">{task.title}</h3>
                      <div className="card-meta">
                        <span className="ws-tag" style={{ borderColor: stream?.hue, color: stream?.hue }}>
                          {stream?.short}
                        </span>
                        <span>{formatRange(task.start, task.end)}</span>
                      </div>
                      <div className="card-foot">
                        <span className="card-owner">{task.owner}</span>
                        <span className="card-progress">{task.progress}%</span>
                      </div>
                      <div className="card-track" aria-hidden="true">
                        <span style={{ width: `${task.progress}%` }} />
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
