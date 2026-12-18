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

    /** @var list<int> day numbers of the working days found so far; position = index */
    private array $days = [];

    private int $scanned;

    /**
     * @param  mixed  $calendar  ['workingWeekdays' => int[], 'nonWorkingDates' => string[]]
     *
     * @throws InvalidArgumentException if no weekday is worked or a date is malformed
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
        $this->scanned = $originDay;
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
        // 1970-01-01 was a Thursday.
        $weekday = ((($this->scanned + 3) % 7) + 7) % 7 + 1;
        if (isset($this->worked[$weekday]) && ! isset($this->holidays[$this->scanned])) {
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
}
