<?php

namespace Tests\Unit;

use App\Scheduling\Engine;
use App\Scheduling\PlanChecks;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class PlanChecksTest extends TestCase
{
    private const FIXTURE = __DIR__.'/../../../../packages/scheduling/fixtures/checks/cases.json';

    private const WEEK = ['workingWeekdays' => [1, 2, 3, 4, 5], 'nonWorkingDates' => []];

    /** @return array<string, array{0: array<string, mixed>}> */
    public static function cases(): array
    {
        $fixture = json_decode((string) file_get_contents(self::FIXTURE), true, flags: JSON_THROW_ON_ERROR);
        $cases = [];
        foreach ($fixture['cases'] as $case) {
            $cases[$case['name']] = [$case];
        }

        return $cases;
    }

    public function test_finds_the_shared_cases(): void
    {
        $this->assertGreaterThanOrEqual(5, count(self::cases()));
    }

    /** @param  array<string, mixed>  $case */
    #[DataProvider('cases')]
    public function test_shared_case(array $case): void
    {
        $this->assertSame($case['expected'], self::findings($case));
    }

    public function test_rejects_a_malformed_today(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('invalid_date');
        PlanChecks::check(['today' => '2027-02-30', 'calendar' => self::WEEK, 'tasks' => [], 'dependencies' => [], 'results' => []]);
    }

    public function test_rejects_a_calendar_that_cannot_be_used(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('invalid_calendar');
        PlanChecks::check(['today' => '2027-03-01', 'calendar' => ['workingWeekdays' => [], 'nonWorkingDates' => []], 'tasks' => [], 'dependencies' => [], 'results' => []]);
    }

    public function test_stays_quick_on_a_large_plan(): void
    {
        $tasks = [];
        $dependencies = [];
        for ($g = 0; $g < 100; $g++) {
            $tasks[] = ['id' => "g$g", 'kind' => 'group', 'parentId' => null, 'durationDays' => null, 'startNoEarlierThan' => null];
            for ($i = 0; $i < 50; $i++) {
                $tasks[] = ['id' => "t$g-$i", 'kind' => 'task', 'parentId' => "g$g", 'durationDays' => 3, 'startNoEarlierThan' => null, 'tradeId' => 'trade'.($i % 7)];
                if ($i > 0 && $i % 5 !== 0) {
                    $dependencies[] = ['id' => "d$g-$i", 'predecessorId' => "t$g-".($i - 1), 'successorId' => "t$g-$i", 'type' => 'FS', 'lagDays' => 0];
                }
            }
        }
        $schedule = (new Engine)->calculate(['projectStart' => '2027-03-01', 'calendar' => self::WEEK, 'tasks' => $tasks, 'dependencies' => $dependencies]);
        $this->assertTrue($schedule['ok']);

        $started = hrtime(true);
        $found = PlanChecks::check(['today' => '2027-03-10', 'calendar' => self::WEEK, 'tasks' => $tasks, 'dependencies' => $dependencies, 'results' => $schedule['tasks']]);
        $milliseconds = (hrtime(true) - $started) / 1e6;

        $this->assertLessThan(500, $milliseconds);
        $this->assertGreaterThan(1000, count($found));
    }

    /**
     * The schedule first, then the check: as in packages/scheduling/src/checks.test.ts.
     *
     * @param  array<string, mixed>  $case
     * @return list<array<string, mixed>>
     */
    private static function findings(array $case): array
    {
        $schedule = (new Engine)->calculate(['projectStart' => $case['projectStart'], 'calendar' => $case['calendar'], 'tasks' => $case['tasks'], 'dependencies' => $case['dependencies']]);
        self::assertTrue($schedule['ok']);
        $input = ['today' => $case['today'], 'calendar' => $case['calendar'], 'tasks' => $case['tasks'], 'dependencies' => $case['dependencies'], 'results' => $schedule['tasks']];
        if (isset($case['tightDays'])) {
            $input['tightDays'] = $case['tightDays'];
        }

        return PlanChecks::check($input);
    }
}
