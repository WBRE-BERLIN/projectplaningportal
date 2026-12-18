import { parseDay } from '@takto/scheduling';
import type { ComputedTask, Task } from '../api';
import { buildRows } from './taskTree';

/** One task or milestone on the row of its area. `start`/`finish`: day numbers; `lane`: which line of the row. */
export interface AreaItem {
  task: Task;
  start: number;
  finish: number;
  lane: number;
}

/**
 * A row of the area plan: a group ("Bereich") with what lies directly in it, the tasks without a
 * group ("loose"), or the milestones without one ("events", always first).
 */
export interface AreaRow {
  /** Unique among the rows: the id of the group, "none" or "events". */
  key: string;
  kind: 'area' | 'loose' | 'events';
  /** Id of the group; null for the entries that are in no group. */
  id: string | null;
  group: Task | null;
  depth: number;
  number: string;
  /** The tasks, as cards on the lines of the row. */
  items: AreaItem[];
  /** The milestones, on the head line of the row (lane 0), by date. */
  marks: AreaItem[];
  /** Lines needed so that no two tasks overlap; at least 1. */
  lanes: number;
  /** Whether further areas lie below this one. */
  hasAreas: boolean;
  /** Closed: the areas below and the tasks are hidden; the milestones of this one stay. */
  collapsed: boolean;
  /** First and last day of everything in the area, as day numbers; null without dates. */
  span: { start: number; finish: number } | null;
}

/**
 * Lays a schedule out by location: every group becomes one row, and the tasks directly in it
 * sit side by side on the time axis. Tasks that overlap in time go on further lines of the same
 * row. The milestones of a group go on its head line; those without a group form the row
 * "events" at the very top. With `visible` (a filter), only these entries are placed and rows
 * without a match are left out. A closed area (`collapsed`) hides the areas below it and its
 * tasks; a filter opens everything.
 */
export function buildAreas(
  tasks: Task[],
  computed: Record<string, ComputedTask | undefined>,
  visible: ReadonlySet<string> | null = null,
  collapsed: ReadonlySet<string> = new Set(),
  /** The line each entry was on before. An entry stays on it while there is room, so moving one does not reshuffle the row. */
  preferred: ReadonlyMap<string, number> = new Map(),
): AreaRow[] {
  const ids = new Set(tasks.map((task) => task.id));
  const direct = new Map<string | null, Task[]>();
  for (const task of tasks) {
    if (task.kind === 'group' || (visible !== null && !visible.has(task.id))) continue;
    const parent = task.parent_id !== null && ids.has(task.parent_id) ? task.parent_id : null;
    direct.set(parent, [...(direct.get(parent) ?? []), task]);
  }

  const place = (entries: Task[]): { items: AreaItem[]; lanes: number } => {
    const dated = entries
      .map((task) => {
        const dates = computed[task.id];
        const start = dates?.early_start ? parseDay(dates.early_start) : null;
        const finish = dates?.early_finish ? parseDay(dates.early_finish) : null;
        return start === null || finish === null ? null : { task, start, finish: Math.max(start, finish) };
      })
      .filter((item): item is { task: Task; start: number; finish: number } => item !== null)
      .sort((a, b) => a.start - b.start || a.finish - b.finish || a.task.position - b.task.position || a.task.id.localeCompare(b.task.id));
    // Greedy by start: the line the entry had before if it is free, else the first free one.
    const lastOnLane: (number | undefined)[] = [];
    const free = (lane: number, start: number) => {
      const last = lastOnLane[lane];
      return last === undefined || last < start;
    };
    const placed = dated.map((item) => {
      const before = preferred.get(item.task.id);
      let lane = before !== undefined && before >= 0 && before < dated.length && free(before, item.start) ? before : 0;
      while (!free(lane, item.start)) lane++;
      lastOnLane[lane] = item.finish;
      return { ...item, lane };
    });
    // Lines that ended up empty are closed, keeping the order of the others.
    const used = [...new Set(placed.map((item) => item.lane))].sort((a, b) => a - b);
    const items = placed.map((item) => ({ ...item, lane: used.indexOf(item.lane) }));
    return { items, lanes: Math.max(1, used.length) };
  };

  const closed = visible === null ? collapsed : new Set<string>();
  const parents = new Set(tasks.filter((task) => task.kind === 'group' && task.parent_id !== null).map((task) => task.parent_id));
  const split = (entries: Task[], withTasks = true) => {
    const marks = place(entries.filter((task) => task.kind === 'milestone')).items.map((item) => ({ ...item, lane: 0 }));
    return { ...place(withTasks ? entries.filter((task) => task.kind !== 'milestone') : []), marks };
  };
  const rows: AreaRow[] = [];
  const loose = split(direct.get(null) ?? []);
  const top = { id: null, group: null, depth: 0, number: '', hasAreas: false, collapsed: false, span: null };
  if (loose.marks.length > 0) rows.push({ ...top, key: 'events', kind: 'events', items: [], lanes: 1, marks: loose.marks });
  if (loose.items.length > 0) rows.push({ ...top, key: 'none', kind: 'loose', items: loose.items, lanes: loose.lanes, marks: [] });
  for (const row of buildRows(tasks, closed)) {
    if (row.task.kind !== 'group') continue;
    const isClosed = closed.has(row.task.id);
    const placed = split(direct.get(row.task.id) ?? [], !isClosed);
    if (visible !== null && placed.items.length === 0 && placed.marks.length === 0) continue;
    const dates = computed[row.task.id];
    const start = dates?.early_start ? parseDay(dates.early_start) : null;
    const finish = dates?.early_finish ? parseDay(dates.early_finish) : null;
    rows.push({
      key: row.task.id,
      kind: 'area',
      id: row.task.id,
      group: row.task,
      depth: row.depth,
      number: row.number,
      hasAreas: parents.has(row.task.id),
      collapsed: isClosed,
      span: start === null || finish === null ? null : { start, finish: Math.max(start, finish) },
      ...placed,
    });
  }
  return rows;
}

export type CardStatus = 'done' | 'late' | 'running' | 'open';

/**
 * How an entry stands on `today` (a day number): finished, behind its dates (should have ended,
 * or should have begun and has not), in work, or still ahead.
 */
export function cardStatus(progress: number, start: number, finish: number, today: number): CardStatus {
  if (progress >= 100) return 'done';
  if (finish < today || (progress === 0 && start < today)) return 'late';
  return progress > 0 || start <= today ? 'running' : 'open';
}

/**
 * How many entries (or, with `weight`, how many workers) are in work in each calendar week. `firstDay` is the Monday the count begins
 * on; an entry counts in every week it touches.
 */
export function weeklyLoad(items: { start: number; finish: number; weight?: number }[], firstDay: number, weeks: number): { counts: number[]; peak: number } {
  const counts = new Array<number>(Math.max(0, weeks)).fill(0);
  for (const item of items) {
    const from = Math.max(0, Math.floor((item.start - firstDay) / 7));
    const to = Math.min(counts.length - 1, Math.floor((item.finish - firstDay) / 7));
    for (let week = from; week <= to; week++) counts[week] += item.weight ?? 1;
  }
  return { counts, peak: counts.reduce((max, count) => Math.max(max, count), 0) };
}
