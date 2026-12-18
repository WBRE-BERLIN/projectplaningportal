import { parseDay } from '@takto/scheduling';
import { describe, expect, it } from 'vitest';
import { isoWeek, linkPath, nextWorkingDay, offRanges, timelineFor, workingDaysBetween, xOf } from './gantt';

const day = (date: string) => parseDay(date)!;
const weekdays = { workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [], holidayRegion: 'DE-BE' };

describe('timeline', () => {
  it('starts on the Monday of the project start and ends on a Sunday after the last date', () => {
    // 2027-05-05 is a Wednesday.
    const timeline = timelineFor('2027-05-05', ['2027-09-30', null], 20);
    expect(timeline.firstDay).toBe(day('2027-05-03'));
    expect((timeline.firstDay + timeline.days - 1 - day('2027-09-30')) >= 21).toBe(true);
    expect(timeline.days % 7).toBe(0);
    expect(xOf(timeline, day('2027-05-05'))).toBe(40);
  });

  it('covers at least twelve weeks for an empty plan', () => {
    expect(timelineFor('2027-05-05', [], 20).days).toBeGreaterThanOrEqual(84);
  });
});

describe('iso week', () => {
  it.each([
    ['2027-01-01', 53],
    ['2027-01-04', 1],
    ['2026-12-31', 53],
    ['2025-12-29', 1],
    ['2027-05-05', 18],
  ])('%s is week %i', (date, week) => {
    expect(isoWeek(day(date))).toBe(week);
  });
});

describe('working days', () => {
  it('counts working days between two dates, skipping weekends and holidays', () => {
    // Wed 5, (Thu 6 Ascension Day), Fri 7, (weekend), Mon 10.
    expect(workingDaysBetween(weekdays, day('2027-05-05'), day('2027-05-10'))).toBe(3);
    expect(workingDaysBetween(weekdays, day('2027-05-05'), day('2027-05-05'))).toBe(1);
    expect(workingDaysBetween(weekdays, day('2027-05-05'), day('2027-05-09'))).toBe(2);
    expect(workingDaysBetween(weekdays, day('2027-05-05'), day('2027-05-01'))).toBe(1);
  });

  it('steps to the neighbouring working day in both directions', () => {
    expect(nextWorkingDay(weekdays, day('2027-05-05'), 1)).toBe(day('2027-05-07'));
    expect(nextWorkingDay(weekdays, day('2027-05-10'), -1)).toBe(day('2027-05-07'));
    expect(nextWorkingDay(weekdays, day('2027-05-07'), -1)).toBe(day('2027-05-05'));
  });

  it('merges days without work into ranges and tells holidays from weekends', () => {
    const timeline = { firstDay: day('2027-05-03'), days: 14, dayWidth: 20 };
    expect(offRanges(weekdays, timeline)).toEqual([
      { day: day('2027-05-06'), length: 1, holiday: true },
      { day: day('2027-05-08'), length: 2, holiday: false },
      { day: day('2027-05-15'), length: 2, holiday: false },
    ]);
  });
});

describe('link path', () => {
  const a = { x1: 0, x2: 100, row: 0 };

  it('goes straight down for a successor that starts later', () => {
    expect(linkPath('FS', a, { x1: 140, x2: 200, row: 1 }, 36)).toEqual({ path: 'M100 18H110V54H140', head: '140,54 134,50 134,58' });
  });

  it('goes around between the rows when the successor starts right after or before the end', () => {
    expect(linkPath('FS', a, { x1: 100, x2: 200, row: 2 }, 36).path).toBe('M100 18H110V36H90V90H100');
  });

  it('keeps start-to-start on the left and finish-to-finish on the right', () => {
    expect(linkPath('SS', a, { x1: 40, x2: 90, row: 1 }, 36).path).toBe('M0 18H-10V54H40');
    expect(linkPath('FF', a, { x1: 40, x2: 160, row: 1 }, 36)).toEqual({ path: 'M100 18H170V54H160', head: '160,54 166,50 166,58' });
  });

  it('enters a start-to-finish successor from the right', () => {
    expect(linkPath('SF', { x1: 200, x2: 300, row: 1 }, { x1: 0, x2: 100, row: 0 }, 36).path).toBe('M200 54H190V18H100');
  });
});
