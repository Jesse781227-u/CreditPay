import { LAUNCH_TARGET, STATUS_LABEL, WORKSTREAMS, type Task } from "../data/plan";
import { formatDay, formatRange, todayISO } from "../lib/date";
import { HEALTH_LABEL, healthOf } from "../lib/plan-state";

interface GatesViewProps {
  allTasks: Task[];
  tasks: Task[];
  onOpen: (id: string) => void;
}

export function GatesView({ allTasks, tasks, onOpen }: GatesViewProps) {
  // The verdict always covers every gate; only the list follows the filter.
  const all = allTasks.filter((task) => task.gate);
  const cleared = all.filter((task) => task.status === "done").length;
  const blocked = all.filter((task) => task.status === "blocked").length;
  const go = all.length > 0 && cleared === all.length;
  const gates = tasks.filter((task) => task.gate);
  const today = todayISO();

  return (
    <div className="gates">
      <div className="gates-summary">
        <div>
          <p className="gates-kicker">Launch readiness · {formatDay(LAUNCH_TARGET)}</p>
          <h2>
            <span className={`verdict ${go ? "is-go" : "is-no-go"}`}>{go ? "Go" : "No-go"}</span>
            {cleared} of {all.length} gates cleared
          </h2>
          <p className="gates-body">
            A gate is not a task you can be 80% done with. Until it is closed, the launch is not
            controlled: money can move without a contract, or without a reconciliation trail.
          </p>
        </div>
        <div className={`gates-meter${blocked > 0 ? " has-blockers" : ""}`}>
          <span className="gates-meter-value">{blocked}</span>
          <span className="gates-meter-label">blocked</span>
        </div>
      </div>

      {gates.length === 0 ? (
        <div className="empty-state">
          <p className="empty-title">No gates match this filter.</p>
          <p className="empty-body">Clear the search or pick another workstream.</p>
        </div>
      ) : null}

      <ol className="gate-list">
        {gates.map((gate) => {
          const stream = WORKSTREAMS.find((item) => item.id === gate.workstream);
          const health = healthOf(gate, today);
          return (
            <li key={gate.id} className={`gate status-${gate.status}`}>
              <div className="gate-marker" aria-hidden="true" />
              <div className="gate-main">
                <div className="gate-top">
                  <span className="gate-id">{gate.id}</span>
                  <span className={`pill status-${gate.status}`}>{STATUS_LABEL[gate.status]}</span>
                  {health ? <span className={`chip health-${health}`}>{HEALTH_LABEL[health]}</span> : null}
                  <span className="gate-window">{formatRange(gate.start, gate.end)}</span>
                </div>
                <h3 className="gate-title">{gate.title}</h3>
                <p className="gate-detail">{gate.detail}</p>
                {gate.blocker ? <p className="gate-blocker">{gate.blocker}</p> : null}
                <div className="gate-meta">
                  <span className="ws-tag" style={{ borderColor: stream?.hue, color: stream?.hue }}>
                    {stream?.short}
                  </span>
                  <span>{gate.owner}</span>
                  {gate.spec ? <span className="gate-spec">{gate.spec}</span> : null}
                </div>
              </div>
              <button type="button" className="btn btn-quiet gate-open" aria-label={`Open ${gate.id}`} onClick={() => onOpen(gate.id)}>
                Open
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
