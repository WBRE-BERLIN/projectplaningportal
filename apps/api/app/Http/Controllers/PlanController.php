<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Dependency;
use App\Models\ProjectTeam;
use App\Models\Schedule;
use App\Models\ScheduleVersion;
use App\Models\Task;
use App\Models\TaskFile;
use App\Support\PlanState;
use App\Support\PlanWriter;
use App\Support\ProgressRollup;
use App\Support\ProjectRights;
use App\Support\ScheduleCalculator;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Work on a plan as a whole: several entries at once (paste, delete, bring back), saved states
 * (Planungsstände) and variants (Entwürfe, planned apart and then taken over).
 */
class PlanController extends Controller
{
    use ScopesToOrganization;

    private const MAX_ENTRIES = 500;

    public function __construct(private ScheduleChanges $changes, private ScheduleCalculator $calculator, private PlanState $states, private PlanWriter $writer) {}

    /**
     * Creates several entries and links in one step (paste, duplicate). Entries name each other
     * by `ref`; a parent or an end of a link may also be the id of an existing entry.
     */
    public function createMany(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $data = $request->validate([
            'tasks' => ['required', 'array', 'min:1', 'max:'.self::MAX_ENTRIES],
            'tasks.*.ref' => ['required', 'string', 'max:64'],
            'tasks.*.parent' => ['present', 'nullable', 'string', 'max:64'],
            'tasks.*.kind' => ['required', Rule::enum(TaskKind::class)],
            'tasks.*.name' => ['required', 'string', 'max:255'],
            'tasks.*.start_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'tasks.*.duration_days' => ['sometimes', 'integer', 'min:1', 'max:5000'],
            'tasks.*.is_contractual' => ['sometimes', 'boolean'],
            'tasks.*.is_waiting' => ['sometimes', 'boolean'],
            'tasks.*.trade_id' => ['sometimes', 'nullable', 'uuid'],
            'tasks.*.team_id' => ['sometimes', 'nullable', 'uuid'],
            'tasks.*.color' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:8'],
            'tasks.*.workers' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:999'],
            'tasks.*.steps' => ['sometimes', 'array', 'max:50'],
            'tasks.*.steps.*.text' => ['required', 'string', 'max:255'],
            'tasks.*.steps.*.done' => ['sometimes', 'boolean'],
            'dependencies' => ['sometimes', 'array', 'max:2000'],
            'dependencies.*.predecessor' => ['required', 'string', 'max:64'],
            'dependencies.*.successor' => ['required', 'string', 'max:64'],
            'dependencies.*.type' => ['sometimes', Rule::in(Dependency::TYPES)],
            'dependencies.*.lag_days' => ['sometimes', 'integer', 'min:-999', 'max:999'],
        ]);

        $kinds = array_column($data['tasks'], 'kind');
        $rights->require(in_array('milestone', $kinds, true) ? 'milestones.edit' : 'tasks.create');
        if (array_diff($kinds, ['milestone']) !== []) {
            $rights->require('tasks.create');
        }
        if (($data['dependencies'] ?? []) !== []) {
            $rights->require('dependencies.edit');
        }
        $extra = [];
        $teams = array_values(array_unique(array_filter(array_column($data['tasks'], 'team_id'))));
        abort_unless(ProjectTeam::query()->where('project_id', $schedule->project_id)->whereIn('id', $teams)->count() === count($teams), 422, 'invalid_team');
        if ($rights->ownOnly) {
            // A team's guest creates in the team's trades, for the team, and links into what is theirs.
            $refs = array_flip(array_column($data['tasks'], 'ref'));
            $existing = $schedule->tasks()->get()->keyBy('id');
            foreach ($data['tasks'] as $row) {
                abort_if($row['kind'] === 'group' || ($row['is_contractual'] ?? false), 403, 'not_allowed');
                abort_if(($row['trade_id'] ?? null) !== null && ! in_array($row['trade_id'], $rights->tradeIds, true), 403, 'not_allowed');
                $parent = $row['parent'] === null || isset($refs[$row['parent']]) ? null : $existing->get($row['parent']);
                abort_if($row['parent'] !== null && ! isset($refs[$row['parent']]) && ($parent === null || ! $rights->sees($parent)), 422, 'invalid_parent');
            }
            foreach ($data['dependencies'] ?? [] as $link) {
                foreach (['predecessor', 'successor'] as $end) {
                    $task = isset($refs[$link[$end]]) ? null : $existing->get($link[$end]);
                    abort_if(! isset($refs[$link[$end]]) && ($task === null || ! $rights->sees($task) || ($end === 'successor' && ! $rights->owns($task))), 403, 'not_allowed');
                }
            }
            $extra = ['team_id' => $rights->teamId];
        }

        [$created, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($data, $extra) {
            $created = $this->writer->insert($schedule, $data['tasks'], $data['dependencies'] ?? [], $extra);

            return ['tasks.created', ['ids' => array_values($created)], $created];
        });

        return response()->json(['ids' => $created, 'version' => $version], 201);
    }

