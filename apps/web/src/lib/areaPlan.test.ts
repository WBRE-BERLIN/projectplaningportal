import { describe, expect, it } from 'vitest';
import type { ComputedTask, Task } from '../api';
import { parseDay } from '@takto/scheduling';
import { buildAreas, cardStatus, weeklyLoad } from './areaPlan';

function task(id: string, kind: Task['kind'], parent_id: string | null, position: number): Task {
  return { id, kind, parent_id, position, name: id, start_date: null, duration_days: kind === 'task' ? 1 : kind === 'group' ? null : 0, is_contractual: false, is_waiting: false, trade_id: null, progress_percent: 0, color: null, is_end: false, workers: null, steps: [], sequence_id: null };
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
    expect(rows.map((row) => [row.key, row.depth, row.number])).toEqual([
      ['events', 0, ''],
      ['eg', 0, '1'],
      ['og', 0, '2'],
      ['wohnung', 1, '2.1'],
    ]);
    // A milestone without a group is an event, on the head line of the first row.
    expect(rows[0].marks.map((item) => item.task.id)).toEqual(['abnahme']);
    expect(rows[0].items).toEqual([]);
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

describe('closed areas and spans', () => {
  const withGroups = { ...computed, og: dates('2027-03-15', '2027-03-17'), wohnung: dates('2027-03-15', '2027-03-17'), eg: dates('2027-03-01', '2027-03-12') };

  it('knows which areas hold further areas and what they span', () => {
    const rows = buildAreas(tasks, withGroups);
    const og = rows.find((row) => row.id === 'og');
    expect(og?.hasAreas).toBe(true);
    expect(og?.span).toEqual({ start: parseDay('2027-03-15'), finish: parseDay('2027-03-17') });
    expect(rows.find((row) => row.id === 'eg')?.hasAreas).toBe(false);
  });

  it('hides what lies below a closed area and keeps its milestones', () => {
    const more = [...tasks, task('richtfest', 'milestone', 'eg', 3)];
    const rows = buildAreas(more, { ...withGroups, richtfest: dates('2027-03-12', '2027-03-12') }, null, new Set(['eg', 'og']));
    expect(rows.map((row) => row.key)).toEqual(['events', 'eg', 'og']);
    expect(rows[1].collapsed).toBe(true);
    expect(rows[1].items).toEqual([]);
    expect(rows[1].marks.map((item) => item.task.id)).toEqual(['richtfest']);
  });

  it('opens everything while a filter is set', () => {
    const rows = buildAreas(tasks, withGroups, new Set(['og', 'wohnung', 'maler']), new Set(['og']));
    expect(rows.map((row) => row.id)).toEqual(['wohnung']);
  });
});

describe('cardStatus', () => {
  it('tells finished, late, running and open apart', () => {
    expect(cardStatus(100, 10, 12, 20)).toBe('done');
    expect(cardStatus(50, 10, 12, 20)).toBe('late');
    expect(cardStatus(0, 10, 30, 20)).toBe('late');
    expect(cardStatus(0, 20, 30, 20)).toBe('running');
    expect(cardStatus(25, 10, 30, 20)).toBe('running');
    expect(cardStatus(0, 21, 30, 20)).toBe('open');
  });
});

describe('weeklyLoad', () => {
  it('counts an entry in every week it touches', () => {
    // Weeks from day 0: 0–6, 7–13, 14–20.
    const load = weeklyLoad([{ start: 0, finish: 8 }, { start: 7, finish: 7 }, { start: 13, finish: 14 }, { start: -5, finish: -1 }, { start: 40, finish: 50 }], 0, 3);
    expect(load.counts).toEqual([1, 3, 1]);
    expect(load.peak).toBe(3);
  });
});

describe('lines stay put', () => {
  it('keeps an entry on its line when another one moves in front of it', () => {
    const row = [task('g', 'group', null, 0), task('a', 'task', 'g', 0), task('b', 'task', 'g', 1)];
    const before = buildAreas(row, { a: dates('2027-03-01', '2027-03-10'), b: dates('2027-03-05', '2027-03-05') });
    const lanes = new Map(before[0].items.map((item) => [item.task.id, item.lane]));
    expect(lanes.get('a')).toBe(0);
    expect(lanes.get('b')).toBe(1);
    // "b" now starts first; without a memory it would take the first line.
    const after = buildAreas(row, { a: dates('2027-03-02', '2027-03-10'), b: dates('2027-03-01', '2027-03-01') }, null, new Set(), lanes);
    expect(new Map(after[0].items.map((item) => [item.task.id, item.lane]))).toEqual(lanes);
  });

  it('puts the milestones of an area on its head line, whatever the tasks do', () => {
    const row = [task('g', 'group', null, 0), task('a', 'task', 'g', 0), task('m', 'milestone', 'g', 1), task('lose', 'task', null, 1)];
    const rows = buildAreas(row, { a: dates('2027-03-01', '2027-03-10'), m: dates('2027-03-05', '2027-03-05'), lose: dates('2027-03-01', '2027-03-02') });
    expect(rows.map((r) => r.key)).toEqual(['none', 'g']);
    expect(rows[1].lanes).toBe(1);
    expect(rows[1].marks.map((item) => [item.task.id, item.lane])).toEqual([['m', 0]]);
  });

  it('closes a line that is no longer needed', () => {
    const row = [task('g', 'group', null, 0), task('a', 'task', 'g', 0), task('b', 'task', 'g', 1)];
    const after = buildAreas(row, { a: dates('2027-03-01', '2027-03-02'), b: dates('2027-03-08', '2027-03-09') }, null, new Set(), new Map([['a', 1], ['b', 1]]));
    expect(after[0].lanes).toBe(1);
    expect(after[0].items.map((item) => item.lane)).toEqual([0, 0]);
  });
});

describe('weeklyLoad with weights', () => {
  it('adds up the workers of the entries of a week', () => {
    const monday = parseDay('2027-03-01')!;
    const load = weeklyLoad([{ start: monday, finish: monday + 8, weight: 3 }, { start: monday + 7, finish: monday + 9, weight: 2 }, { start: monday, finish: monday }], monday, 2);
    expect(load.counts).toEqual([4, 5]);
    expect(load.peak).toBe(5);
  });
});
