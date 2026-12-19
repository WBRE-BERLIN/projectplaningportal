import { describe, expect, it } from 'vitest';
import type { Task } from '../api';
import { buildRows, filterTasks, isFiltering, moveTargets, NO_FILTER, rowDropTarget } from './taskTree';

function task(id: string, parent_id: string | null, position: number, kind: Task['kind'] = 'task'): Task {
  return { id, parent_id, kind, name: id, position, start_date: null, duration_days: null, is_contractual: false, is_waiting: false, trade_id: null, progress_percent: 0, color: null, is_end: false, workers: null, steps: [], sequence_id: null };
}

const tasks = [
  task('c', null, 2),
  task('g', null, 1, 'group'),
  task('a', null, 0),
  task('g2', 'g', 1, 'group'),
  task('g1', 'g', 0),
  task('leaf', 'g2', 0),
];

describe('buildRows', () => {
  it('orders depth-first by position and numbers the outline', () => {
    const rows = buildRows(tasks);
    expect(rows.map((r) => `${r.number} ${r.task.id} d${r.depth}`)).toEqual(['1 a d0', '2 g d0', '2.1 g1 d1', '2.2 g2 d1', '2.2.1 leaf d2', '3 c d0']);
  });

  it('counts everything below a group', () => {
    const rows = buildRows(tasks);
    expect(rows.find((r) => r.task.id === 'g')?.descendants).toBe(3);
    expect(rows.find((r) => r.task.id === 'a')?.descendants).toBe(0);
  });

  it('hides entries below collapsed groups but keeps numbering', () => {
    const rows = buildRows(tasks, new Set(['g']));
    expect(rows.map((r) => r.number + ' ' + r.task.id)).toEqual(['1 a', '2 g', '3 c']);
  });

  it('shows an entry with a missing parent at the top level', () => {
    const rows = buildRows([task('x', 'gone', 0)]);
    expect(rows.map((r) => r.task.id + r.depth)).toEqual(['x0']);
  });
});

describe('moveTargets', () => {
  const row = (id: string) => buildRows(tasks).find((r) => r.task.id === id)!;

  it('offers no move up for the first and no move down for the last sibling', () => {
    expect(moveTargets(row('a'), tasks).up).toBeNull();
    expect(moveTargets(row('c'), tasks).down).toBeNull();
    expect(moveTargets(row('g'), tasks).up).toEqual({ parent_id: null, position: 0 });
    expect(moveTargets(row('g'), tasks).down).toEqual({ parent_id: null, position: 2 });
  });

  it('indents only into a group directly above, as its last entry', () => {
    expect(moveTargets(row('c'), tasks).indent).toEqual({ parent_id: 'g', position: 2 });
    expect(moveTargets(row('g'), tasks).indent).toBeNull();
    expect(moveTargets(row('a'), tasks).indent).toBeNull();
  });

  it('outdents to directly after the parent', () => {
    expect(moveTargets(row('leaf'), tasks).outdent).toEqual({ parent_id: 'g', position: 2 });
    expect(moveTargets(row('g1'), tasks).outdent).toEqual({ parent_id: null, position: 2 });
    expect(moveTargets(row('a'), tasks).outdent).toBeNull();
  });
});

describe('filterTasks', () => {
  const computed = { leaf: { critical: true }, a: { critical: false } } as unknown as Parameters<typeof filterTasks>[1];
  const withTrade = tasks.map((t) => (t.id === 'leaf' || t.id === 'c' ? { ...t, trade_id: 'roh' } : t));

  it('returns null when nothing is filtered', () => {
    expect(filterTasks(tasks, computed, NO_FILTER)).toBeNull();
    expect(isFiltering({ ...NO_FILTER, text: '  ' })).toBe(false);
  });

  it('keeps the groups above a match and the numbering of the whole plan', () => {
    const visible = filterTasks(withTrade, computed, { ...NO_FILTER, trade: 'roh' });
    expect([...(visible ?? [])].sort()).toEqual(['c', 'g', 'g2', 'leaf']);
    expect(buildRows(withTrade, new Set(), visible).map((r) => `${r.number} ${r.task.id}`)).toEqual(['2 g', '2.2 g2', '2.2.1 leaf', '3 c']);
  });

  it('finds entries without a trade, by name in any case, and without float', () => {
    expect([...(filterTasks(withTrade, computed, { ...NO_FILTER, trade: 'none' }) ?? [])].sort()).toEqual(['a', 'g', 'g1']);
    expect([...(filterTasks(tasks, computed, { ...NO_FILTER, text: 'G1' }) ?? [])].sort()).toEqual(['g', 'g1']);
    expect([...(filterTasks(tasks, computed, { ...NO_FILTER, critical: true }) ?? [])].sort()).toEqual(['g', 'g2', 'leaf']);
    expect(filterTasks(withTrade, computed, { text: 'a', trade: 'roh', critical: true })).toEqual(new Set(['g', 'g2', 'leaf']));
  });

  it('matches a group by name only when nothing else is asked for', () => {
    expect([...(filterTasks(tasks, computed, { ...NO_FILTER, text: 'g2' }) ?? [])].sort()).toEqual(['g', 'g2']);
    expect(filterTasks(tasks, computed, { text: 'g2', trade: 'none', critical: false })?.size).toBe(0);
  });
});

describe('rowDropTarget', () => {
  const rows = [
    { id: 'a', parent_id: null, position: 0 },
    { id: 'b', parent_id: null, position: 1 },
    { id: 'c', parent_id: null, position: 2 },
    { id: 'b1', parent_id: 'b', position: 0 },
    { id: 'b2', parent_id: 'b', position: 1 },
  ];
  it('counts the place without the row that moves', () => {
    expect(rowDropTarget(rows, 'a', 'c', 'after')).toEqual({ parent_id: null, position: 2 });
    expect(rowDropTarget(rows, 'a', 'c', 'before')).toEqual({ parent_id: null, position: 1 });
    expect(rowDropTarget(rows, 'c', 'a', 'before')).toEqual({ parent_id: null, position: 0 });
  });
  it('moves into another level', () => {
    expect(rowDropTarget(rows, 'a', 'b', 'into')).toEqual({ parent_id: 'b', position: 0 });
    expect(rowDropTarget(rows, 'a', 'b1', 'after')).toEqual({ parent_id: 'b', position: 1 });
    expect(rowDropTarget(rows, 'b2', 'a', 'after')).toEqual({ parent_id: null, position: 1 });
  });
  it('refuses a drop that changes nothing, onto itself or into its own rows', () => {
    expect(rowDropTarget(rows, 'a', 'b', 'before')).toBeNull();
    expect(rowDropTarget(rows, 'b', 'a', 'after')).toBeNull();
    expect(rowDropTarget(rows, 'b', 'b', 'after')).toBeNull();
    expect(rowDropTarget(rows, 'b', 'b1', 'before')).toBeNull();
  });
});
