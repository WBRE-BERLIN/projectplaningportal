<?php

namespace Tests\Unit;

use App\Scheduling\Engine;
use App\Scheduling\Holidays;
use App\Scheduling\WorkCalendar;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class SchedulingEngineTest extends TestCase
{
    private const FIXTURES = __DIR__.'/../../../../packages/scheduling/fixtures';

    /** @return array<string, array{0: string}> */
    public static function fixtures(): array
    {
        $files = glob(self::FIXTURES.'/*.json') ?: [];
        sort($files);

        return array_combine(array_map('basename', $files), array_map(fn (string $file) => [$file], $files));
    }

    public function test_finds_the_shared_fixtures(): void
    {
        $this->assertGreaterThanOrEqual(10, count(self::fixtures()));
    }

    #[DataProvider('fixtures')]
    public function test_golden_fixture(string $file): void
    {
        $fixture = json_decode((string) file_get_contents($file), true, flags: JSON_THROW_ON_ERROR);

        $this->assertSame($fixture['expected'], (new Engine)->calculate($fixture['input']));
    }

    /** @return array<string, array{0: string, 1: int, 2: list<array{date: string, name: string}>}> */
    public static function holidayCases(): array
    {
        $fixture = json_decode((string) file_get_contents(self::FIXTURES.'/holidays/cases.json'), true, flags: JSON_THROW_ON_ERROR);
        $cases = [];
        foreach ($fixture['cases'] as $case) {
            $cases[$case['region'].' '.$case['year']] = [$case['region'], $case['year'], $case['expected']];
        }

        return $cases;
    }

    /** @param  list<array{date: string, name: string}>  $expected */
    #[DataProvider('holidayCases')]
    public function test_public_holidays(string $region, int $year, array $expected): void
    {
        $this->assertSame($expected, Holidays::of($region, $year));
    }

    public function test_working_day_difference_matches_the_shared_cases(): void
    {
        $cases = json_decode((string) file_get_contents(self::FIXTURES.'/variance/cases.json'), true, flags: JSON_THROW_ON_ERROR)['cases'];
        $this->assertGreaterThanOrEqual(10, count($cases));
        foreach ($cases as $case) {
            $this->assertSame($case['expected'], WorkCalendar::difference($case['calendar'], $case['from'], $case['to']), $case['name']);
            $this->assertSame(-$case['expected'], WorkCalendar::difference($case['calendar'], $case['to'], $case['from']), $case['name'].' reversed');
        }

        $this->expectExceptionMessage('invalid_date');
        WorkCalendar::difference(['workingWeekdays' => [1], 'nonWorkingDates' => []], '2027-02-30', '2027-03-01');
    }

    public function test_calendar_closes_on_holidays_of_the_region_across_years(): void
    {
        $calendar = new WorkCalendar(['workingWeekdays' => [1, 2, 3, 4, 5], 'nonWorkingDates' => [], 'holidayRegion' => 'DE-BE'], WorkCalendar::parseDay('2027-12-23'));

        $this->assertSame(['2027-12-23', '2027-12-24', '2027-12-27', '2027-12-31', '2028-01-03'], array_map($calendar->dateOf(...), [0, 1, 2, 6, 7]));
        $this->assertFalse($calendar->isWorkingDay(WorkCalendar::parseDay('2027-05-06')));
        $this->assertTrue($calendar->isWorkingDay(WorkCalendar::parseDay('2027-05-07')));
    }

    public function test_calendar_rejects_dates_that_do_not_exist(): void
    {
        $this->assertNull(WorkCalendar::parseDay('2027-02-29'));
        $this->assertNotNull(WorkCalendar::parseDay('2028-02-29'));
        $this->assertNull(WorkCalendar::parseDay('27-03-01'));
        $this->assertNull(WorkCalendar::parseDay(null));
    }

    public function test_calendar_numbers_working_days_from_the_first_working_day_on_or_after_the_origin(): void
    {
        // 2027-03-06 is a Saturday.
        $calendar = new WorkCalendar(['workingWeekdays' => [1, 2, 3, 4, 5], 'nonWorkingDates' => ['2027-03-09']], WorkCalendar::parseDay('2027-03-06'));

        $this->assertSame(['2027-03-08', '2027-03-10', '2027-03-11'], [$calendar->dateOf(0), $calendar->dateOf(1), $calendar->dateOf(2)]);
        $this->assertSame(0, $calendar->indexOnOrAfter(WorkCalendar::parseDay('2027-03-01')));
        $this->assertSame(1, $calendar->indexOnOrAfter(WorkCalendar::parseDay('2027-03-09')));
        $this->assertSame(4, $calendar->indexOnOrAfter(WorkCalendar::parseDay('2027-03-13')));
        $this->assertSame('2027-03-15', $calendar->dateOf(4));
    }

    /**
     * The same generator as in packages/scheduling/src/engine.test.ts.
     *
     * @return array<string, mixed>
     */
    public static function network(int $taskCount, int $dependencyCount, int $seed): array
    {
        $state = $seed;
        $next = function (int $max) use (&$state): int {
            $state = ($state * 1103515245 + 12345) & 0x7FFFFFFF;

            return $state % $max;
        };
        $tasks = [];
        for ($i = 0; $i < $taskCount; $i++) {
            $kind = $next(20) === 0 ? 'milestone' : 'task';
            $tasks[] = ['id' => 't'.$i, 'kind' => $kind, 'parentId' => null, 'durationDays' => 1 + $next(15), 'startNoEarlierThan' => null];
        }
        $dependencies = [];
        $pairs = [];
        $types = ['FS', 'SS', 'FF', 'SF'];
        while (count($dependencies) < $dependencyCount) {
            $from = $next($taskCount - 1);
            $to = $from + 1 + $next(min(50, $taskCount - 1 - $from));
            if (isset($pairs[$from.'>'.$to])) {
                continue;
            }
            $pairs[$from.'>'.$to] = true;
            $type = $next(4) === 0 ? $types[$next(4)] : 'FS';
            $dependencies[] = ['id' => 'd'.count($dependencies), 'predecessorId' => 't'.$from, 'successorId' => 't'.$to, 'type' => $type, 'lagDays' => $next(5) - 1];
        }

        return ['projectStart' => '2027-03-01', 'calendar' => ['workingWeekdays' => [1, 2, 3, 4, 5], 'nonWorkingDates' => ['2027-04-05', '2027-05-17']], 'tasks' => $tasks, 'dependencies' => $dependencies];
    }

    public function test_calculates_5000_tasks_with_8000_dependencies_in_under_200_ms(): void
    {
        $input = self::network(5000, 8000, 42);
        $engine = new Engine;
        $engine->calculate($input); // warm-up

        $started = hrtime(true);
        $result = $engine->calculate($input);
        $elapsedMs = (hrtime(true) - $started) / 1e6;

        $this->assertTrue($result['ok']);
        $this->assertLessThan(200, $elapsedMs);
    }
}
