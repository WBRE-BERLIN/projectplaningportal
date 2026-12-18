<?php

namespace App\Scheduling;

/**
 * Public holidays of the German federal states, by law of the state (ISO 3166-2 codes).
 * Mirrors packages/scheduling/src/holidays.ts; both run against the fixtures in
 * packages/scheduling/fixtures/holidays.
 *
 * Covered: holidays that apply in the whole state, from 2017 on. Not covered, because they depend
 * on the municipality: Corpus Christi in parts of Saxony and Thuringia, Assumption Day in Bavaria,
 * the Augsburg Peace Festival. Such days can be entered as closures of a project.
 */
final class Holidays
{
    public const REGIONS = [
        'DE-BW', 'DE-BY', 'DE-BE', 'DE-BB', 'DE-HB', 'DE-HH', 'DE-HE', 'DE-MV',
        'DE-NI', 'DE-NW', 'DE-RP', 'DE-SL', 'DE-SN', 'DE-ST', 'DE-SH', 'DE-TH',
    ];

    public static function isRegion(mixed $value): bool
    {
        return is_string($value) && in_array($value, self::REGIONS, true);
    }

    /** Day number of Easter Sunday (Gregorian calendar, Meeus/Jones/Butcher). */
    public static function easterSunday(int $year): int
    {
        $a = $year % 19;
        $b = intdiv($year, 100);
        $c = $year % 100;
        $d = intdiv($b, 4);
        $e = $b % 4;
        $f = intdiv($b + 8, 25);
        $g = intdiv($b - $f + 1, 3);
        $h = (19 * $a + $b - $d - $g + 15) % 30;
        $i = intdiv($c, 4);
        $k = $c % 4;
        $l = (32 + 2 * $e + 2 * $i - $h - $k) % 7;
        $m = intdiv($a + 11 * $h + 22 * $l, 451);
        $month = intdiv($h + $l - 7 * $m + 114, 31);
        $day = (($h + $l - 7 * $m + 114) % 31) + 1;

        return intdiv(gmmktime(0, 0, 0, $month, $day, $year), 86400);
    }

    /**
     * The holidays of a region in one year, ordered by date.
     *
     * @return list<array{date: string, name: string}>
     */
    public static function of(string $region, int $year): array
    {
        $state = substr($region, 3);
        $fixed = fn (int $month, int $day): int => intdiv(gmmktime(0, 0, 0, $month, $day, $year), 86400);
        $easter = self::easterSunday($year);
        $in = fn (string ...$states): bool => in_array($state, $states, true);
        $found = [
            [$fixed(1, 1), 'new_year'],
            [$easter - 2, 'good_friday'],
            [$easter + 1, 'easter_monday'],
            [$fixed(5, 1), 'labour_day'],
            [$easter + 39, 'ascension'],
            [$easter + 50, 'whit_monday'],
            [$fixed(10, 3), 'german_unity'],
            [$fixed(12, 25), 'christmas_1'],
            [$fixed(12, 26), 'christmas_2'],
        ];

        if ($in('BW', 'BY', 'ST')) {
            $found[] = [$fixed(1, 6), 'epiphany'];
        }
        if (($state === 'BE' && $year >= 2019) || ($state === 'MV' && $year >= 2023)) {
            $found[] = [$fixed(3, 8), 'womens_day'];
        }
        if ($state === 'BB') {
            $found[] = [$easter, 'easter_sunday'];
            $found[] = [$easter + 49, 'whit_sunday'];
        }
        // Berlin, once each: 75th and 80th anniversary of the end of the war.
        if ($state === 'BE' && ($year === 2020 || $year === 2025)) {
            $found[] = [$fixed(5, 8), 'liberation_day'];
        }
        if ($in('BW', 'BY', 'HE', 'NW', 'RP', 'SL')) {
            $found[] = [$easter + 60, 'corpus_christi'];
        }
        if ($state === 'SL') {
            $found[] = [$fixed(8, 15), 'assumption'];
        }
        if ($state === 'TH' && $year >= 2019) {
            $found[] = [$fixed(9, 20), 'childrens_day'];
        }
        // 2017 (500 years of the Reformation) in every state, since 2018 also in the north.
        if ($year === 2017 || $in('BB', 'MV', 'SN', 'ST', 'TH') || ($year >= 2018 && $in('HB', 'HH', 'NI', 'SH'))) {
            $found[] = [$fixed(10, 31), 'reformation_day'];
        }
        if ($in('BW', 'BY', 'NW', 'RP', 'SL')) {
            $found[] = [$fixed(11, 1), 'all_saints'];
        }
        if ($state === 'SN') {
            // The Wednesday before 23 November.
            $latest = $fixed(11, 22);
            $found[] = [$latest - ((WorkCalendar::weekday($latest) + 4) % 7), 'repentance_day'];
        }

        usort($found, fn (array $x, array $y) => $x[0] <=> $y[0]);

        return array_map(fn (array $entry) => ['date' => WorkCalendar::formatDay($entry[0]), 'name' => $entry[1]], $found);
    }

    /** @return array<int, true> day numbers of a region's holidays in one year */
    public static function days(string $region, int $year): array
    {
        $days = [];
        foreach (self::of($region, $year) as $holiday) {
            $days[(int) WorkCalendar::parseDay($holiday['date'])] = true;
        }

        return $days;
    }
}
