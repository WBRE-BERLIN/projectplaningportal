import { describe, expect, it } from 'vitest';
import type { ScheduleData, Task } from '../api';
import { recompute, withLinkAdded, withTaskChanged } from './localPlan';

function task(id: string, duration_days: number, extra: Partial<Task> = {}): Task {
  return { id, kind: 'task', parent_id: null, position: 0, name: id, start_date: null, duration_days, is_contractual: false, is_waiting: false, trade_id: null, progress_percent: 0, ...extra };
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
});
