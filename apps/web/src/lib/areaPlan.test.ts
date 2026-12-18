import { describe, expect, it } from 'vitest';
import type { ComputedTask, Task } from '../api';
import { buildAreas } from './areaPlan';

function task(id: string, kind: Task['kind'], parent_id: string | null, position: number): Task {
  return { id, kind, parent_id, position, name: id, start_date: null, duration_days: kind === 'task' ? 1 : kind === 'group' ? null : 0, is_contractual: false, trade_id: null, progress_percent: 0 };
}
function dates(early_start: string, early_finish: string): ComputedTask {
  return { early_start, early_finish, late_start: early_start, late_finish: early_finish, total_float_days: 0, free_float_days: 0, critical: false, deadline_overrun_days: null };
}

const tasks = [
  task('eg', 'group', null, 0),
  task('rohbau', 'task', 'eg', 0),
  task('estrich', 'task', 'eg', 1),
  task('elektro', 'task', 'eg', 2),
  task('og', 'group', null, 1),
  task('wohnung', 'group', 'og', 0),
  task('maler', 'task', 'wohnung', 0),
  task('abnahme', 'milestone', null, 2),
];
const computed = {
  rohbau: dates('2027-03-01', '2027-03-05'),
  estrich: dates('2027-03-08', '2027-03-10'),
  // Overlaps the screed: needs a second line.
  elektro: dates('2027-03-09', '2027-03-12'),
  maler: dates('2027-03-15', '2027-03-17'),
  abnahme: dates('2027-03-18', '2027-03-18'),
};

describe('area plan', () => {
  it('makes one row per group and puts its entries side by side', () => {
    const rows = buildAreas(tasks, computed);
    expect(rows.map((row) => [row.id, row.depth, row.number])).toEqual([
      [null, 0, ''],
      ['eg', 0, '1'],
      ['og', 0, '2'],
      ['wohnung', 1, '2.1'],
    ]);
    expect(rows[0].items.map((item) => item.task.id)).toEqual(['abnahme']);
    expect(rows[1].items.map((item) => [item.task.id, item.lane])).toEqual([
      ['rohbau', 0],
      ['estrich', 0],
      ['elektro', 1],
    ]);
    expect(rows[1].lanes).toBe(2);
    // A group without entries of its own still is a row, one line high.
    expect(rows[2].items).toEqual([]);
    expect(rows[2].lanes).toBe(1);
  });

  it('leaves out rows without a match when filtered and entries without dates', () => {
    const rows = buildAreas(tasks, { ...computed, maler: undefined }, new Set(['estrich', 'maler']));
    expect(rows.map((row) => row.id)).toEqual(['eg']);
    expect(rows[0].items.map((item) => item.task.id)).toEqual(['estrich']);
    expect(rows[0].lanes).toBe(1);
  });

  it('has no row for loose entries when everything is in a group', () => {
    expect(buildAreas(tasks.slice(0, 2), computed)[0].id).toBe('eg');
  });
});
