import { formatDay, parseDay, weekday } from './calendar';
import type { IsoDate } from './types';

/**
 * Public holidays of the German federal states, by law of the state (ISO 3166-2 codes).
 * Mirrors apps/api/app/Scheduling/Holidays.php; both run against ../fixtures/holidays.
 *
 * Covered: holidays that apply in the whole state, from 2017 on. Not covered, because they depend
 * on the municipality: Corpus Christi in parts of Saxony and Thuringia, Assumption Day in Bavaria,
 * the Augsburg Peace Festival. Such days can be entered as closures of a project.
 */
export const HOLIDAY_REGIONS = [
  'DE-BW', 'DE-BY', 'DE-BE', 'DE-BB', 'DE-HB', 'DE-HH', 'DE-HE', 'DE-MV',
  'DE-NI', 'DE-NW', 'DE-RP', 'DE-SL', 'DE-SN', 'DE-ST', 'DE-SH', 'DE-TH',
] as const;

export type HolidayRegion = (typeof HOLIDAY_REGIONS)[number];

export type HolidayName =
  | 'new_year' | 'epiphany' | 'womens_day' | 'good_friday' | 'easter_sunday' | 'easter_monday' | 'labour_day'
  | 'liberation_day' | 'ascension' | 'whit_sunday' | 'whit_monday' | 'corpus_christi' | 'assumption'
  | 'childrens_day' | 'german_unity' | 'reformation_day' | 'all_saints' | 'repentance_day' | 'christmas_1' | 'christmas_2';

export interface Holiday {
  date: IsoDate;
  name: HolidayName;
}

export function isHolidayRegion(value: unknown): value is HolidayRegion {
  return typeof value === 'string' && (HOLIDAY_REGIONS as readonly string[]).includes(value);
}

/** Day number of Easter Sunday (Gregorian calendar, Meeus/Jones/Butcher). */
export function easterSunday(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000);
}

/** The holidays of a region in one year, ordered by date. */
export function holidaysOf(region: HolidayRegion, year: number): Holiday[] {
  const state = region.slice(3);
  const fixed = (month: number, day: number) => Math.round(Date.UTC(year, month - 1, day) / 86_400_000);
  const easter = easterSunday(year);
  const inStates = (...states: string[]) => states.includes(state);
  const found: [number, HolidayName][] = [
    [fixed(1, 1), 'new_year'],
    [easter - 2, 'good_friday'],
    [easter + 1, 'easter_monday'],
    [fixed(5, 1), 'labour_day'],
    [easter + 39, 'ascension'],
    [easter + 50, 'whit_monday'],
    [fixed(10, 3), 'german_unity'],
    [fixed(12, 25), 'christmas_1'],
    [fixed(12, 26), 'christmas_2'],
  ];

  if (inStates('BW', 'BY', 'ST')) found.push([fixed(1, 6), 'epiphany']);
  if ((state === 'BE' && year >= 2019) || (state === 'MV' && year >= 2023)) found.push([fixed(3, 8), 'womens_day']);
  if (state === 'BB') found.push([easter, 'easter_sunday'], [easter + 49, 'whit_sunday']);
  // Berlin, once each: 75th and 80th anniversary of the end of the war.
  if (state === 'BE' && (year === 2020 || year === 2025)) found.push([fixed(5, 8), 'liberation_day']);
  if (inStates('BW', 'BY', 'HE', 'NW', 'RP', 'SL')) found.push([easter + 60, 'corpus_christi']);
  if (state === 'SL') found.push([fixed(8, 15), 'assumption']);
  if (state === 'TH' && year >= 2019) found.push([fixed(9, 20), 'childrens_day']);
  // 2017 (500 years of the Reformation) in every state, since 2018 also in the north.
  if (year === 2017 || inStates('BB', 'MV', 'SN', 'ST', 'TH') || (year >= 2018 && inStates('HB', 'HH', 'NI', 'SH'))) {
    found.push([fixed(10, 31), 'reformation_day']);
  }
  if (inStates('BW', 'BY', 'NW', 'RP', 'SL')) found.push([fixed(11, 1), 'all_saints']);
  if (state === 'SN') {
    // The Wednesday before 23 November.
    const latest = fixed(11, 22);
    found.push([latest - ((weekday(latest) + 4) % 7), 'repentance_day']);
  }

  return found.sort((x, y) => x[0] - y[0]).map(([day, name]) => ({ date: formatDay(day), name }));
}

/** Day numbers of a region's holidays in one year. */
export function holidayDays(region: HolidayRegion, year: number): Set<number> {
  return new Set(holidaysOf(region, year).map((holiday) => parseDay(holiday.date)!));
}
