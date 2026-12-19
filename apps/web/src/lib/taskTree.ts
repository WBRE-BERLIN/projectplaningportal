import { locale } from '../i18n/lang';
import type { ComputedTask, Task } from '../api';

export interface TaskRow {
  task: Task;
  depth: number;
  /** Outline number such as "2.1.3". */
  number: string;
  /** Siblings below the same parent, in order. */
  siblings: Task[];
  index: number;
  /** Number of entries anywhere below this one. */
  descendants: number;
}

/**
 * Turns the flat task list of a schedule into display rows: depth-first, siblings by position.
 * Entries below a collapsed group are left out. An entry whose parent is missing is shown at
 * the top level rather than hidden. With `visible`, only these entries become rows; numbers,
 * siblings and counts still describe the whole plan.
 */
export function buildRows(tasks: Task[], collapsed: ReadonlySet<string> = new Set(), visible: ReadonlySet<string> | null = null): TaskRow[] {
  const ids = new Set(tasks.map((t) => t.id));
  const children = new Map<string | null, Task[]>();
  for (const task of tasks) {
    const parent = task.parent_id !== null && ids.has(task.parent_id) ? task.parent_id : null;
    const list = children.get(parent) ?? [];
    list.push(task);
    children.set(parent, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));

  const countBelow = (id: string): number => (children.get(id) ?? []).reduce((sum, child) => sum + 1 + countBelow(child.id), 0);

  const rows: TaskRow[] = [];
  const visit = (parent: string | null, depth: number, prefix: string, seen: Set<string>) => {
    const siblings = children.get(parent) ?? [];
    siblings.forEach((task, index) => {
      if (seen.has(task.id)) return; // defensive: never loop on corrupt data
      const number = prefix + (index + 1);
      if (visible === null || visible.has(task.id)) rows.push({ task, depth, number, siblings, index, descendants: countBelow(task.id) });
      if (!collapsed.has(task.id)) visit(task.id, depth + 1, number + '.', new Set(seen).add(task.id));
    });
  };
  visit(null, 0, '', new Set());
  return rows;
}

export interface MoveTarget {
  parent_id: string | null;
  position: number;
}

/** Where a row lands for each of the four structure buttons, or null when that move is impossible. */
export function moveTargets(row: TaskRow, tasks: Task[]): Record<'up' | 'down' | 'indent' | 'outdent', MoveTarget | null> {
  const { task, siblings, index } = row;
  const previous = index > 0 ? siblings[index - 1] : null;
  const parent = task.parent_id === null ? null : (tasks.find((t) => t.id === task.parent_id) ?? null);

  return {
    up: index > 0 ? { parent_id: task.parent_id, position: index - 1 } : null,
    down: index < siblings.length - 1 ? { parent_id: task.parent_id, position: index + 1 } : null,
    // Into the group directly above, as its last entry.
    indent: previous?.kind === 'group' ? { parent_id: previous.id, position: tasks.filter((t) => t.parent_id === previous.id).length } : null,
    // To the parent's level, directly after the parent.
    outdent: parent ? { parent_id: parent.parent_id, position: parent.position + 1 } : null,
  };
}

export interface TaskFilter {
  /** Part of the name, any case. */
  text: string;
  /** '' = every trade, 'none' = entries without a trade, otherwise the id of a trade. */
  trade: string;
  /** Only entries without float. */
  critical: boolean;
}

export const NO_FILTER: TaskFilter = { text: '', trade: '', critical: false };

export function isFiltering(filter: TaskFilter): boolean {
  return filter.text.trim() !== '' || filter.trade !== '' || filter.critical;
}

/**
 * The entries a filter leaves visible: every match plus the groups above it, so the structure
 * stays readable. Groups have neither trade nor float; they match by name only, and only when
 * the name is all that is asked for. Returns null when nothing is filtered.
 */
export function filterTasks(tasks: Task[], computed: Record<string, ComputedTask | undefined>, filter: TaskFilter): Set<string> | null {
  if (!isFiltering(filter)) return null;
  const text = filter.text.trim().toLocaleLowerCase(locale);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visible = new Set<string>();
  for (const task of tasks) {
    if (text !== '' && !task.name.toLocaleLowerCase(locale).includes(text)) continue;
    if (task.kind === 'group' && (filter.trade !== '' || filter.critical)) continue;
    if (filter.trade !== '' && (filter.trade === 'none' ? task.trade_id !== null : task.trade_id !== filter.trade)) continue;
    if (filter.critical && !computed[task.id]?.critical) continue;
    for (let current: Task | undefined = task; current && !visible.has(current.id); current = current.parent_id ? byId.get(current.parent_id) : undefined) {
      visible.add(current.id);
    }
  }
  return visible;
}

/**
 * Where a row lands when it is dropped on another one: before or after it among its siblings, or
 * into it as the first entry. Null when that is no move (same place) or not possible (onto itself
 * or into something below itself). `position` counts the siblings without the row that moves.
 */
export function rowDropTarget(tasks: Pick<Task, 'id' | 'parent_id' | 'position'>[], draggedId: string, targetId: string, where: 'before' | 'after' | 'into'): { parent_id: string | null; position: number } | null {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const dragged = byId.get(draggedId);
  const target = byId.get(targetId);
  if (!dragged || !target) return null;
  for (let at: string | null = targetId; at; at = byId.get(at)?.parent_id ?? null) if (at === draggedId) return null;
  const siblingsOf = (parent: string | null) => tasks.filter((task) => task.parent_id === parent).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const parent_id = where === 'into' ? target.id : target.parent_id;
  const others = siblingsOf(parent_id).filter((task) => task.id !== draggedId);
  const position = where === 'into' ? 0 : others.findIndex((task) => task.id === targetId) + (where === 'after' ? 1 : 0);
  if (dragged.parent_id === parent_id && siblingsOf(parent_id).findIndex((task) => task.id === draggedId) === position) return null;
  return { parent_id, position };
}
