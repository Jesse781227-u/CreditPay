export const DAY_MS = 86_400_000;

export function parseISO(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}

export function toISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function diffDays(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** The reader's calendar day. UTC would still say yesterday just after midnight in Lagos. */
export function todayISO(now = new Date()): string {
  return toISO(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

export function daysUntil(targetISO: string, from = new Date()): number {
  return diffDays(parseISO(todayISO(from)), parseISO(targetISO));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDay(value: string): string {
  const date = parseISO(value);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export function formatRange(start: string, end: string): string {
  const a = parseISO(start);
  const b = parseISO(end);
  if (start === end) return formatDay(start);
  if (a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()) {
    return `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS[a.getUTCMonth()]}`;
  }
  return `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} – ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}`;
}

export interface Week {
  index: number;
  start: string;
  end: string;
  label: string;
  monthLabel: string;
}

export function buildWeeks(planStart: string, planEnd: string): Week[] {
  const start = parseISO(planStart);
  const end = parseISO(planEnd);
  const total = Math.ceil((diffDays(start, end) + 1) / 7);
  return Array.from({ length: total }, (_, index) => {
    const weekStart = addDays(start, index * 7);
    const weekEnd = addDays(weekStart, 6);
    return {
      index,
      start: toISO(weekStart),
      end: toISO(weekEnd),
      label: `${weekStart.getUTCDate()} ${MONTHS[weekStart.getUTCMonth()]}`,
      monthLabel: MONTHS[weekStart.getUTCMonth()] as string,
    };
  });
}

/** Fractional position (0–1) of a date across the plan window. */
export function positionInPlan(dateISO: string, planStart: string, planEnd: string): number {
  const start = parseISO(planStart);
  const end = parseISO(planEnd);
  const total = diffDays(start, end) + 1;
  const offset = diffDays(start, parseISO(dateISO));
  return Math.min(1, Math.max(0, offset / total));
}
