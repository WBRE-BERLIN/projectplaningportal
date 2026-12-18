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

/** A row of the area plan: a group ("Bereich") with what lies directly in it, or the entries without one. */
export interface AreaRow {
  /** Id of the group; null for the entries that are in no group. */
  id: string | null;
  group: Task | null;
  depth: number;
  number: string;
  items: AreaItem[];
  /** Lines needed so that no two entries overlap; at least 1. */
  lanes: number;
}

/**
 * Lays a schedule out by location: every group becomes one row, and the tasks and milestones
 * directly in it sit side by side on the time axis. Entries that overlap in time go on further
 * lines of the same row. With `visible` (a filter), only these entries are placed and rows
 * without a match are left out.
 */
export function buildAreas(tasks: Task[], computed: Record<string, ComputedTask | undefined>, visible: ReadonlySet<string> | null = null): AreaRow[] {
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
    // Greedy: the first line whose last entry has ended.
    const lastOnLane: number[] = [];
    const items = dated.map((item) => {
      let lane = lastOnLane.findIndex((last) => last < item.start);
      if (lane === -1) lane = lastOnLane.length;
      lastOnLane[lane] = item.finish;
      return { ...item, lane };
    });
    return { items, lanes: Math.max(1, lastOnLane.length) };
  };

  const rows: AreaRow[] = [];
  const loose = direct.get(null) ?? [];
  if (loose.length > 0) rows.push({ id: null, group: null, depth: 0, number: '', ...place(loose) });
  for (const row of buildRows(tasks)) {
    if (row.task.kind !== 'group') continue;
    const placed = place(direct.get(row.task.id) ?? []);
    if (visible !== null && placed.items.length === 0) continue;
    rows.push({ id: row.task.id, group: row.task, depth: row.depth, number: row.number, ...placed });
  }
  return rows;
}
