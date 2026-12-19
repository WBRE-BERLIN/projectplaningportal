<?php

namespace App\Support;

use App\Models\Dependency;
use App\Models\ProjectTeam;
use App\Models\Schedule;
use App\Models\ScheduleVersion;
use App\Models\Task;
use App\Models\User;
use Illuminate\Support\Str;

/**
 * The planning data of a schedule as one value: its entries and links. Saved states
 * (Planungsstände), variants (Entwürfe) and going back to an earlier state all work on it.
 * What happened on site (progress, reports, photos, tickets) is not part of it.
 */
class PlanState
{
    /** What of a task belongs to the plan. */
    public const FIELDS = ['parent_id', 'kind', 'name', 'position', 'start_date', 'duration_days', 'is_contractual', 'is_waiting', 'trade_id', 'team_id', 'color', 'is_end', 'workers', 'steps', 'sequence_id', 'sequence_item_id', 'sequence_instance_id', 'sequence_overrides'];

    /** A new state at most this often by itself. */
    public const AUTO_SECONDS = 900;

    private const KEEP_AUTO = 100;

    /** @return array{tasks: list<array<string, mixed>>, dependencies: list<array<string, mixed>>} */
    public function capture(Schedule $schedule): array
    {
        return [
            'tasks' => $schedule->tasks()->orderBy('position')->orderBy('id')->get()->map(fn (Task $task) => [
                'id' => $task->id,
                ...$task->only(self::FIELDS),
                'kind' => $task->kind->value,
                'progress_percent' => $task->progress_percent,
                'origin_task_id' => $task->origin_task_id,
            ])->all(),
            'dependencies' => $schedule->dependencies()->orderBy('id')->get()
                ->map(fn (Dependency $dependency) => $dependency->only(['predecessor_id', 'successor_id', 'type', 'lag_days']))->all(),
        ];
    }

    /**
     * Makes the schedule match the state: entries of the state are written (deleted ones come
     * back), all others are removed, the links are replaced. `also`: further fields to take
     * from the state (progress, origin) when a schedule is filled for the first time.
     *
     * @param  array{tasks: list<array<string, mixed>>, dependencies: list<array<string, mixed>>}  $state
     * @param  list<string>  $also
     */
    public function apply(Schedule $schedule, array $state, array $also = []): void
    {
        $existing = Task::withTrashed()->where('schedule_id', $schedule->id)->get()->keyBy('id');
        $keep = [];
        $late = [];
        // A team that is gone since the state was saved cannot get its tasks back.
        $teams = ProjectTeam::query()->where('project_id', $schedule->project_id)->pluck('id')->flip();
        foreach ($state['tasks'] as $row) {
            if (isset($row['team_id']) && ! $teams->has($row['team_id'])) {
                $row['team_id'] = null;
            }
            $task = $existing->get($row['id']);
            if ($task === null) {
                // An id from elsewhere must not be taken over by this schedule.
                abort_if(Task::withTrashed()->whereKey($row['id'])->exists(), 422, 'invalid_state');
                $task = new Task(['organization_id' => $schedule->organization_id, 'schedule_id' => $schedule->id]);
                $task->id = $row['id'];
            }
            $task->fill(array_intersect_key($row, array_flip([...self::FIELDS, ...$also])));
            $task->deleted_at = null;
            // A group may come after what is in it: its entries wait for it without a parent.
            $parent = $task->parent_id;
            if ($parent !== null && ! isset($keep[$parent]) && ! $existing->has($parent)) {
                $task->parent_id = null;
                $late[$row['id']] = $parent;
            }
            $task->save();
            $keep[$row['id']] = true;
        }
        foreach ($late as $id => $parent) {
            Task::query()->whereKey($id)->update(['parent_id' => isset($keep[$parent]) ? $parent : null]);
        }
        Task::query()->where('schedule_id', $schedule->id)->whereNotIn('id', array_keys($keep))->delete();
        Dependency::query()->where('schedule_id', $schedule->id)->delete();
        foreach ($state['dependencies'] as $row) {
            if (isset($keep[$row['predecessor_id']], $keep[$row['successor_id']])) {
                Dependency::create([
                    'organization_id' => $schedule->organization_id,
                    'schedule_id' => $schedule->id,
                    ...array_intersect_key($row, array_flip(['predecessor_id', 'successor_id', 'type', 'lag_days'])),
                ]);
            }
        }
    }

    /**
     * The state with other ids for its entries. `$ids` maps old to new; entries not in it get a
     * fresh id. Returns the state and the full map.
     *
     * @param  array{tasks: list<array<string, mixed>>, dependencies: list<array<string, mixed>>}  $state
     * @param  array<string, string>  $ids
     * @return array{0: array{tasks: list<array<string, mixed>>, dependencies: list<array<string, mixed>>}, 1: array<string, string>}
     */
    public function withIds(array $state, array $ids = []): array
    {
        foreach ($state['tasks'] as $row) {
            $ids[$row['id']] ??= (string) Str::uuid7();
        }
        $tasks = array_map(fn (array $row) => [...$row, 'id' => $ids[$row['id']], 'parent_id' => $row['parent_id'] === null ? null : ($ids[$row['parent_id']] ?? null)], $state['tasks']);
        $dependencies = [];
        foreach ($state['dependencies'] as $row) {
            if (isset($ids[$row['predecessor_id']], $ids[$row['successor_id']])) {
                $dependencies[] = [...$row, 'predecessor_id' => $ids[$row['predecessor_id']], 'successor_id' => $ids[$row['successor_id']]];
            }
        }

        return [['tasks' => $tasks, 'dependencies' => $dependencies], $ids];
    }

    public function save(Schedule $schedule, ?User $user, ?string $name, bool $auto): ScheduleVersion
    {
        $state = $this->capture($schedule);
        $version = ScheduleVersion::create([
            'organization_id' => $schedule->organization_id,
            'schedule_id' => $schedule->id,
            'name' => $name,
            'is_auto' => $auto,
            'user_id' => $user?->id,
            'task_count' => count($state['tasks']),
            'state' => $state,
            'created_at' => now(),
        ]);
        if ($auto) {
            $old = ScheduleVersion::query()->where('schedule_id', $schedule->id)->where('is_auto', true)
                ->orderByDesc('created_at')->orderByDesc('id')->skip(self::KEEP_AUTO)->take(1000)->pluck('id');
            ScheduleVersion::query()->whereIn('id', $old)->delete();
        }

        return $version;
    }

    /** Before a change: keeps the state as it is, unless one was kept in the last quarter of an hour. */
    public function saveIfDue(Schedule $schedule, ?User $user): void
    {
        $recent = ScheduleVersion::query()->where('schedule_id', $schedule->id)->where('created_at', '>', now()->subSeconds(self::AUTO_SECONDS))->exists();
        if ($recent) {
            return;
        }
        if ($schedule->tasks()->exists()) {
            $this->save($schedule, $user, null, true);
        }
    }
}
