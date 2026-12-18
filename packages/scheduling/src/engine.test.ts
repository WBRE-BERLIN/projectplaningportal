import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { calculateSchedule, parseDay, WorkCalendar, type DependencyInput, type ScheduleInput, type TaskInput } from './index';

const fixtureDir = fileURLToPath(new URL('../fixtures/', import.meta.url));

describe('golden fixtures', () => {
  const files = readdirSync(fixtureDir).filter((name) => name.endsWith('.json')).sort();

  it('finds the fixtures', () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  it.each(files)('%s', (file) => {
    const fixture = JSON.parse(readFileSync(fixtureDir + file, 'utf8')) as { input: ScheduleInput; expected: unknown };
    expect(calculateSchedule(fixture.input)).toEqual(fixture.expected);
  });
});

describe('calendar', () => {
  it('rejects dates that do not exist', () => {
    expect(parseDay('2027-02-29')).toBeNull();
    expect(parseDay('2028-02-29')).not.toBeNull();
    expect(parseDay('27-03-01')).toBeNull();
    expect(parseDay(null)).toBeNull();
  });

  it('numbers working days from the first working day on or after the origin', () => {
    // 2027-03-06 is a Saturday.
    const calendar = new WorkCalendar({ workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: ['2027-03-09'] }, parseDay('2027-03-06')!);
    expect([0, 1, 2].map((i) => calendar.dateOf(i))).toEqual(['2027-03-08', '2027-03-10', '2027-03-11']);
    expect(calendar.indexOnOrAfter(parseDay('2027-03-01')!)).toBe(0);
    expect(calendar.indexOnOrAfter(parseDay('2027-03-09')!)).toBe(1);
    expect(calendar.indexOnOrAfter(parseDay('2027-03-13')!)).toBe(4);
    expect(calendar.dateOf(4)).toBe('2027-03-15');
  });
});

/** Deterministic pseudo-random numbers, so a failure can be reproduced. */
function random(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state % max;
  };
}

function network(taskCount: number, dependencyCount: number, seed: number): ScheduleInput {
  const next = random(seed);
  const tasks: TaskInput[] = [];
  for (let i = 0; i < taskCount; i++) {
    tasks.push({ id: 't' + i, kind: next(20) === 0 ? 'milestone' : 'task', parentId: null, durationDays: 1 + next(15), startNoEarlierThan: null });
  }
  const dependencies: DependencyInput[] = [];
  const pairs = new Set<string>();
  const types = ['FS', 'SS', 'FF', 'SF'] as const;
  while (dependencies.length < dependencyCount) {
    const from = next(taskCount - 1);
    const to = from + 1 + next(Math.min(50, taskCount - 1 - from));
    if (pairs.has(from + '>' + to)) continue;
    pairs.add(from + '>' + to);
    dependencies.push({ id: 'd' + dependencies.length, predecessorId: 't' + from, successorId: 't' + to, type: next(4) === 0 ? types[next(4)] : 'FS', lagDays: next(5) - 1 });
  }
  return { projectStart: '2027-03-01', calendar: { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: ['2027-04-05', '2027-05-17'] }, tasks, dependencies };
}

describe('properties of a calculated network', () => {
  const input = network(300, 500, 7);
  const result = calculateSchedule(input);
  if (!result.ok) throw new Error('network must be acyclic');
  const byId = new Map(result.tasks.map((task) => [task.id, task]));

  it('has no negative float and at least one critical entry', () => {
    for (const task of result.tasks) {
      expect(task.totalFloatDays).toBeGreaterThanOrEqual(0);
      expect(task.freeFloatDays).toBeGreaterThanOrEqual(0);
      expect(task.freeFloatDays).toBeLessThanOrEqual(task.totalFloatDays!);
      expect(task.critical).toBe(task.totalFloatDays === 0);
      expect(task.deadlineOverrunDays).toBeNull();
    }
    expect(result.tasks.some((task) => task.critical)).toBe(true);
  });

  it('keeps every finish-to-start link without negative lag', () => {
    for (const dependency of input.dependencies) {
      if (dependency.type !== 'FS' || dependency.lagDays < 0) continue;
      const kind = (id: string) => input.tasks.find((task) => task.id === id)!.kind;
      if (kind(dependency.predecessorId) !== 'task' || kind(dependency.successorId) !== 'task') continue;
      expect(byId.get(dependency.successorId)!.earlyStart! > byId.get(dependency.predecessorId)!.earlyFinish!).toBe(true);
    }
  });

  it('never starts or finishes on a closed day', () => {
    for (const task of result.tasks) {
      for (const date of [task.earlyStart!, task.earlyFinish!, task.lateStart!, task.lateFinish!]) {
        expect(new Date(date + 'T00:00:00Z').getUTCDay() % 6).not.toBe(0);
        expect(['2027-04-05', '2027-05-17']).not.toContain(date);
      }
    }
  });
});

describe('performance', () => {
  it('calculates 5,000 tasks with 8,000 dependencies in under 200 ms', () => {
    const input = network(5000, 8000, 42);
    calculateSchedule(input); // warm-up
    const started = performance.now();
    const result = calculateSchedule(input);
    const elapsed = performance.now() - started;
    expect(result.ok).toBe(true);
    expect(elapsed).toBeLessThan(200);
  });
});
