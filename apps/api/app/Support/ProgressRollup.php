<?php

namespace App\Support;

use App\Enums\TaskKind;
use App\Models\Task;
use Illuminate\Support\Collection;

/**
 * Progress of every entry of a schedule in percent. Tasks and milestones carry their own value.
 * A group shows the average of the tasks anywhere below it, weighted by their duration; a group
 * that holds only milestones shows the share of milestones reached.
 */
class ProgressRollup
{
    /**
     * @param  Collection<int, Task>  $tasks  all tasks of one schedule
     * @return array<string, int> task id => 0–100
     */
    public static function of(Collection $tasks): array
    {
        $children = $tasks->groupBy(fn (Task $task) => $task->parent_id ?? '');
        $progress = [];

        // Returns [done working days, working days, milestones reached, milestones] below a parent.
        $sum = function (string $parentId, array $seen) use (&$sum, &$progress, $children): array {
            $total = [0.0, 0, 0, 0];
            foreach ($children->get($parentId, []) as $task) {
                if ($task->kind === TaskKind::Group) {
                    // Defensive: corrupt data must not loop.
                    $below = isset($seen[$task->id]) ? [0.0, 0, 0, 0] : $sum($task->id, $seen + [$task->id => true]);
                    $progress[$task->id] = match (true) {
                        $below[1] > 0 => (int) round($below[0] / $below[1] * 100),
                        $below[3] > 0 => (int) round($below[2] / $below[3] * 100),
                        default => 0,
                    };
                } elseif ($task->kind === TaskKind::Milestone) {
                    $progress[$task->id] = $task->progress_percent;
                    $below = [0.0, 0, $task->progress_percent >= 100 ? 1 : 0, 1];
                } else {
                    $progress[$task->id] = $task->progress_percent;
                    $days = max(1, (int) $task->duration_days);
                    $below = [$days * $task->progress_percent / 100, $days, 0, 0];
                }
                foreach ($below as $i => $value) {
                    $total[$i] += $value;
                }
            }

            return $total;
        };
        $sum('', []);
        // Entries whose parent is missing still get their own value.
        foreach ($tasks as $task) {
            $progress[$task->id] ??= $task->kind === TaskKind::Group ? 0 : $task->progress_percent;
        }

        return $progress;
    }
}
