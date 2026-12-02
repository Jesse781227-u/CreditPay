import type { CSSProperties } from "react";
import { LAUNCH_TARGET, PLAN_END, PLAN_START, WORKSTREAMS, type Task } from "../data/plan";
import {
  addDays,
  buildWeeks,
  formatDay,
  formatRange,
  parseISO,
  positionInPlan,
  todayISO,
} from "../lib/date";
import { HEALTH_LABEL, healthOf } from "../lib/plan-state";

interface TimelineViewProps {
  tasks: Task[];
  onOpen: (id: string) => void;
}

const WEEKS = buildWeeks(PLAN_START, PLAN_END);

/** Left offset of a date line inside the timeline body, past the label column. */
function lineLeft(dateISO: string): string {
  const position = positionInPlan(dateISO, PLAN_START, PLAN_END);
  return `calc(var(--label-width) + (100% - var(--label-width)) * ${position})`;
}

function monthsOf(weeks: typeof WEEKS) {
  const groups: { label: string; span: number }[] = [];
  for (const week of weeks) {
    const last = groups[groups.length - 1];
    if (last && last.label === week.monthLabel) last.span += 1;
    else groups.push({ label: week.monthLabel, span: 1 });
  }
  return groups;
}

const MONTH_GROUPS = monthsOf(WEEKS);

export function TimelineView({ tasks, onOpen }: TimelineViewProps) {
  const today = todayISO();
  const todayVisible = today >= PLAN_START && today <= PLAN_END;

  if (tasks.length === 0) {
    return (
      <div className="empty-state">
        <p className="empty-title">No tasks match this filter.</p>
        <p className="empty-body">Clear the search or pick another workstream.</p>
      </div>
    );
  }

  return (
    <div className="timeline">
      <div className="timeline-scroll">
        <div className="timeline-inner" style={{ "--weeks": WEEKS.length } as CSSProperties}>
          <div className="timeline-header">
            <div className="timeline-corner">
              <span>Work item</span>
              <span className="corner-hint">click a row for detail</span>
            </div>
            <div className="timeline-weeks">
              <div className="timeline-months">
                {MONTH_GROUPS.map((group) => (
                  <span key={`${group.label}-${group.span}`} style={{ flex: group.span }}>
                    {group.label}
                  </span>
                ))}
              </div>
              <div className="timeline-week-row">
                {WEEKS.map((week) => (
                  <span
                    key={week.index}
                    className={`timeline-week${week.start <= today && week.end >= today ? " is-current" : ""}`}
                  >
                    <em>W{week.index + 1}</em>
                    {formatDay(week.start)}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="timeline-body">
            {todayVisible ? (
              <div className="timeline-today" style={{ left: lineLeft(today) }}>
                <span>today</span>
              </div>
            ) : null}

            <div className="timeline-launch" style={{ left: lineLeft(LAUNCH_TARGET) }}>
              <span>launch</span>
            </div>

            {WORKSTREAMS.map((stream) => {
              const items = tasks.filter((task) => task.workstream === stream.id);
              if (items.length === 0) return null;
              return (
                <section key={stream.id} className="timeline-group">
                  <div className="timeline-group-head">
                    <span className="group-swatch" style={{ background: stream.hue }} />
                    {stream.name}
                    <span className="group-count">{items.length}</span>
                  </div>

                  {items.map((task) => {
                    const health = healthOf(task, today);
                    const endExclusive = addDays(parseISO(task.end), 1);
                    const left = positionInPlan(task.start, PLAN_START, PLAN_END) * 100;
                    const right = positionInPlan(
                      endExclusive.toISOString().slice(0, 10),
                      PLAN_START,
                      PLAN_END,
                    ) * 100;
                    const width = Math.max(right - left, 100 / WEEKS.length / 7);

                    return (
                      <div
                        key={task.id}
                        className={`tl-row status-${task.status}`}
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
                        <div className="tl-label">
                          <span className="tl-id">{task.id}</span>
                          <span className="tl-title">{task.title}</span>
                          <span className="tl-meta">
                            {health ? <b className={`tl-health health-${health}`}>{HEALTH_LABEL[health]}</b> : null}
                            {formatRange(task.start, task.end)} · {task.owner}
                          </span>
                        </div>
                        <div className="tl-track">
                          <div
                            className="tl-bar"
                            style={{ left: `${left}%`, width: `${width}%` }}
                            title={`${task.title} · ${formatRange(task.start, task.end)}`}
                          >
                            {task.status === "active" ? (
                              <span className="tl-bar-fill" style={{ width: `${task.progress}%` }} />
                            ) : null}
                            {task.gate ? <span className="tl-gate" title="Launch gate" /> : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </div>
      </div>

      <div className="timeline-footer">
        <span className="chip chip-launch">
          Launch target {formatDay(LAUNCH_TARGET)} {LAUNCH_TARGET.slice(0, 4)}
        </span>
        <span className="timeline-note">
          {WEEKS.length} weeks · durations are estimates, not commitments
        </span>
      </div>
    </div>
  );
}
