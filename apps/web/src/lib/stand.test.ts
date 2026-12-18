import { describe, expect, it } from 'vitest';
import type { StatusReport } from '../api';
import { latestReports, linkSlack, standOf } from './stand';

const report = (task_id: string, changes: Partial<StatusReport>): StatusReport => ({ id: task_id + Math.random(), task_id, author: 'A', user_id: 'u', text: null, reason: null, state: null, progress_percent: null, created_at: '2027-02-01T08:00:00Z', photos: [], ...changes });
const week = { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [], holidayRegion: null };

describe('standOf', () => {
  it('takes the newest report of an entry', () => {
    const latest = latestReports([report('a', { state: 'delay' }), report('a', { state: 'disruption' }), report('b', { state: 'on_track' })]);
    expect(standOf(40, latest.get('a'))).toBe('delay');
    expect(standOf(0, latest.get('b'))).toBe('on_track');
    expect(standOf(0, latest.get('c'))).toBe('none');
  });
  it('is done at full progress, whatever was reported', () => {
    expect(standOf(100, report('a', { state: 'disruption' }))).toBe('done');
  });
  it('keeps a completion notice of a company apart until someone confirms it', () => {
    expect(standOf(100, report('a', { state: 'finished' }))).toBe('finished');
    expect(standOf(100, report('a', { state: 'on_track' }))).toBe('done');
    // Progress taken back by hand: the notice no longer applies.
    expect(standOf(40, report('a', { state: 'finished' }))).toBe('none');
  });
  it('reads an old report with only a cause as a disruption', () => {
    expect(standOf(10, report('a', { reason: 'material' }))).toBe('disruption');
    expect(standOf(10, report('a', { text: 'ok' }))).toBe('none');
  });
});

describe('linkSlack', () => {
  // Monday 2027-02-01 … Friday 2027-02-05, next Monday 2027-02-08.
  const first = { early_start: '2027-02-01', early_finish: '2027-02-02' };
  it('is zero when the successor follows directly', () => {
    expect(linkSlack(week, 'FS', 0, first, { early_start: '2027-02-03', early_finish: '2027-02-04' })).toBe(0);
  });
  it('counts working days only and takes the minimum gap off', () => {
    const later = { early_start: '2027-02-08', early_finish: '2027-02-09' };
    expect(linkSlack(week, 'FS', 0, first, later)).toBe(3);
    expect(linkSlack(week, 'FS', 2, first, later)).toBe(1);
    expect(linkSlack(week, 'SS', 0, first, later)).toBe(5);
    expect(linkSlack(week, 'FF', 0, first, later)).toBe(5);
  });
  it('gives nothing without dates', () => {
    expect(linkSlack(week, 'FS', 0, first, { early_start: null, early_finish: null })).toBeNull();
  });
});