    /** Deletes several entries; groups take everything below them along. */
    public function deleteMany(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $data = $request->validate(['ids' => ['required', 'array', 'min:1', 'max:'.self::MAX_ENTRIES], 'ids.*' => ['uuid']]);
        $this->mayChangeAll($rights, $schedule->tasks()->whereIn('id', $data['ids'])->get());

        [$ids, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($data) {
            $children = $schedule->tasks()->get(['id', 'parent_id'])->groupBy('parent_id');
            $known = $schedule->tasks()->whereIn('id', $data['ids'])->pluck('id')->all();
            $ids = [];
            $queue = $known;
            while ($queue !== []) {
                $id = array_shift($queue);
                $ids[$id] = true;
                foreach ($children->get($id, []) as $child) {
                    $queue[] = $child->id;
                }
            }
            $ids = array_keys($ids);
            Task::query()->whereIn('id', $ids)->delete();
            Dependency::query()->where('schedule_id', $schedule->id)
                ->where(fn ($query) => $query->whereIn('predecessor_id', $ids)->orWhereIn('successor_id', $ids))->delete();

            return ['task.deleted', ['ids' => $ids], $ids];
        });

        return response()->json(['deleted' => $ids, 'version' => $version]);
    }

    /** Brings deleted entries back, with the links that went with them (undo of a delete). */
    public function restoreMany(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $data = $request->validate(['ids' => ['required', 'array', 'min:1', 'max:5000'], 'ids.*' => ['uuid']]);
        $this->mayChangeAll($rights, Task::onlyTrashed()->where('schedule_id', $schedule->id)->whereIn('id', $data['ids'])->get());

        [, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($data) {
            $ids = Task::onlyTrashed()->where('schedule_id', $schedule->id)->whereIn('id', $data['ids'])->pluck('id')->all();
            Task::onlyTrashed()->whereIn('id', $ids)->restore();
            $alive = $schedule->tasks()->pluck('id')->flip();
            $taken = $schedule->dependencies()->get()->mapWithKeys(fn (Dependency $d) => [$d->predecessor_id.'>'.$d->successor_id => true]);
            $links = Dependency::onlyTrashed()->where('schedule_id', $schedule->id)
                ->where(fn ($query) => $query->whereIn('predecessor_id', $ids)->orWhereIn('successor_id', $ids))->orderByDesc('deleted_at')->get();
            foreach ($links as $link) {
                $key = $link->predecessor_id.'>'.$link->successor_id;
                if (isset($alive[$link->predecessor_id], $alive[$link->successor_id]) && ! isset($taken[$key])) {
                    $link->restore();
                    $taken[$key] = true;
                }
            }
            $this->writer->rejectIfUnschedulable($schedule);

            return ['tasks.restored', ['ids' => $ids], null];
        });

        return response()->json(['version' => $version]);
    }

    /**
     * Several entries at once need the right for each of them; a team's guest changes own entries only, never a group.
     *
     * @param  iterable<int, Task>  $tasks
     */
    private function mayChangeAll(ProjectRights $rights, iterable $tasks): void
    {
        foreach ($tasks as $task) {
            abort_if($rights->ownOnly && $task->kind === TaskKind::Group, 403, 'not_allowed');
            $rights->require(ProjectRights::editRight($task->kind), $task);
        }
    }

