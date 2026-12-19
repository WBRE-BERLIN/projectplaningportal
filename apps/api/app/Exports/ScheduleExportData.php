<?php

namespace App\Exports;

use App\Models\Dependency;
use App\Models\Schedule;
use App\Models\Task;
use App\Models\Trade;
use App\Support\ProjectRights;
use App\Support\ScheduleCalculator;

/**
 * A schedule as it is shown: rows in outline order with their number, depth, calculated dates,
 * trade and predecessors. Shared by all exports, so they show the same plan as the screen.
 */
final class ScheduleExportData
{
    /**
     * @param  list<array{task: Task, number: string, depth: int, dates: ?array<string, mixed>, trade: ?Trade, predecessors: string}>  $rows
     * @param  list<Dependency>  $dependencies
     * @param  array<string, mixed>  $calendar  the work calendar as the engine takes it
     */
    public function __construct(
        public readonly Schedule $schedule,
        public readonly array $rows,
        public readonly array $dependencies,
        public readonly ?string $projectFinish,
        public readonly array $calendar,
    ) {}

    /** @param  ProjectRights|null  $rights  whose export this is: a team that is not shown the whole plan gets its own entries */
    public static function for(Schedule $schedule, ScheduleCalculator $calculator, ?ProjectRights $rights = null): self
    {
        $tasks = $schedule->tasks()->orderBy('position')->orderBy('id')->get();
        $dependencies = $schedule->dependencies()->orderBy('id')->get();
        $computed = $calculator->calculate($schedule, $tasks, $dependencies);
        $dates = [];
        foreach ($computed['ok'] ? $computed['tasks'] : [] as $result) {
            $dates[$result['id']] = $result;
        }
        $trades = Trade::query()->where('organization_id', $schedule->organization_id)->get()->keyBy('id');
        // Dates come from the whole plan; what is left out is only not listed.
        $tasks = $rights?->shown($tasks) ?? $tasks;

        // Outline order: depth first, siblings by position. An entry whose parent is missing goes to the top level.
        $ids = $tasks->pluck('id')->flip();
        $children = [];
        foreach ($tasks as $task) {
            $children[$task->parent_id !== null && $ids->has($task->parent_id) ? $task->parent_id : ''][] = $task;
        }
        $rows = [];
        $visit = function (string $parent, int $depth, string $prefix) use (&$visit, &$rows, $children, $dates, $trades): void {
            foreach ($children[$parent] ?? [] as $index => $task) {
                $number = $prefix.($index + 1);
                $rows[] = [
                    'task' => $task,
                    'number' => $number,
                    'depth' => $depth,
                    'dates' => $dates[$task->id] ?? null,
                    'trade' => $task->trade_id !== null ? $trades->get($task->trade_id) : null,
                    'predecessors' => '',
                ];
                $visit($task->id, $depth + 1, $number.'.');
            }
        };
        $visit('', 0, '');

        $numberOf = [];
        foreach ($rows as $row) {
            $numberOf[$row['task']->id] = $row['number'];
        }
        foreach ($rows as $i => $row) {
            $texts = [];
            foreach ($dependencies as $dependency) {
                if ($dependency->successor_id === $row['task']->id) {
                    $lag = $dependency->lag_days;
                    $texts[] = ($numberOf[$dependency->predecessor_id] ?? '?').' '.__('planning.export.types.'.$dependency->type)
                        .($lag !== 0 ? ' '.($lag > 0 ? '+' : '−').abs($lag).' '.__('planning.export.workdays') : '');
                }
            }
            $rows[$i]['predecessors'] = implode(', ', $texts);
        }

        return new self($schedule, $rows, $dependencies->all(), $computed['ok'] ? $computed['projectFinish'] : null, $schedule->project->calendar());
    }

    /** File name without extension, safe for a Content-Disposition header. */
    public function fileName(): string
    {
        $name = $this->schedule->project->name.' '.$this->schedule->name;
        $name = strtr($name, ['ä' => 'ae', 'ö' => 'oe', 'ü' => 'ue', 'Ä' => 'Ae', 'Ö' => 'Oe', 'Ü' => 'Ue', 'ß' => 'ss']);
        $name = trim((string) preg_replace('/[^A-Za-z0-9]+/', '-', $name), '-');

        return ($name === '' ? 'Terminplan' : substr($name, 0, 80)).'-'.now()->format('Y-m-d');
    }
}
