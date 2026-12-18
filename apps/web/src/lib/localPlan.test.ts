import { describe, expect, it } from 'vitest';
import type { ScheduleData, Task } from '../api';
import { isLocal, recompute, withLinkAdded, withLinks, withTaskAdded, withTaskChanged, withTasksRemoved, withTheirWaits } from './localPlan';

function task(id: string, duration_days: number, extra: Partial<Task> = {}): Task {
  return { id, kind: 'task', parent_id: null, position: 0, name: id, start_date: null, duration_days, is_contractual: false, is_waiting: false, trade_id: null, progress_percent: 0, color: null, is_end: false, workers: null, steps: [], sequence_id: null, ...extra };
}

function schedule(tasks: Task[], links: [string, string][]): ScheduleData {
  const data = {
    project: { start_date: '2027-03-01' },
    calendar: { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [], holidayRegion: null },
    tasks,
    dependencies: links.map(([predecessor_id, successor_id]) => ({ id: `${predecessor_id}-${successor_id}`, predecessor_id, successor_id, type: 'FS', lag_days: 0 })),
  } as unknown as ScheduleData;
  return { ...data, computed: recompute(data) };
}

describe('local plan', () => {
  // 2027-03-01 is a Monday.
  const data = schedule([task('a', 5), task('b', 3), task('c', 2, { trade_id: 't1' })], [['a', 'b']]);

  it('works out the dates the way the server does', () => {
    expect(data.computed.ok).toBe(true);
    expect(data.computed.tasks.a.early_finish).toBe('2027-03-05');
    expect(data.computed.tasks.b.early_start).toBe('2027-03-08');
    expect(data.computed.project_finish).toBe('2027-03-10');
  });

  it('moves an entry and what depends on it at once', () => {
    const moved = withTaskChanged(data, 'a', { start_date: '2027-03-03' });
    expect(moved.computed.tasks.a.early_start).toBe('2027-03-03');
    expect(moved.computed.tasks.b.early_start).toBe('2027-03-10');
    // The data on screen before is left alone.
    expect(data.computed.tasks.a.early_start).toBe('2027-03-01');
  });

  it('takes the trade from a waiting time', () => {
    expect(withTaskChanged(data, 'c', { is_waiting: true }).tasks[2].trade_id).toBeNull();
  });

  it('adds a link and keeps the plan when it would close a cycle', () => {
    const linked = withLinkAdded(data, 'b', 'c');
    expect(linked.computed.tasks.c.early_start).toBe('2027-03-11');
    expect(withLinkAdded(linked, 'c', 'a')).toBe(linked);
    expect(withLinkAdded(linked, 'b', 'c')).toBe(linked);
  });

  it('adds an entry ahead of the server and marks it as not yet saved', () => {
    const data = schedule([task('a', 2)], []);
    const next = withTaskAdded(data, task('local-x', 3));
    expect(next.tasks).toHaveLength(2);
    expect(next.computed.tasks['local-x'].early_finish).toBe('2027-03-03');
    expect(isLocal('local-x')).toBe(true);
    expect(isLocal('a')).toBe(false);
  });

  it('removes entries with what lies below them and with their links', () => {
    const group = task('g', 0, { kind: 'group', duration_days: null });
    const data = schedule([group, task('a', 2, { parent_id: 'g' }), task('b', 3), task('c', 1)], [['a', 'b'], ['b', 'c']]);
    const next = withTasksRemoved(data, new Set(['g']));
    expect(next.tasks.map((entry) => entry.id)).toEqual(['b', 'c']);
    expect(next.dependencies.map((link) => link.id)).toEqual(['b-c']);
    expect(next.computed.tasks.b.early_start).toBe('2027-03-01');
  });

  it('changes the kind of a link and works the dates out anew', () => {
    const data = schedule([task('a', 2), task('b', 3)], [['a', 'b']]);
    expect(data.computed.tasks.b.early_start).toBe('2027-03-03');
    const next = withLinks(data, (links) => links.map((link) => ({ ...link, type: 'SS' as const })));
    expect(next.computed.tasks.b.early_start).toBe('2027-03-01');
    expect(withLinks(next, () => []).dependencies).toHaveLength(0);
  });
});

describe('withTheirWaits', () => {
  const tasks = [
    { id: 'screed', is_waiting: false },
    { id: 'drying', is_waiting: true },
    { id: 'floor', is_waiting: false },
    { id: 'shared', is_waiting: true },
  ];
  const links = [
    { predecessor_id: 'screed', successor_id: 'drying' },
    { predecessor_id: 'drying', successor_id: 'floor' },
    { predecessor_id: 'screed', successor_id: 'shared' },
    { predecessor_id: 'floor', successor_id: 'shared' },
  ];
  it('takes the waiting time that follows only the deleted work', () => {
    expect(withTheirWaits(['screed'], tasks, links).sort()).toEqual(['drying', 'screed']);
  });
  it('keeps a waiting time that also follows something that stays, and ordinary successors', () => {
    expect(withTheirWaits(['floor'], tasks, links)).toEqual(['floor']);
  });
});