    /** Removes the links between the named entries; for a single entry, all of its links. */
    public function unlink(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $rights->requireWhole('dependencies.edit');
        $data = $request->validate(['task_ids' => ['required', 'array', 'min:1', 'max:'.self::MAX_ENTRIES], 'task_ids.*' => ['uuid']]);

        [$removed, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($data) {
            $ids = $data['task_ids'];
            $query = $schedule->dependencies();
            $links = count($ids) === 1
                ? $query->where(fn ($q) => $q->whereIn('predecessor_id', $ids)->orWhereIn('successor_id', $ids))->get()
                : $query->whereIn('predecessor_id', $ids)->whereIn('successor_id', $ids)->get();
            Dependency::query()->whereIn('id', $links->pluck('id'))->delete();

            return ['dependencies.deleted', ['ids' => $links->pluck('id')->all()], $links->map(fn (Dependency $d) => $d->toApi())->values()->all()];
        });

        return response()->json(['removed' => $removed, 'version' => $version]);
    }

    public function versions(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $rights->requireWhole('tasks.view');
        $versions = ScheduleVersion::query()->where('schedule_id', $schedule->id)->with('user')
            ->orderByDesc('created_at')->orderByDesc('id')->limit(300)->get(['id', 'name', 'is_auto', 'user_id', 'task_count', 'created_at']);

        return response()->json(['versions' => $versions->map(fn (ScheduleVersion $v) => $v->toApi())]);
    }

    public function saveVersion(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $rights->requireWhole('versions');
        $data = $request->validate(['name' => ['required', 'string', 'max:255']]);
        $version = $this->states->save($schedule, $request->user(), $data['name'], false);

        return response()->json(['version' => $version->load('user')->toApi()], 201);
    }

    /** A saved state as a plan to look at: its entries with the dates they had under today's calendar. */
    public function showVersion(Request $request, string $id): JsonResponse
    {
        [$version, $schedule] = $this->findVersion($request, $id, false);
        $tasks = collect($version->state['tasks'])->map(function (array $row) use ($schedule) {
            $task = new Task(['organization_id' => $schedule->organization_id, 'schedule_id' => $schedule->id, ...array_intersect_key($row, array_flip([...PlanState::FIELDS, 'progress_percent']))]);
            $task->id = $row['id'];

            return $task;
        });
        $dependencies = collect($version->state['dependencies'])->values()->map(function (array $row, int $index) {
            $dependency = new Dependency($row);
            $dependency->id = 'v'.$index;

            return $dependency;
        });

        return response()->json([
            'version' => $version->load('user')->toApi(),
            'tasks' => $tasks->map(fn (Task $t) => $t->toApi())->values(),
            'dependencies' => $dependencies->map(fn (Dependency $d) => $d->toApi())->values(),
            'computed' => $this->calculator->present($this->calculator->calculate($schedule, $tasks, $dependencies)),
            'progress' => (object) ProgressRollup::of($tasks),
        ]);
    }

    /** Goes back to a saved state. The state before is kept, so the step can be taken back. */
    public function restoreVersion(Request $request, string $id): JsonResponse
    {
        [$version, $schedule] = $this->findVersion($request, $id, true);

        [, $number] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($version, $request) {
            $this->states->save($schedule, $request->user(), null, true);
            $this->states->apply($schedule, $version->state);
            $this->writer->rejectIfUnschedulable($schedule);

            return ['plan.restored', ['version_id' => $version->id, 'name' => $version->name], null];
        });

