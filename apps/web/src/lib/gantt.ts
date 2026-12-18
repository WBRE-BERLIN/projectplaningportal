import { parseDay, weekday, WorkCalendar, type WorkCalendarInput } from '@takto/scheduling';
import type { DependencyType } from '../api';

/** The visible stretch of time: `days` days from day number `firstDay`, each `dayWidth` px wide. */
export interface Timeline {
  firstDay: number;
  days: number;
  dayWidth: number;
}

/** From the Monday of the project start's week to three weeks after the last date, at least twelve weeks. */
export function timelineFor(projectStart: string, dates: (string | null)[], dayWidth: number): Timeline {
  const start = parseDay(projectStart) ?? 0;
  let first = start;
  let last = start + 60;
  for (const date of dates) {
    const day = date === null ? null : parseDay(date);
    if (day === null) continue;
    first = Math.min(first, day);
    last = Math.max(last, day);
  }
  const firstDay = first - (weekday(first) - 1);
  const end = last + 21;
  return { firstDay, days: end + (7 - weekday(end)) - firstDay + 1, dayWidth };
}

/** Left edge of a day on the timeline. */
export function xOf(timeline: Timeline, day: number): number {
  return (day - timeline.firstDay) * timeline.dayWidth;
}

/** ISO 8601 week number of a day number. */
export function isoWeek(day: number): number {
  // The week belongs to the year of its Thursday.
  const thursday = day - (weekday(day) - 1) + 3;
  const year = new Date(thursday * 86_400_000).getUTCFullYear();
  const firstOfYear = Math.round(Date.UTC(year, 0, 1) / 86_400_000);
  return Math.floor((thursday - firstOfYear) / 7) + 1;
}

/** Working days from `startDay` to `endDay`, both included; never less than one. */
export function workingDaysBetween(calendar: WorkCalendarInput, startDay: number, endDay: number): number {
  if (endDay < startDay) return 1;
  return Math.max(1, new WorkCalendar(calendar, startDay).indexOnOrAfter(endDay + 1));
}

/** The nearest working day before (`step` -1) or after (`step` 1) a day. */
export function nextWorkingDay(calendar: WorkCalendarInput, day: number, step: 1 | -1): number {
  const workCalendar = new WorkCalendar(calendar, day);
  let candidate = day + step;
  // A calendar always has a working weekday, so this ends; the bound only guards against bad data.
  for (let i = 0; i < 3660 && !workCalendar.isWorkingDay(candidate); i++) candidate += step;
  return candidate;
}

/** Runs of days without work, merged, for shading. `holiday` marks closed days that fall on a worked weekday. */
export function offRanges(calendar: WorkCalendarInput, timeline: Timeline): { day: number; length: number; holiday: boolean }[] {
  const workCalendar = new WorkCalendar(calendar, timeline.firstDay);
  const worked = new Set(calendar.workingWeekdays);
  const ranges: { day: number; length: number; holiday: boolean }[] = [];
  for (let day = timeline.firstDay; day < timeline.firstDay + timeline.days; day++) {
    if (workCalendar.isWorkingDay(day)) continue;
    const holiday = worked.has(weekday(day));
    const last = ranges[ranges.length - 1];
    if (last && last.holiday === holiday && last.day + last.length === day) last.length++;
    else ranges.push({ day, length: 1, holiday });
  }
  return ranges;
}

/** Horizontal extent and row of a bar, in px and row index. */
export interface Box {
  x1: number;
  x2: number;
  row: number;
}

const STUB = 10;

/** A bar anywhere on the plan: horizontal extent and the height of its middle, in px. */
export interface Anchor {
  x1: number;
  x2: number;
  y: number;
}

/**
 * Right-angled connector for a dependency between two bars at any height. `gap`: how far above or
 * below the predecessor the line runs when it has to go around.
 */
export function linkPathAt(type: DependencyType, from: Anchor, to: Anchor, gap: number): { path: string; head: string } {
  const leavesRight = type === 'FS' || type === 'FF';
  const entersLeft = type === 'FS' || type === 'SS';
  const sx = leavesRight ? from.x2 : from.x1;
  const ex = entersLeft ? to.x1 : to.x2;
  const y1 = from.y;
  const y2 = to.y;
  const exit = sx + (leavesRight ? STUB : -STUB);
  const entry = ex + (entersLeft ? -STUB : STUB);

  let path: string;
  if (leavesRight === !entersLeft) {
    // Leaves and arrives on the same side (FF on the right, SS on the left): one vertical outside both.
    const x = leavesRight ? Math.max(exit, entry) : Math.min(exit, entry);
    path = `M${sx} ${y1}H${x}V${y2}H${ex}`;
  } else if (leavesRight ? exit <= entry : exit >= entry) {
    path = `M${sx} ${y1}H${exit}V${y2}H${ex}`;
  } else {
    // The successor's end lies behind the exit: go around between the rows.
    const middle = y1 + (y2 >= y1 ? gap : -gap);
    path = `M${sx} ${y1}H${exit}V${middle}H${entry}V${y2}H${ex}`;
  }
  const back = entersLeft ? -6 : 6;
  return { path, head: `${ex},${y2} ${ex + back},${y2 - 4} ${ex + back},${y2 + 4}` };
}

/**
 * Right-angled connector for a dependency, from the predecessor's start or end to the successor's
 * start or end, and the arrow head at the successor. Rows of equal height.
 */
export function linkPath(type: DependencyType, from: Box, to: Box, rowHeight: number): { path: string; head: string } {
  const y = (box: Box) => box.row * rowHeight + rowHeight / 2;
  if (from.row === to.row) return linkPathAt(type, { ...from, y: y(from) }, { ...to, y: y(to) }, -rowHeight / 2);
  return linkPathAt(type, { ...from, y: y(from) }, { ...to, y: y(to) }, rowHeight / 2);
}
