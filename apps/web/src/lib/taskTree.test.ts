import { describe, expect, it } from 'vitest';
import type { Task } from '../api';
import { buildRows, moveTargets } from './taskTree';

function task(id: string, parent_id: string | null, position: number, kind: Task['kind'] = 'task'): Task {
  return { id, parent_id, kind, name: id, position, start_date: null, duration_days: null, is_contractual: false, trade_id: null };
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