        return response()->json(['version' => $number]);
    }

    public function deleteVersion(Request $request, string $id): JsonResponse
    {
        [$version] = $this->findVersion($request, $id, true);
        $version->delete();

        return response()->json(null, 204);
    }

    /** A variant: a copy of the plan to work on apart from the live one. */
    public function createVariant(Request $request, string $scheduleId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $source = $this->findSchedule($membership, $scheduleId);
        $data = $request->validate(['name' => ['required', 'string', 'max:255'], 'description' => ['sometimes', 'nullable', 'string', 'max:1000']]);

        $variant = DB::transaction(function () use ($source, $data) {
            $variant = Schedule::create([
                'organization_id' => $source->organization_id,
                'project_id' => $source->project_id,
                'name' => $data['name'],
                'description' => $data['description'] ?? null,
                'variant_of' => $source->variant_of ?? $source->id,
            ]);
            $state = $this->states->capture($source);
            [$copy, $ids] = $this->states->withIds($state);
            $origin = array_flip($ids);
            // A copy of a variant keeps pointing at the live entries.
            $live = array_column($state['tasks'], 'origin_task_id', 'id');
            $copy['tasks'] = array_map(fn (array $row) => [...$row, 'origin_task_id' => $source->variant_of === null ? $origin[$row['id']] : $live[$origin[$row['id']]]], $copy['tasks']);
            $this->states->apply($variant, $copy, ['progress_percent', 'origin_task_id']);

            return $variant;
        });

        return response()->json(['id' => $variant->id, 'name' => $variant->name, 'variant_of' => $variant->variant_of, 'description' => $variant->description], 201);
    }

    /**
     * Takes a variant over into the live plan: entries that came from the live plan are changed
     * there (so their reports, photos and progress stay), new ones are added, missing ones go.
     */
    public function goLive(Request $request, string $variantId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $variant = $this->findSchedule($membership, $variantId);
        abort_if($variant->variant_of === null, 422, 'not_a_variant');
        $live = $this->findSchedule($membership, $variant->variant_of);

        [, $version] = $this->changes->apply($live, $request->user(), function (Schedule $live) use ($variant, $request) {
            $this->states->save($live, $request->user(), null, true);
            $state = $this->states->capture($variant);
            $known = Task::withTrashed()->where('schedule_id', $live->id)->pluck('id')->flip();
            $ids = [];
            foreach ($state['tasks'] as $row) {
                if ($row['origin_task_id'] !== null && isset($known[$row['origin_task_id']])) {
                    $ids[$row['id']] = $row['origin_task_id'];
                }
            }
            [$mapped, $ids] = $this->states->withIds($state, $ids);
            $this->states->apply($live, $mapped);
            $this->writer->rejectIfUnschedulable($live);
            // The variant now knows which live entry each of its own became.
            foreach ($ids as $from => $to) {
                Task::query()->whereKey($from)->update(['origin_task_id' => $to]);
            }

            $this->copyFiles($variant, $ids);

            return ['plan.variant_live', ['variant_id' => $variant->id, 'name' => $variant->name], null];
        });

        return response()->json(['id' => $live->id, 'version' => $version]);
    }

    /**
     * Files attached in the variant go to the live entries. A file the live entry already has
     * (same name and size) is left alone, so going live twice does not double them.
     *
     * @param  array<string, string>  $ids  variant task id => live task id
     */
    private function copyFiles(Schedule $variant, array $ids): int
    {
        $copied = 0;
        foreach (TaskFile::query()->where('schedule_id', $variant->id)->orderBy('created_at')->orderBy('id')->get() as $file) {
            $target = $ids[$file->task_id] ?? null;
            if ($target === null || TaskFile::query()->where('task_id', $target)->where('name', $file->name)->where('size', $file->size)->exists()) {
                continue;
            }
            $path = "task-files/{$file->organization_id}/{$target}/".Str::uuid7().'.'.pathinfo($file->path, PATHINFO_EXTENSION);
            if (! Storage::disk('local')->copy($file->path, $path)) {
                continue;
            }
            TaskFile::create([
                'organization_id' => $file->organization_id, 'schedule_id' => $variant->variant_of, 'task_id' => $target,
                'user_id' => $file->user_id, 'name' => $file->name, 'path' => $path, 'mime' => $file->mime, 'size' => $file->size,
            ]);
            $copied++;
        }

        return $copied;
    }

    /** @return array{0: ScheduleVersion, 1: Schedule} */
    private function findVersion(Request $request, string $id, bool $change): array
    {
        $version = ScheduleVersion::query()->where('organization_id', $this->membership($request)->organization_id)->findOrFail($id);
        [$schedule, $rights] = $this->scheduleFor($request, $version->schedule_id);
        // Saved states show the whole plan as it was.
        $rights->requireWhole($change ? 'versions' : 'tasks.view');

        return [$version, $schedule];
    }
}
