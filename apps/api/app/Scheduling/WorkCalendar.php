<?php

namespace App\Scheduling;

use InvalidArgumentException;

/**
 * Numbers the working days from the project start: index 0 is the first working day on or after
 * the project start. Mirrors packages/scheduling/src/calendar.ts.
 */
final class WorkCalendar
{
    /** @var array<int, bool> ISO weekday (1 = Monday … 7 = Sunday) => worked */
    private array $worked = [];

    /** @var array<int, true> day number => closed */
    private array $holidays = [];

    /** @var array<int, true> day number => worked whatever else says */
    private array $extra = [];

    /** @var list<int> day numbers of the working days found so far; position = index */
    private array $days = [];

    private int $scanned;

    private ?string $region;

    /** @var array<int, array<int, true>> year => day numbers of the region's public holidays */
    private array $regionDays = [];

    /**
     * @param  mixed  $calendar  ['workingWeekdays' => int[], 'nonWorkingDates' => string[], 'holidayRegion' => ?string, 'extraWorkingDates' => string[]]
     *
     * @throws InvalidArgumentException if no weekday is worked, a date is malformed or the region is unknown
     */
    public function __construct(mixed $calendar, private readonly int $originDay)
    {
        if (! is_array($calendar) || ! is_array($calendar['workingWeekdays'] ?? null) || ! is_array($calendar['nonWorkingDates'] ?? null)) {
            throw new InvalidArgumentException('invalid_calendar');
        }
        foreach ($calendar['workingWeekdays'] as $weekday) {
            if (! is_int($weekday) || $weekday < 1 || $weekday > 7) {
                throw new InvalidArgumentException('invalid_calendar');
            }
            $this->worked[$weekday] = true;
        }
        if ($this->worked === []) {
            throw new InvalidArgumentException('invalid_calendar');
        }
        foreach ($calendar['nonWorkingDates'] as $date) {
            $day = self::parseDay($date);
            if ($day === null) {
                throw new InvalidArgumentException('invalid_calendar');
            }
            $this->holidays[$day] = true;
        }
        $extra = $calendar['extraWorkingDates'] ?? [];
        if (! is_array($extra)) {
            throw new InvalidArgumentException('invalid_calendar');
        }
        foreach ($extra as $date) {
            $day = self::parseDay($date);
            if ($day === null) {
                throw new InvalidArgumentException('invalid_calendar');
            }
            $this->extra[$day] = true;
        }
        $region = $calendar['holidayRegion'] ?? null;
        if ($region !== null && ! Holidays::isRegion($region)) {
            throw new InvalidArgumentException('invalid_calendar');
        }
        $this->region = $region;
        $this->scanned = $originDay;
    }

    /** ISO weekday of a day number, 1 = Monday … 7 = Sunday. 1970-01-01 was a Thursday. */
    public static function weekday(int $day): int
    {
        return ((($day + 3) % 7) + 7) % 7 + 1;
    }

    private function isPublicHoliday(int $day): bool
    {
        if ($this->region === null) {
            return false;
        }
        $year = (int) gmdate('Y', $day * 86400);
        $this->regionDays[$year] ??= Holidays::days($this->region, $year);

        return isset($this->regionDays[$year][$day]);
    }

    /** @return list<int> the ISO weekdays that are worked */
    public function workingWeekdays(): array
    {
        return array_keys($this->worked);
    }

    /** Whether work happens on this day (any day, also before the project start). */
    public function isWorkingDay(int $day): bool
    {
        if (isset($this->extra[$day])) {
            return true;
        }

        return isset($this->worked[self::weekday($day)]) && ! isset($this->holidays[$day]) && ! $this->isPublicHoliday($day);
    }

    /** Days since 1970-01-01, or null if the text is no real date. */
    public static function parseDay(mixed $date): ?int
    {
        if (! is_string($date) || preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m) !== 1) {
            return null;
        }
        if (! checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
            return null;
        }

        return intdiv(gmmktime(0, 0, 0, (int) $m[2], (int) $m[3], (int) $m[1]), 86400);
    }

    public static function formatDay(int $day): string
    {
        return gmdate('Y-m-d', $day * 86400);
    }

    private function scanOne(): void
    {
        if ($this->isWorkingDay($this->scanned)) {
            $this->days[] = $this->scanned;
        }
        $this->scanned++;
    }

    /** The date of the working day with this index (0 or greater). */
    public function dateOf(int $index): string
    {
        while (count($this->days) <= $index) {
            $this->scanOne();
        }

        return self::formatDay($this->days[$index]);
    }

    /** Index of the last working day on or before this day; -1 if there is none since the project start. */
    public function indexOnOrBefore(int $day): int
    {
        return $this->indexOnOrAfter($day + 1) - 1;
    }

    /** Index of the first working day on or after this day; days before the project start give 0. */
    public function indexOnOrAfter(int $day): int
    {
        if ($day <= $this->originDay) {
            return 0;
        }
        while ($this->scanned <= $day || $this->days === [] || $this->days[count($this->days) - 1] < $day) {
            $this->scanOne();
        }
        $low = 0;
        $high = count($this->days) - 1;
        while ($low < $high) {
            $middle = ($low + $high) >> 1;
            if ($this->days[$middle] < $day) {
                $low = $middle + 1;
            } else {
                $high = $middle;
            }
        }

        return $low;
    }

    /**
     * How many working days `to` lies after `from`; negative when it lies before. Counts the
     * working days d with from < d <= to. Mirrors workingDayDifference in calendar.ts.
     *
     * @throws InvalidArgumentException invalid_calendar or invalid_date
     */
    public static function difference(mixed $calendar, mixed $from, mixed $to): int
    {
        $fromDay = self::parseDay($from);
        $toDay = self::parseDay($to);
        if ($fromDay === null || $toDay === null) {
            throw new InvalidArgumentException('invalid_date');
        }
        $work = new self($calendar, min($fromDay, $toDay));

        // indexOnOrAfter(day + 1): working days from the earlier date up to and including a day.
        return $work->indexOnOrAfter($toDay + 1) - $work->indexOnOrAfter($fromDay + 1);
    }
}
