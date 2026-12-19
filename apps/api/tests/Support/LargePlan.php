<?php

namespace Tests\Support;

use App\Models\Schedule;
use App\Scheduling\WorkCalendar;
use App\Support\ScheduleCalculator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Fills a schedule with a large plan in a few statements, to measure with: houses, each with
 * storeys, each storey a row of tasks one after the other, the rows tied to each other.
 * Six houses of five storeys with forty tasks are 1,200 tasks and about 1,500 links.
 */
class LargePlan
{
    private const TRADES = ['Rohbau', 'Elektro', 'Sanitär', 'Trockenbau', 'Innenputz', 'Estrich', 'Fliesen', 'Maler'];

    private const WORK = ['Wände', 'Decke', 'Rohinstallation', 'Ständerwerk', 'Putz', 'Estrich', 'Fliesen', 'Anstrich', 'Bodenbelag', 'Endmontage'];

    /** @return array{tasks: int, groups: int, milestones: int, links: int, first_task: string} */
    public static function seed(Schedule $schedule, int $houses = 6, int $storeys = 5, int $perStorey = 40): array
    {
        $org = $schedule->organization_id;
        $now = now()->toDateTimeString();
        $trades = [];
        foreach (self::TRADES as $index => $name) {
            $trades[] = $id = (string) Str::uuid7();
            DB::table('trades')->insert(['id' => $id, 'organization_id' => $org, 'name' => "$name (Last)", 'color' => $index % 8 + 1, 'created_at' => $now, 'updated_at' => $now]);
        }

        $rows = [];
        $links = [];
        $add = function (string $kind, ?string $parent, string $name, int $position, ?int $days = null, ?string $trade = null) use (&$rows, $org, $schedule, $now): string {
            $rows[] = [
                'id' => $id = (string) Str::uuid7(), 'organization_id' => $org, 'schedule_id' => $schedule->id, 'parent_id' => $parent, 'kind' => $kind, 'name' => $name,
                'position' => $position, 'start_date' => null, 'duration_days' => $days, 'is_contractual' => false, 'is_waiting' => false, 'trade_id' => $trade,
                'progress_percent' => 0, 'created_at' => $now, 'updated_at' => $now,
            ];

            return $id;
        };
        $link = function (string $from, string $to, string $type = 'FS', int $lag = 0) use (&$links, $org, $schedule, $now): void {
            $links[] = ['id' => (string) Str::uuid7(), 'organization_id' => $org, 'schedule_id' => $schedule->id, 'predecessor_id' => $from, 'successor_id' => $to, 'type' => $type, 'lag_days' => $lag, 'created_at' => $now, 'updated_at' => $now];
        };

        $firstTask = null;
        $houseBefore = null;
        $finished = [];
        $position = 0;
        for ($h = 1; $h <= $houses; $h++) {
            $house = $add('group', null, "Haus $h", $position++);
            $rowBefore = null;
            $houseFirst = null;
            for ($s = 0; $s < $storeys; $s++) {
                $storey = $add('group', $house, $s === 0 ? 'EG' : "$s. OG", $s);
                $row = [];
                for ($t = 0; $t < $perStorey; $t++) {
                    $row[] = $id = $add('task', $storey, self::WORK[$t % count(self::WORK)].' '.(intdiv($t, count(self::WORK)) + 1), $t, 1 + ($t * 7 + $s) % 5, $trades[($t + $s) % count($trades)]);
                    $firstTask ??= $id;
                    $houseFirst ??= $id;
                    if ($t > 0) {
                        $link($row[$t - 1], $id);
                    }
                    // Every third task also waits for the same work one storey below.
                    if ($rowBefore !== null && $t % 3 === 0) {
                        $link($rowBefore[$t], $id, $t === 0 ? 'SS' : 'FS', $t === 0 ? 5 : 0);
                    }
                }
                $rowBefore = $row;
            }
            $done = $add('milestone', $house, "Haus $h fertig", $storeys, 0);
            $link($rowBefore[$perStorey - 1], $done);
            $finished[] = $done;
            // The houses start ten days apart.
            if ($houseBefore !== null) {
                $link($houseBefore, $houseFirst, 'SS', 10);
            }
            $houseBefore = $houseFirst;
        }

        // A contractual date at the end, as real plans have one: with it every change is checked against it.
        $handover = $add('milestone', null, 'Übergabe', $position, 0);
        foreach ($finished as $done) {
            $link($done, $handover);
        }

        foreach (array_chunk($rows, 100) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }
        foreach (array_chunk($links, 200) as $chunk) {
            DB::table('dependencies')->insert($chunk);
        }
        $result = app(ScheduleCalculator::class)->calculate($schedule);
        $day = WorkCalendar::parseDay($result['projectFinish']);
        $calendar = new WorkCalendar($schedule->project->calendar(), $day);
        DB::table('tasks')->where('id', $handover)->update(['is_contractual' => true, 'start_date' => $calendar->dateOf($calendar->indexOnOrAfter($day) + 10)]);
        $kinds = array_count_values(array_column($rows, 'kind'));

        return ['tasks' => $kinds['task'], 'groups' => $kinds['group'], 'milestones' => $kinds['milestone'], 'links' => count($links), 'first_task' => $firstTask];
    }
}
