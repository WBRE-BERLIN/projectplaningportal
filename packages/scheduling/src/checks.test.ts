import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { calculateSchedule, checkPlan, type CheckTask, type DependencyInput, type Finding, type TaskInput, type WorkCalendarInput } from './index';

interface Case {
  name: string;
  today: string;
  projectStart: string;
  calendar: WorkCalendarInput;
  tightDays?: number;
  tasks: (TaskInput & CheckTask)[];
  dependencies: DependencyInput[];
  expected: Finding[];
}

const path = new URL('../fixtures/checks/cases.json', import.meta.url);
const fixture = JSON.parse(readFileSync(path, 'utf8')) as { description: string; cases: Case[] };

function run(c: Case): Finding[] {
  const schedule = calculateSchedule({ projectStart: c.projectStart, calendar: c.calendar, tasks: c.tasks, dependencies: c.dependencies });
  if (!schedule.ok) throw new Error('schedule');
  return checkPlan({ today: c.today, calendar: c.calendar, tasks: c.tasks, dependencies: c.dependencies, results: schedule.tasks, tightDays: c.tightDays });
}

describe('checkPlan', () => {
  if (process.env.WRITE_CHECKS) {
    it('writes', () => {
      for (const c of fixture.cases) c.expected = run(c);
      writeFileSync(path, JSON.stringify(fixture, null, 2) + '\n');
    });
    return;
  }

  it.each(fixture.cases)('$name', (c) => {
    expect(run(c)).toEqual(c.expected);
  });

  it('rejects a malformed today and a calendar that cannot be used', () => {
    const calendar = { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [] };
    expect(() => checkPlan({ today: '2027-02-30', calendar, tasks: [], dependencies: [], results: [] })).toThrow('invalid_date');
    expect(() => checkPlan({ today: '2027-03-01', calendar: { workingWeekdays: [], nonWorkingDates: [] }, tasks: [], dependencies: [], results: [] })).toThrow('invalid_calendar');
  });

  it('stays quick on a large plan', () => {
    const tasks: (TaskInput & CheckTask)[] = [];
    const dependencies: DependencyInput[] = [];
    for (let g = 0; g < 100; g++) {
      tasks.push({ id: `g${g}`, kind: 'group', parentId: null, durationDays: null, startNoEarlierThan: null });
      for (let i = 0; i < 50; i++) {
        tasks.push({ id: `t${g}-${i}`, kind: 'task', parentId: `g${g}`, durationDays: 3, startNoEarlierThan: null, tradeId: `trade${i % 7}` });
        if (i > 0 && i % 5 !== 0) dependencies.push({ id: `d${g}-${i}`, predecessorId: `t${g}-${i - 1}`, successorId: `t${g}-${i}`, type: 'FS', lagDays: 0 });
      }
    }
    const calendar = { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [] };
    const schedule = calculateSchedule({ projectStart: '2027-03-01', calendar, tasks, dependencies });
    if (!schedule.ok) throw new Error('schedule');
    const started = performance.now();
    const found = checkPlan({ today: '2027-03-10', calendar, tasks, dependencies, results: schedule.tasks });
    expect(performance.now() - started).toBeLessThan(200);
    expect(found.length).toBeGreaterThan(1000);
  });
});
