<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Dependency;
use App\Models\ProjectTeam;
use App\Models\Schedule;
use App\Models\ScheduleEvent;
use App\Models\Task;
use App\Models\Trade;
use App\Support\ProjectRights;
use App\Support\ScheduleChanges;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class TaskController extends Controller
{
    use ScopesToOrganization;

    public function __construct(private ScheduleChanges $changes) {}

    public function store(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $data = $request->validate([
            'kind' => ['required', Rule::enum(TaskKind::class)],
            'name' => ['required', 'string', 'max:255'],
            'parent_id' => ['sometimes', 'nullable', 'uuid'],
            ...$this->dateRules(),
            ...$this->detailRules(),
        ]);
        $kind = TaskKind::from($data['kind']);
        $rights->require($kind === TaskKind::Milestone ? 'milestones.edit' : 'tasks.create');
        $this->keepToOwnTrades($rights, $kind, $data);
        $teamId = $rights->ownOnly ? $rights->teamId : $this->teamId($schedule, $data);

        [$task, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($data, $kind, $teamId) {
            $parentId = $this->groupId($schedule, $data['parent_id'] ?? null);
            $task = Task::create([
                'organization_id' => $schedule->organization_id,
                'schedule_id' => $schedule->id,
                'parent_id' => $parentId,
                'kind' => $kind,
                'name' => $data['name'],
                'position' => $this->siblings($schedule, $parentId)->count(),
                ...$this->dates($kind, $data, [
                    // No date of its own: as early as the project start and predecessors allow.
                    'start_date' => null,
                    'duration_days' => 1,
                    'is_contractual' => false,
                    'is_waiting' => false,
                    'trade_id' => null,
                ], $schedule->organization_id),
                'team_id' => $kind === TaskKind::Group ? null : $teamId,
            ]);
            $this->details($task, $data);
            $task->save();

            return ['task.created', $task->toApi(), $task];
        });

        return response()->json(['task' => $task->toApi(), 'version' => $version], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        [$task, $schedule, $rights] = $this->taskFor($request, $id, null);
        $data = $request->validate(['name' => ['sometimes', 'string', 'max:255'], ...$this->dateRules(), ...$this->detailRules()]);
        $this->refuseIfChangedMeanwhile($request, $schedule, $task);
        $this->keepToOwnTrades($rights, $task->kind, $data);
        // Only somebody who acts on the whole project gives a task to a team.
        $team = ! $rights->ownOnly && array_key_exists('team_id', $data) && $task->kind !== TaskKind::Group ? ['team_id' => $this->teamId($schedule, $data)] : [];

        [$task, $version] = $this->changes->apply($schedule, $request->user(), function () use ($task, $data, $team) {
            $task->fill($team);
            $task->fill(array_intersect_key($data, ['name' => true]));
            $task->fill($this->dates($task->kind, $data, $task->only(['start_date', 'duration_days', 'is_contractual', 'is_waiting', 'trade_id']), $task->organization_id));
            $this->details($task, $data);
            $changed = $task->getDirty();
            // What is changed by hand on a task of a sequence stays when the sequence is updated.
            $own = array_intersect(array_keys($changed), ['name', 'duration_days', 'trade_id', 'is_waiting', 'steps']);
            if ($task->sequence_id !== null && $own !== []) {
                $task->sequence_overrides = array_values(array_unique([...($task->sequence_overrides ?? []), ...$own]));
            }
            $task->save();

            return ['task.updated', ['id' => $task->id, 'changes' => $changed], $task];
        });

        return response()->json(['task' => $task->toApi(), 'version' => $version]);
    }

    /**
     * Reports how far a task is. Open to everyone who may report on the task (see progressScope),
     * which includes trades on the tasks of their own trade.
     */
    public function progress(Request $request, string $id): JsonResponse
    {
        $membership = $this->membership($request);
        [$task, $schedule] = $this->findTask($membership, $id);
        $rights = $this->rights($membership, $schedule->project_id);
        abort_unless($rights->sees($task), 404);
        abort_unless($rights->allows(ProjectRights::reportRight($task), $task), 403, 'progress_not_allowed');
        abort_if($task->kind === TaskKind::Group, 422, 'invalid_progress');

        $data = $request->validate(['progress_percent' => ['required', 'integer', 'min:0', 'max:100']]);
        $this->refuseIfChangedMeanwhile($request, $schedule, $task);
        // A milestone is reached or not.
        abort_if($task->kind === TaskKind::Milestone && ! in_array($data['progress_percent'], [0, 100], true), 422, 'invalid_progress');

        [$task, $version] = $this->changes->apply($schedule, $request->user(), function () use ($task, $data) {
            $from = $task->progress_percent;
            $task->update($data);

            return ['task.progress', ['id' => $task->id, 'from' => $from, 'to' => $task->progress_percent], $task];
        }, false);

        return response()->json(['task' => $task->toApi(), 'version' => $version]);
    }

    /**
     * Adds the waiting time the task's trade usually needs (screed: drying) right after the task:
     * a waiting task of the trade's usual length, linked finish-to-start. What followed the end
     * of the task now follows the end of the waiting time.
     */
    public function addWaiting(Request $request, string $id): JsonResponse
    {
        [$task, $schedule] = $this->taskFor($request, $id, 'tasks.edit');
        $trade = $task->trade_id ? Trade::query()->where('organization_id', $task->organization_id)->find($task->trade_id) : null;
        abort_unless($task->kind === TaskKind::Task && ! $task->is_waiting && $trade?->waiting_days, 422, 'no_waiting_time');

        [$waiting, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($task, $trade) {
            $waiting = Task::create([
                'organization_id' => $schedule->organization_id,
                'schedule_id' => $schedule->id,
                'parent_id' => $task->parent_id,
                'kind' => TaskKind::Task,
                'name' => $trade->waiting_name ?: 'Wartezeit',
                'position' => 0,
                'start_date' => null,
                'duration_days' => $trade->waiting_days,
                'is_contractual' => false,
                'is_waiting' => true,
                'trade_id' => null,
                // The waiting time stays with the team that has the task.
                'team_id' => $task->team_id,
            ]);
            // Directly below the task it belongs to.
            $siblings = $this->siblings($schedule, $task->parent_id)->reject(fn (Task $t) => $t->id === $waiting->id)->values();
            $siblings->splice($siblings->search(fn (Task $t) => $t->id === $task->id) + 1, 0, [$waiting]);
            $this->renumber($siblings);

            // Whatever waited for the end of the task waits for the end of the waiting time.
            Dependency::query()->where('schedule_id', $schedule->id)->where('predecessor_id', $task->id)
                ->whereIn('type', ['FS', 'FF'])->update(['predecessor_id' => $waiting->id]);
            Dependency::create([
                'organization_id' => $schedule->organization_id,
                'schedule_id' => $schedule->id,
                'predecessor_id' => $task->id,
                'successor_id' => $waiting->id,
                'type' => 'FS',
                'lag_days' => 0,
            ]);

            return ['task.created', $waiting->toApi() + ['after' => $task->id], $waiting];
        });

        return response()->json(['task' => $waiting->toApi(), 'version' => $version], 201);
    }

    /** Puts a task below another group (or the top level) at a position among its new siblings. */
    public function move(Request $request, string $id): JsonResponse
    {
        [$task, $schedule] = $this->taskFor($request, $id, null);
        $data = $request->validate([
            'parent_id' => ['present', 'nullable', 'uuid'],
            'position' => ['required', 'integer', 'min:0'],
        ]);

        [, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($task, $data) {
            $parentId = $this->groupId($schedule, $data['parent_id']);
            abort_if($parentId !== null && in_array($parentId, $this->withDescendants($schedule, $task->id), true), 422, 'invalid_parent');
            $oldParentId = $task->parent_id;

            $siblings = $this->siblings($schedule, $parentId)->reject(fn (Task $t) => $t->id === $task->id)->values();
            $siblings->splice(min($data['position'], $siblings->count()), 0, [$task]);
            $task->parent_id = $parentId;
            $this->renumber($siblings);
            if ($oldParentId !== $parentId) {
                $this->renumber($this->siblings($schedule, $oldParentId));
            }

            return ['task.moved', ['id' => $task->id, 'parent_id' => $parentId, 'position' => $task->position], null];
        });

        return response()->json([
            'tasks' => $schedule->tasks()->orderBy('position')->orderBy('id')->get()->map(fn (Task $t) => $t->toApi()),
            'version' => $version,
        ]);
    }

    /** Deletes a task; a group takes everything below it along. */
    public function destroy(Request $request, string $id): JsonResponse
    {
        [$task, $schedule] = $this->taskFor($request, $id, null);

        [$ids, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($task) {
            $ids = $this->withDescendants($schedule, $task->id);
            Task::query()->whereIn('id', $ids)->delete();
            // Links from or to a deleted entry go with it.
            Dependency::query()->where('schedule_id', $schedule->id)
                ->where(fn ($query) => $query->whereIn('predecessor_id', $ids)->orWhereIn('successor_id', $ids))->delete();
            $this->renumber($this->siblings($schedule, $task->parent_id));

            return ['task.deleted', ['ids' => $ids], $ids];
        });

        return response()->json(['deleted' => $ids, 'version' => $version]);
    }

    /**
     * Two members changing the same entry: the client names the schedule version it has seen
     * (header X-Takto-Base-Version). If someone else changed this entry after that version, the
     * change is refused, so nobody overwrites what they have not seen. Without the header
     * nothing is checked.
     */
    private function refuseIfChangedMeanwhile(Request $request, Schedule $schedule, Task $task): void
    {
        $base = $request->header('X-Takto-Base-Version');
        if (! is_string($base) || ! ctype_digit($base)) {
            return;
        }
        $changed = ScheduleEvent::query()->where('schedule_id', $schedule->id)->where('version', '>', (int) $base)
            ->whereIn('type', ['task.updated', 'task.progress', 'report.created'])
            ->where(fn ($query) => $query->whereNull('user_id')->orWhere('user_id', '!=', $request->user()->id))
            ->get()->contains(fn (ScheduleEvent $event) => ($event->payload['id'] ?? null) === $task->id
                // A report counts only when it also set the progress.
                || ($event->type === 'report.created' && ($event->payload['task_id'] ?? null) === $task->id && ($event->payload['progress'] ?? null) !== null));
        abort_if($changed, 409, 'conflict');
    }

    /** @return array<string, array<int, mixed>> */
    private function detailRules(): array
    {
        return [
            'color' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:8'],
            'is_end' => ['sometimes', 'boolean'],
            'workers' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:999'],
            'steps' => ['sometimes', 'array', 'max:50'],
            'steps.*.text' => ['required', 'string', 'max:255'],
            'steps.*.done' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * Colour, number of workers and steps. Only a milestone can end the project, and only one does.
     *
     * @param  array<string, mixed>  $data
     */
    private function details(Task $task, array $data): void
    {
        if ($task->kind === TaskKind::Group) {
            return;
        }
        $task->fill(array_intersect_key($data, ['color' => true, 'steps' => true]));
        if ($task->kind === TaskKind::Task && array_key_exists('workers', $data)) {
            $task->workers = $data['workers'];
        }
        if ($task->kind === TaskKind::Milestone && array_key_exists('is_end', $data)) {
            $task->is_end = (bool) $data['is_end'];
            if ($task->is_end) {
                Task::query()->where('schedule_id', $task->schedule_id)->whereKeyNot($task->id)->where('is_end', true)->update(['is_end' => false]);
            }
        }
    }

    /** @return array<string, array<int, mixed>> */
    private function dateRules(): array
    {
        return [
            // Null means: as early as the project start and the predecessors allow.
            'start_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'duration_days' => ['sometimes', 'integer', 'min:1', 'max:5000'],
            'is_contractual' => ['sometimes', 'boolean'],
            'is_waiting' => ['sometimes', 'boolean'],
            'trade_id' => ['sometimes', 'nullable', 'uuid'],
            'team_id' => ['sometimes', 'nullable', 'uuid'],
        ];
    }

    /**
     * A team's guest plans in the team's trades only.
     *
     * @param  array<string, mixed>  $data
     */
    private function keepToOwnTrades(ProjectRights $rights, TaskKind $kind, array $data): void
    {
        if (! $rights->ownOnly) {
            return;
        }
        abort_if($kind === TaskKind::Group, 403, 'not_allowed');
        abort_if(($data['trade_id'] ?? null) !== null && ! in_array($data['trade_id'], $rights->tradeIds, true), 403, 'not_allowed');
        abort_if(($data['is_contractual'] ?? false) || ($data['is_end'] ?? false), 403, 'not_allowed');
    }

    /**
     * The team named for a task: one of the schedule's project.
     *
     * @param  array<string, mixed>  $data
     */
    private function teamId(Schedule $schedule, array $data): ?string
    {
        $teamId = $data['team_id'] ?? null;
        abort_if($teamId !== null && ! ProjectTeam::query()->where('project_id', $schedule->project_id)->whereKey($teamId)->exists(), 422, 'invalid_team');

        return $teamId;
    }

    /**
     * What a task of this kind stores: groups carry no dates and no trade of their own, milestones
     * have no duration, and only milestones can be contractual. Only a task can be a waiting time,
     * and a waiting time belongs to no trade.
     *
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $current
     * @return array<string, mixed>
     */
    private function dates(TaskKind $kind, array $input, array $current, string $organizationId): array
    {
        $value = fn (string $key) => array_key_exists($key, $input) ? $input[$key] : $current[$key];
        $trade = $value('trade_id');
        if ($kind !== TaskKind::Group && $trade !== null && array_key_exists('trade_id', $input)) {
            $known = Trade::query()->where('organization_id', $organizationId)->whereKey($trade)->exists();
            abort_unless($known, 422, 'invalid_trade');
        }

        $waiting = $kind === TaskKind::Task && (bool) $value('is_waiting');

        return match ($kind) {
            TaskKind::Group => ['start_date' => null, 'duration_days' => null, 'is_contractual' => false, 'is_waiting' => false, 'trade_id' => null],
            TaskKind::Milestone => ['start_date' => $value('start_date'), 'duration_days' => 0, 'is_contractual' => (bool) $value('is_contractual'), 'is_waiting' => false, 'trade_id' => $trade],
            TaskKind::Task => ['start_date' => $value('start_date'), 'duration_days' => (int) $value('duration_days'), 'is_contractual' => false, 'is_waiting' => $waiting, 'trade_id' => $waiting ? null : $trade],
        };
    }

    /** The id of an existing group of this schedule, or null for the top level. */
    private function groupId(Schedule $schedule, ?string $parentId): ?string
    {
        if ($parentId === null) {
            return null;
        }
        $isGroup = $schedule->tasks()->whereKey($parentId)->where('kind', TaskKind::Group)->exists();
        abort_unless($isGroup, 422, 'invalid_parent');

        return $parentId;
    }

    /** @return Collection<int, Task> */
    private function siblings(Schedule $schedule, ?string $parentId)
    {
        return $schedule->tasks()->where('parent_id', $parentId)->orderBy('position')->orderBy('id')->get();
    }

    /** @param  iterable<int, Task>  $tasks */
    private function renumber(iterable $tasks): void
    {
        $position = 0;
        foreach ($tasks as $task) {
            $task->position = $position++;
            $task->save();
        }
    }

    /** @return array<int, string> the task's id followed by the ids of everything below it */
    private function withDescendants(Schedule $schedule, string $taskId): array
    {
        $children = $schedule->tasks()->get(['id', 'parent_id'])->groupBy('parent_id');
        $ids = [];
        $queue = [$taskId];
        while ($queue !== []) {
            $id = array_shift($queue);
            $ids[] = $id;
            foreach ($children->get($id, []) as $child) {
                $queue[] = $child->id;
            }
        }

        return $ids;
    }
}
