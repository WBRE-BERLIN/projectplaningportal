<?php

namespace App\Support;

use App\Enums\TaskKind;
use App\Models\Dependency;
use App\Models\Schedule;
use App\Models\Task;
use App\Models\Trade;

/** Writes several entries and links into a schedule at once: paste, duplicate, a sequence. Runs inside a change (ScheduleChanges). */
class PlanWriter
{
    public function __construct(private ScheduleCalculator $calculator) {}

    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  list<array<string, mixed>>  $links
     * @param  array<string, mixed>  $extra  written on every created entry
     * @return array<string, string> ref => id
     */
    public function insert(Schedule $schedule, array $rows, array $links, array $extra = []): array
    {
        $existing = $schedule->tasks()->get(['id', 'kind', 'parent_id'])->keyBy('id');
        $trades = Trade::query()->where('organization_id', $schedule->organization_id)->pluck('id')->flip();
        $positions = [];
        $ids = [];
        $kinds = [];
        foreach ($rows as $row) {
            $kind = TaskKind::from($row['kind']);
            $parent = $row['parent'];
            $parentId = $parent === null ? null : ($ids[$parent] ?? $parent);
            if ($parentId !== null) {
                $parentKind = $kinds[$parentId] ?? $existing->get($parentId)?->kind;
                abort_unless($parentKind === TaskKind::Group, 422, 'invalid_parent');
            }
            $trade = $row['trade_id'] ?? null;
            abort_if($trade !== null && ! isset($trades[$trade]), 422, 'invalid_trade');
            $waiting = $kind === TaskKind::Task && ($row['is_waiting'] ?? false);
            $positions[$parentId ?? ''] ??= $schedule->tasks()->where('parent_id', $parentId)->count();
            $task = Task::create([
                'organization_id' => $schedule->organization_id,
                'schedule_id' => $schedule->id,
                'parent_id' => $parentId,
                'kind' => $kind,
                'name' => $row['name'],
                'position' => $positions[$parentId ?? '']++,
                'start_date' => $kind === TaskKind::Group ? null : ($row['start_date'] ?? null),
                'duration_days' => match ($kind) {
                    TaskKind::Group => null, TaskKind::Milestone => 0, TaskKind::Task => $row['duration_days'] ?? 1
                },
                'is_contractual' => $kind === TaskKind::Milestone && ($row['is_contractual'] ?? false),
                'is_waiting' => $waiting,
                'trade_id' => $kind === TaskKind::Group || $waiting ? null : $trade,
                'color' => $row['color'] ?? null,
                'workers' => $row['workers'] ?? null,
                'steps' => $row['steps'] ?? null,
                'team_id' => $kind === TaskKind::Group ? null : ($row['team_id'] ?? null),
                ...$extra,
                ...($row['extra'] ?? []),
            ]);
            $ids[$row['ref']] = $task->id;
            $kinds[$task->id] = $kind;
        }
        foreach ($links as $link) {
            $from = $ids[$link['predecessor']] ?? $link['predecessor'];
            $to = $ids[$link['successor']] ?? $link['successor'];
            foreach ([$from, $to] as $end) {
                $kind = $kinds[$end] ?? $existing->get($end)?->kind;
                abort_if($kind === null || $kind === TaskKind::Group, 422, 'invalid_dependency');
            }
            abort_if($from === $to, 422, 'invalid_dependency');
            Dependency::firstOrCreate(
                ['schedule_id' => $schedule->id, 'predecessor_id' => $from, 'successor_id' => $to],
                ['organization_id' => $schedule->organization_id, 'type' => $link['type'] ?? 'FS', 'lag_days' => $link['lag_days'] ?? 0],
            );
        }
        $this->rejectIfUnschedulable($schedule);

        return $ids;
    }

    /** Inside the change's transaction, so a plan that cannot be calculated is rolled back. */
    public function rejectIfUnschedulable(Schedule $schedule): void
    {
        $result = $this->calculator->calculate($schedule);
        if ($result['ok']) {
            return;
        }
        abort(422, in_array('cycle', array_column($result['errors'], 'code'), true) ? 'dependency_cycle' : 'invalid_dependency');
    }
}
