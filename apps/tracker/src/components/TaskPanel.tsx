import { useEffect, useState } from "react";
import { STATUS_LABEL, WORKSTREAMS, type Status, type Task } from "../data/plan";
import { todayISO } from "../lib/date";
import { HEALTH_LABEL, LIMITS, healthOf, isDay, isSeeded, type Override } from "../lib/plan-state";
import { Panel } from "./Panel";

interface TaskPanelProps {
  task: Task;
  onClose: () => void;
  onStatus: (id: string, status: Status) => void;
  onProgress: (id: string, progress: number) => void;
  onUpdate: (id: string, change: Override) => void;
  onClear: (id: string) => void;
}

const STATUSES: Status[] = ["todo", "active", "blocked", "done"];

export function TaskPanel({ task, onClose, onStatus, onProgress, onUpdate, onClear }: TaskPanelProps) {
  const stream = WORKSTREAMS.find((item) => item.id === task.workstream);
  const health = healthOf(task, todayISO());
  const seeded = isSeeded(task.id);

  // A title may be empty while being retyped, but is never saved that way.
  const [title, setTitle] = useState(task.title);
  useEffect(() => setTitle(task.title), [task.id, task.title]);

  const setDay = (key: "start" | "end", value: string) => {
    if (!isDay(value)) return;
    if (key === "start") onUpdate(task.id, value > task.end ? { start: value, end: value } : { start: value });
    else onUpdate(task.id, value < task.start ? { start: value, end: value } : { end: value });
  };

  return (
    <Panel labelledBy="panel-title" onClose={onClose}>
      <header className="panel-head">
        <div>
          <span className="panel-id">{task.id}</span>
          <span className="ws-tag" style={{ borderColor: stream?.hue, color: stream?.hue }}>
            {stream?.name}
          </span>
          {task.gate ? <span className="chip chip-gate">Launch gate</span> : null}
          {health ? <span className={`chip health-${health}`}>{HEALTH_LABEL[health]}</span> : null}
        </div>
        <button type="button" className="panel-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>

      <h2 id="panel-title" className="panel-title">
        {task.title}
      </h2>
      {task.detail ? <p className="panel-detail">{task.detail}</p> : null}

      <div className="panel-section">
        <p className="panel-label">Status</p>
        <div className="status-switch">
          {STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              className={`status-option status-${status}${task.status === status ? " is-active" : ""}`}
              aria-pressed={task.status === status}
              onClick={() => onStatus(task.id, status)}
            >
              {STATUS_LABEL[status]}
            </button>
          ))}
        </div>
      </div>

      {task.status === "blocked" ? (
        <label className="field">
          <span className="panel-label">What is blocking it</span>
          <textarea
            className="is-blocker"
            rows={2}
            maxLength={LIMITS.blocker}
            value={task.blocker ?? ""}
            placeholder="Who or what are we waiting on?"
            onChange={(event) => onUpdate(task.id, { blocker: event.target.value })}
          />
        </label>
      ) : null}

      <div className="panel-section">
        <div className="panel-label-row">
          <p className="panel-label">Progress</p>
          <span className="panel-value">{task.progress}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={task.progress}
          aria-label="Progress"
          onChange={(event) => onProgress(task.id, Number(event.target.value))}
        />
      </div>

      <div className="field-grid">
        <label className="field">
          <span className="panel-label">Start</span>
          <input type="date" value={task.start} onChange={(event) => setDay("start", event.target.value)} />
        </label>
        <label className="field">
          <span className="panel-label">Due</span>
          <input type="date" value={task.end} onChange={(event) => setDay("end", event.target.value)} />
        </label>
        <label className="field">
          <span className="panel-label">Owner</span>
          <input
            maxLength={LIMITS.owner}
            value={task.owner}
            onChange={(event) => onUpdate(task.id, { owner: event.target.value })}
          />
        </label>
        <div className="field">
          <span className="panel-label">Spec</span>
          <span className="field-static">{task.spec ?? "—"}</span>
        </div>
      </div>

      <label className="field">
        <span className="panel-label">Title</span>
        <input
          maxLength={LIMITS.title}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            if (event.target.value.trim()) onUpdate(task.id, { title: event.target.value });
          }}
          onBlur={() => setTitle(task.title)}
        />
      </label>

      <label className="field">
        <span className="panel-label">Note</span>
        <textarea
          rows={5}
          maxLength={LIMITS.note}
          value={task.note ?? ""}
          placeholder="What is actually true right now?"
          onChange={(event) => onUpdate(task.id, { note: event.target.value })}
        />
      </label>

      <footer className="panel-foot">
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => {
            const question = seeded
              ? `Discard every change and note on ${task.id}?`
              : `Delete ${task.id}? It only exists in this tracker.`;
            if (!window.confirm(question)) return;
            if (!seeded) onClose();
            onClear(task.id);
          }}
        >
          {seeded ? "Clear my changes" : "Delete item"}
        </button>
        <button type="button" className="btn btn-solid" onClick={onClose}>
          Close
        </button>
      </footer>
    </Panel>
  );
}
