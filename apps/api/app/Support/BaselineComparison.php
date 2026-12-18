<?php

namespace App\Support;

use App\Models\Baseline;
use App\Scheduling\WorkCalendar;

/**
 * Puts the current dates of a schedule next to a baseline. The difference in working days comes
 * from the scheduling engine's calendar.
 */
class BaselineComparison
{
    /**
     * @param  array<string, mixed>  $computed  the result of ScheduleCalculator::present
     * @param  array<string, mixed>  $calendar  the project's calendar as the engine takes it
     * @return array<string, mixed>
     */
    public function compare(Baseline $baseline, array $computed, array $calendar): array
    {
        $current = (array) $computed['tasks'];
        // Positive: later than the baseline. Null: nothing to compare with.
        $variance = fn (?string $then, ?string $now) => $then !== null && $now !== null ? WorkCalendar::difference($calendar, $then, $now) : null;

        $tasks = [];
        foreach ($baseline->tasks as $id => $frozen) {
            $tasks[$id] = [
                'early_start' => $frozen['early_start'],
                'early_finish' => $frozen['early_finish'],
                'finish_variance_days' => $variance($frozen['early_finish'], $current[$id]['early_finish'] ?? null),
            ];
        }

        return $baseline->toApi() + [
            'finish_variance_days' => $variance($baseline->project_finish, $computed['project_finish']),
            'tasks' => (object) $tasks,
        ];
    }
}
