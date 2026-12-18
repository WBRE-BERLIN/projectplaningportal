import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { workingDayDifference, type WorkCalendarInput } from './index';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/variance/cases.json', import.meta.url), 'utf8')) as {
  cases: { name: string; calendar: WorkCalendarInput; from: string; to: string; expected: number }[];
};

describe('workingDayDifference', () => {
  it.each(fixture.cases)('$name', ({ calendar, from, to, expected }) => {
    expect(workingDayDifference(calendar, from, to)).toBe(expected);
  });

  it('is antisymmetric', () => {
    for (const { calendar, from, to, expected } of fixture.cases) expect(workingDayDifference(calendar, to, from)).toBe(expected === 0 ? 0 : -expected);
  });

  it('rejects malformed dates and calendars', () => {
    const calendar = { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [] };
    expect(() => workingDayDifference(calendar, '2027-02-30', '2027-03-01')).toThrow('invalid_date');
    expect(() => workingDayDifference({ workingWeekdays: [], nonWorkingDates: [] }, '2027-03-01', '2027-03-02')).toThrow('invalid_calendar');
  });
});
