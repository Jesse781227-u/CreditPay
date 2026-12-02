import { useState, type FormEvent } from "react";
import { LAUNCH_TARGET, WORKSTREAMS, type Task, type WorkstreamId } from "../data/plan";
import { todayISO } from "../lib/date";
import { LIMITS } from "../lib/plan-state";
import { Panel } from "./Panel";

interface NewTaskPanelProps {
  workstream: WorkstreamId;
  onAdd: (task: Omit<Task, "id" | "status" | "progress">) => void;
  onClose: () => void;
}

export function NewTaskPanel({ workstream, onAdd, onClose }: NewTaskPanelProps) {
  const [title, setTitle] = useState("");
  const [stream, setStream] = useState(workstream);
  const [owner, setOwner] = useState("You");
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(LAUNCH_TARGET);
  const [gate, setGate] = useState(false);
  const [detail, setDetail] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    onAdd({ title: title.trim(), workstream: stream, owner: owner.trim(), start, end, gate, detail: detail.trim() });
  };

  return (
    <Panel labelledBy="new-title" onClose={onClose}>
      <form className="panel-form" onSubmit={submit}>
        <header className="panel-head">
          <h2 id="new-title" className="panel-title">
            Add item
          </h2>
          <button type="button" className="panel-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <label className="field">
          <span className="panel-label">Title</span>
          <input required maxLength={LIMITS.title} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="field">
          <span className="panel-label">Workstream</span>
          <select value={stream} onChange={(event) => setStream(event.target.value as WorkstreamId)}>
            {WORKSTREAMS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <div className="field-grid">
          <label className="field">
            <span className="panel-label">Start</span>
            <input type="date" required value={start} onChange={(event) => setStart(event.target.value)} />
          </label>
          <label className="field">
            <span className="panel-label">Due</span>
            <input type="date" required min={start} value={end} onChange={(event) => setEnd(event.target.value)} />
          </label>
        </div>
        <label className="field">
          <span className="panel-label">Owner</span>
          <input maxLength={LIMITS.owner} value={owner} onChange={(event) => setOwner(event.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={gate} onChange={(event) => setGate(event.target.checked)} />
          Launch gate: launch cannot go ahead until this is done
        </label>
        <label className="field">
          <span className="panel-label">Detail</span>
          <textarea
            rows={4}
            maxLength={LIMITS.detail}
            value={detail}
            onChange={(event) => setDetail(event.target.value)}
          />
        </label>

        <footer className="panel-foot">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-solid">
            Add item
          </button>
        </footer>
      </form>
    </Panel>
  );
}
