import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOLIDAY_REGIONS, holidaysOf, parseDay, WorkCalendar, type Holiday, type HolidayRegion } from './index';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/holidays/cases.json', import.meta.url), 'utf8')) as {
  cases: { region: HolidayRegion; year: number; expected: Holiday[] }[];
};

describe('public holidays', () => {
  it.each(fixture.cases)('$region $year', ({ region, year, expected }) => {
    expect(holidaysOf(region, year)).toEqual(expected);
  });

  it('knows the nine nationwide holidays in every region', () => {
    for (const region of HOLIDAY_REGIONS) {
      const names = holidaysOf(region, 2030).map((holiday) => holiday.name);
      for (const name of ['new_year', 'good_friday', 'easter_monday', 'labour_day', 'ascension', 'whit_monday', 'german_unity', 'christmas_1', 'christmas_2']) {
        expect(names).toContain(name);
      }
    }
  });

  it('closes the calendar on holidays of the region across years', () => {
    const calendar = new WorkCalendar({ workingWeekdays: [1, 2, 3, 4, 5], nonWorkingDates: [], holidayRegion: 'DE-BE' }, parseDay('2027-12-23')!);
    // Thu 23, Fri 24, then Christmas weekend, Mon 27 … Fri 31, New Year's Day is a Saturday, Mon 3.
    expect([0, 1, 2, 6, 7].map((i) => calendar.dateOf(i))).toEqual(['2027-12-23', '2027-12-24', '2027-12-27', '2027-12-31', '2028-01-03']);
    expect(calendar.isWorkingDay(parseDay('2027-05-06')!)).toBe(false);
    expect(calendar.isWorkingDay(parseDay('2027-05-07')!)).toBe(true);
  });
});
