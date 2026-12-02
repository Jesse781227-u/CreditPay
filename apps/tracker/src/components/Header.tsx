import { useRef } from "react";
import { LAUNCH_TARGET, PLAN_START } from "../data/plan";
import { formatDay } from "../lib/date";
import type { View } from "../types";

interface HeaderProps {
  daysLeft: number;
  progress: number;
  doneCount: number;
  total: number;
  blockedCount: number;
  overdueCount: number;
  view: View;
  onView: (view: View) => void;
  onAdd: () => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onReset: () => void;
}

const TABS: { id: View; label: string }[] = [
  { id: "timeline", label: "Timeline" },
  { id: "board", label: "Board" },
  { id: "gates", label: "Launch gates" },
];

export function Header({
  daysLeft,
  progress,
  doneCount,
  total,
  blockedCount,
  overdueCount,
  view,
  onView,
  onAdd,
  onExport,
  onImport,
  onReset,
}: HeaderProps) {
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <header className="app-header">
      <div className="header-top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            CP
          </span>
          <div className="brand-text">
            <p className="brand-kicker">CreditPay · engineering</p>
            <h1>Launch tracker</h1>
          </div>
        </div>

        <div className="header-metrics" role="group" aria-label="Launch metrics">
          <div className="metric metric-countdown">
            <span className="metric-value">{Math.abs(daysLeft)}</span>
            <span className="metric-label">{daysLeft < 0 ? "days past launch" : "days to launch"}</span>
          </div>
          <div className="metric">
            <span className="metric-value">{progress}%</span>
            <span className="metric-label">complete</span>
          </div>
          <div className="metric">
            <span className="metric-value">
              {doneCount}
              <span className="metric-fraction">/{total}</span>
            </span>
            <span className="metric-label">items shipped</span>
          </div>
          <div className={`metric${blockedCount > 0 ? " metric-alert" : ""}`}>
            <span className="metric-value">{blockedCount}</span>
            <span className="metric-label">blocked</span>
          </div>
          <div className={`metric${overdueCount > 0 ? " metric-alert" : ""}`}>
            <span className="metric-value">{overdueCount}</span>
            <span className="metric-label">overdue</span>
          </div>
        </div>

        <div className="header-actions">
          <button type="button" className="btn btn-ghost" onClick={onAdd}>
            Add item
          </button>
          <button type="button" className="btn btn-ghost" onClick={onExport}>
            Export JSON
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => fileInput.current?.click()}>
            Import
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onImport(file);
              event.target.value = "";
            }}
          />
          <button type="button" className="btn btn-ghost" onClick={onReset}>
            Reset
          </button>
        </div>
      </div>

      <div className="header-bottom">
        <nav className="view-tabs" aria-label="Views">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`view-tab${view === tab.id ? " is-active" : ""}`}
              aria-pressed={view === tab.id}
              onClick={() => onView(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <div className="header-window">
          <span className="window-label">Window</span>
          <span className="window-value">
            {formatDay(PLAN_START)} {PLAN_START.slice(0, 4)} → {formatDay(LAUNCH_TARGET)} {LAUNCH_TARGET.slice(0, 4)}
          </span>
        </div>
      </div>

      <div className="header-progress" aria-hidden="true">
        <div className="header-progress-fill" style={{ width: `${progress}%` }} />
      </div>
    </header>
  );
}
