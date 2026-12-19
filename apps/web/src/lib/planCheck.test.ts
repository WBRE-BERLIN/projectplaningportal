import { describe, expect, it } from 'vitest';
import type { ScheduleData, Task, Trade } from '../api';
import { recompute } from './localPlan';
import { findingsOf, groupFindings, needsWaiting } from './planCheck';
import { DEFAULT_PREFS, parsePrefs } from './prefs';

function task(id: string, duration_days: number, extra: Partial<Task> = {}): Task {
  return { id, kind: 'task', parent_id: null, position: 0, name: id, start_date: null, duration_days, is_contractual: false, is_waiting: false, trade_id: null, progress_percent: 0, color: null, is_end: false, workers: null, steps: [], sequence_id: null, ...extra };
}

function schedule(tasks: Task[], links: [string, string][]): ScheduleData {
  const data = {
    project: { start_date: '2027-03-01' },
    calendar: { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [], holidayRegion: null },
    tasks,
    dependencies: links.map(([predecessor_id, successor_id]) => ({ id: `${predecessor_id}-${successor_id}`, predecessor_id, successor_id, type: 'FS', lag_days: 0 })),
    progress: {},
  } as unknown as ScheduleData;
  return { ...data, computed: recompute(data) };
}

const screed: Trade = { id: 'screed', name: 'Estrich', color: 1, waiting_name: 'Trocknungszeit', waiting_days: 20 };
const floor: Trade = { id: 'floor', name: 'Bodenbelag', color: 2, waiting_name: null, waiting_days: null };
const options = { hiddenChecks: [], tightDays: 5 };

describe('plan check on the data of a schedule', () => {
  // 2027-03-01 is a Monday.
  const plan = schedule([task('estrich', 5, { trade_id: 'screed' }), task('belag', 3, { trade_id: 'floor' }), task('ende', 0, { kind: 'milestone', is_contractual: true, start_date: '2027-03-09' })], [
    ['estrich', 'belag'],
    ['belag', 'ende'],
  ]);

  it('names the missing waiting time and the date that cannot be kept', () => {
    const found = findingsOf(plan, [screed, floor], '2027-02-01', options);
    expect(found.map((finding) => finding.code)).toEqual(['deadline_missed', 'waiting_missing', 'open_start']);
    expect(found[0]).toMatchObject({ taskId: 'ende', days: 1, severity: 'warning' });
    expect(found[1]).toMatchObject({ taskId: 'estrich', otherId: 'belag', days: 20 });
    expect(found[2]).toMatchObject({ taskId: 'estrich', severity: 'info' });
  });

  it('is quiet about a finished task that is late on paper', () => {
    const late = findingsOf(plan, [screed, floor], '2027-04-01', options).filter((finding) => finding.code === 'finish_overdue');
    expect(late.map((finding) => finding.taskId)).toEqual(['estrich', 'belag', 'ende']);
    const done = findingsOf({ ...plan, progress: { estrich: 100 } }, [screed, floor], '2027-04-01', options).filter((finding) => finding.code === 'finish_overdue');
    expect(done.map((finding) => finding.taskId)).toEqual(['belag', 'ende']);
  });

  it('leaves out what the member switched off', () => {
    const found = findingsOf(plan, [screed, floor], '2027-02-01', { hiddenChecks: ['waiting_missing', 'open_start'], tightDays: 5 });
    expect(found.map((finding) => finding.code)).toEqual(['deadline_missed']);
  });

  it('says nothing about a plan that cannot be calculated', () => {
    const loop = schedule([task('a', 1), task('b', 1)], [
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(loop.computed.ok).toBe(false);
    expect(findingsOf(loop, [], '2027-02-01', options)).toEqual([]);
  });

  it('asks for a waiting time only after work that dries or cures', () => {
    expect(['Zementestrich', 'Innenputz Wände', 'Bodenplatte betonieren', 'Fliesen Bad'].every(needsWaiting)).toBe(true);
    expect(['Ständerwerk', 'Rohinstallation Elektro', 'Beplankung'].some(needsWaiting)).toBe(false);
    const dry = schedule([task('Ständerwerk', 5, { trade_id: 'screed' }), task('belag', 3, { trade_id: 'floor' })], [['Ständerwerk', 'belag']]);
    expect(findingsOf(dry, [screed, floor], '2027-02-01', options).filter((finding) => finding.code === 'waiting_missing')).toEqual([]);
  });

  it('groups the findings by kind', () => {
    const groups = groupFindings(findingsOf(plan, [screed, floor], '2027-04-01', options));
    expect(groups.map((group) => [group.code, group.findings.length])).toEqual([
      ['deadline_missed', 1],
      ['finish_overdue', 3],
      ['waiting_missing', 1],
      ['open_start', 1],
    ]);
  });
});

describe('settings of the browser', () => {
  it('fall back to the default for anything unreadable', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('[1]')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{"tightDays":-3,"hiddenChecks":"x"}')).toEqual(DEFAULT_PREFS);
  });

  it('keep what was chosen', () => {
    expect(parsePrefs('{"suggestions":false,"hiddenChecks":["open_end","nonsense"],"tightDays":10}')).toEqual({ suggestions: false, hiddenChecks: ['open_end'], tightDays: 10 });
  });
});
