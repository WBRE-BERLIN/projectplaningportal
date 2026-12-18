<?php

namespace App\Support;

use App\Models\Dependency;
use App\Models\Schedule;
use App\Models\Task;
use App\Scheduling\Engine;
use Illuminate\Support\Collection;

/**
 * Feeds a stored schedule to the scheduling engine. Only translation happens here; every rule
 * about dates, float and calendars lives in App\Scheduling.
 */
class ScheduleCalculator
{
    public function __construct(private Engine $engine) {}

    /**
     * @param  Collection<int, Task>|null  $tasks  defaults to the stored tasks
     * @param  Collection<int, Dependency>|null  $dependencies  defaults to the stored dependencies
     * @return array<string, mixed> the engine's result
     */
    public function calculate(Schedule $schedule, ?Collection $tasks = null, ?Collection $dependencies = null): array
    {
        $tasks ??= $schedule->tasks()->orderBy('position')->orderBy('id')->get();
        $dependencies ??= $schedule->dependencies()->orderBy('id')->get();

        return $this->engine->calculate([
            'projectStart' => $schedule->project->start_date,
            'calendar' => $schedule->project->calendar(),
            'tasks' => $tasks->map(fn (Task $task) => [
                'id' => $task->id,
                'kind' => $task->kind->value,
                'parentId' => $task->parent_id,
                'durationDays' => $task->duration_days,
                'startNoEarlierThan' => $task->start_date,
                // A contractual milestone is fixed on its date: not earlier, and late is a violation.
                'deadline' => $task->is_contractual ? $task->start_date : null,
            ])->all(),
            'dependencies' => $dependencies->map(fn (Dependency $dependency) => [
                'id' => $dependency->id,
                'predecessorId' => $dependency->predecessor_id,
                'successorId' => $dependency->successor_id,
                'type' => $dependency->type,
                'lagDays' => $dependency->lag_days,
            ])->all(),
        ]);
    }

    /**
     * The result in the shape the API returns.
     *
     * @param  array<string, mixed>  $result
     * @return array<string, mixed>
     */
    public function present(array $result): array
    {
        if (! $result['ok']) {
            return ['ok' => false, 'errors' => $result['errors'], 'project_finish' => null, 'tasks' => (object) []];
        }

        $tasks = [];
        foreach ($result['tasks'] as $task) {
            $tasks[$task['id']] = [
                'early_start' => $task['earlyStart'],
                'early_finish' => $task['earlyFinish'],
                'late_start' => $task['lateStart'],
                'late_finish' => $task['lateFinish'],
                'total_float_days' => $task['totalFloatDays'],
                'free_float_days' => $task['freeFloatDays'],
                'critical' => $task['critical'],
                'deadline_overrun_days' => $task['deadlineOverrunDays'],
            ];
        }

        return ['ok' => true, 'errors' => [], 'project_finish' => $result['projectFinish'], 'tasks' => (object) $tasks];
    }
}
