import { holidayDays, isHolidayRegion, type HolidayRegion } from './holidays';
import type { IsoDate, WorkCalendarInput } from './types';

/** Days since 1970-01-01 for a proleptic Gregorian date, or null if the text is no real date. */
export function parseDay(date: unknown): number | null {
  if (typeof date !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return Math.round(ms / 86_400_000);
}

export function formatDay(day: number): IsoDate {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

/** ISO weekday of a day number, 1 = Monday … 7 = Sunday. 1970-01-01 was a Thursday. */
export function weekday(day: number): number {
  return ((((day + 3) % 7) + 7) % 7) + 1;
}

/**
 * Numbers the working days from the project start: index 0 is the first working day on or after
 * the project start. The engine calculates with these indices only.
 */
export class WorkCalendar {
  private readonly worked: boolean[] = [];
  private readonly holidays = new Set<number>();
  private readonly extra = new Set<number>();
  /** Day numbers of the working days found so far; position = index. */
  private readonly days: number[] = [];
  private scanned: number;
  private readonly region: HolidayRegion | null;
  /** Public holidays of the region, per year, filled when a year is first needed. */
  private readonly regionDays = new Map<number, Set<number>>();

  /** @throws Error('invalid_calendar') if no weekday is worked, a date is malformed or the region is unknown */
  constructor(calendar: WorkCalendarInput, private readonly originDay: number) {
    for (let i = 0; i <= 7; i++) this.worked.push(false);
    if (!Array.isArray(calendar?.workingWeekdays) || !Array.isArray(calendar?.nonWorkingDates)) throw new Error('invalid_calendar');
    for (const weekdayNumber of calendar.workingWeekdays) {
      if (!Number.isInteger(weekdayNumber) || weekdayNumber < 1 || weekdayNumber > 7) throw new Error('invalid_calendar');
      this.worked[weekdayNumber] = true;
    }
    if (!this.worked.includes(true)) throw new Error('invalid_calendar');
    for (const date of calendar.nonWorkingDates) {
      const day = parseDay(date);
      if (day === null) throw new Error('invalid_calendar');
      this.holidays.add(day);
    }
    const extra = calendar.extraWorkingDates ?? [];
    if (!Array.isArray(extra)) throw new Error('invalid_calendar');
    for (const date of extra) {
      const day = parseDay(date);
      if (day === null) throw new Error('invalid_calendar');
      this.extra.add(day);
    }
    const region = calendar.holidayRegion ?? null;
    if (region !== null && !isHolidayRegion(region)) throw new Error('invalid_calendar');
    this.region = region;
    this.scanned = originDay;
  }

  private isPublicHoliday(day: number): boolean {
    if (this.region === null) return false;
    const year = new Date(day * 86_400_000).getUTCFullYear();
    let days = this.regionDays.get(year);
    if (!days) this.regionDays.set(year, (days = holidayDays(this.region, year)));
    return days.has(day);
  }

  /** Whether work happens on this day (any day, also before the project start). */
  isWorkingDay(day: number): boolean {
    if (this.extra.has(day)) return true;
    return this.worked[weekday(day)] && !this.holidays.has(day) && !this.isPublicHoliday(day);
  }

  private scanOne(): void {
    if (this.isWorkingDay(this.scanned)) this.days.push(this.scanned);
    this.scanned++;
  }

  /** The date of the working day with this index (0 or greater). */
  dayOf(index: number): number {
    while (this.days.length <= index) this.scanOne();
    return this.days[index];
  }

  dateOf(index: number): IsoDate {
    return formatDay(this.dayOf(index));
  }

  /** Index of the last working day on or before this day; -1 if there is none since the project start. */
  indexOnOrBefore(day: number): number {
    return this.indexOnOrAfter(day + 1) - 1;
  }

  /** Index of the first working day on or after this day; days before the project start give 0. */
  indexOnOrAfter(day: number): number {
    if (day <= this.originDay) return 0;
    while (this.scanned <= day || this.days.length === 0 || this.days[this.days.length - 1] < day) this.scanOne();
    let low = 0;
    let high = this.days.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.days[middle] < day) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}

/**
 * How many working days `to` lies after `from`; negative when it lies before. Counts the working
 * days d with from < d <= to. Used to compare a date with its baseline.
 *
 * @throws Error('invalid_calendar') for a calendar that cannot be used, Error('invalid_date') for a malformed date
 */
export function workingDayDifference(calendar: WorkCalendarInput, from: IsoDate, to: IsoDate): number {
  const fromDay = parseDay(from);
  const toDay = parseDay(to);
  if (fromDay === null || toDay === null) throw new Error('invalid_date');
  const work = new WorkCalendar(calendar, Math.min(fromDay, toDay));
  // Working days from the earlier date up to and including a day.
  const upTo = (day: number) => work.indexOnOrAfter(day + 1);
  return upTo(toDay) - upTo(fromDay);
}
