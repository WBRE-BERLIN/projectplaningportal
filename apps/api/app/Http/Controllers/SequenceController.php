<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Dependency;
use App\Models\Schedule;
use App\Models\Sequence;
use App\Models\SequenceItem;
use App\Models\SequenceLink;
use App\Models\Task;
use App\Models\Trade;
use App\Scheduling\WorkCalendar;
use App\Support\PlanWriter;
use App\Support\ScheduleCalculator;
use App\Support\ScheduleChanges;
use App\Support\StandardSequences;
use App\Support\StandardTrades;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Sequences (Gewerkesequenzen): a run of work packages kept once per organization and placed
 * into as many rows of a plan as needed. A change to the sequence reaches every placed task,
 * except finished ones and what was changed by hand in the plan.
 */
class SequenceController extends Controller
{
    use ScopesToOrganization;

    /** What a placed task takes from its work package. */
    private const SYNCED = ['name', 'duration_days', 'trade_id', 'is_waiting', 'steps'];

    public function __construct(private ScheduleChanges $changes, private ScheduleCalculator $calculator, private PlanWriter $writer) {}

    public function index(Request $request): JsonResponse
    {
        // The organization's templates are not for guests.
        abort_if($this->membership($request)->is_external, 403, 'not_allowed');
        $sequences = Sequence::query()->where('organization_id', $this->membership($request)->organization_id)->with(['items', 'links'])->orderBy('name')->get();

        return response()->json(['sequences' => $sequences->map(fn (Sequence $s) => $s->toApi())]);
    }

    public function store(Request $request): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $data = $this->validated($request);
        $sequence = DB::transaction(function () use ($membership, $data) {
            $sequence = Sequence::create(['organization_id' => $membership->organization_id, 'name' => $data['name'], 'default_duration' => $data['default_duration'] ?? 5]);
            $this->write($sequence, $data);

            return $sequence;
        });

        return response()->json(['sequence' => $sequence->load(['items', 'links'])->toApi()], 201);
    }

    /**
     * Adds the usual sequences the organization does not have yet (by name), and with them the
     * standard trades they name. A sequence that exists is left alone.
     */
    public function standard(Request $request): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $org = $membership->organization_id;
        $created = DB::transaction(function () use ($org) {
            $have = Sequence::query()->where('organization_id', $org)->pluck('name')->map(fn (string $name) => mb_strtolower($name))->flip();
            $trades = Trade::query()->where('organization_id', $org)->get()->keyBy(fn (Trade $trade) => mb_strtolower($trade->name));
            $standard = collect(StandardTrades::LIST)->keyBy('name');
            $created = 0;
            foreach (StandardSequences::LIST as $entry) {
                if (isset($have[mb_strtolower($entry['name'])])) {
                    continue;
                }
                $items = [];
                $links = [];
                $main = null;
                foreach ($entry['items'] as $index => $pack) {
                    $trade = null;
                    if ($pack[1] !== null) {
                        $key = mb_strtolower($pack[1]);
                        if (! $trades->has($key)) {
                            $from = $standard->get($pack[1]);
                            $trades->put($key, Trade::create(['organization_id' => $org, 'name' => $pack[1], 'color' => $from['color'] ?? 1, 'waiting_name' => $from['waiting'][0] ?? null, 'waiting_days' => $from['waiting'][1] ?? null]));
                        }
                        $trade = $trades->get($key)->id;
                    }
                    $parallel = ($pack['parallel'] ?? false) && $index > 0;
                    $items[] = ['ref' => "p$index", 'name' => $pack[0], 'trade_id' => $trade, 'duration_days' => $pack[2], 'lane' => $parallel ? 1 : 0, 'is_waiting' => $pack['wait'] ?? false, 'steps' => array_map(fn (string $text) => ['text' => $text], $pack['steps'] ?? [])];
                    if ($parallel) {
                        $links[] = ['predecessor' => 'p'.($index - 1), 'successor' => "p$index", 'type' => 'SS'];
                    } else {
                        if ($main !== null) {
                            $links[] = ['predecessor' => "p$main", 'successor' => "p$index", 'type' => 'FS'];
                        }
                        $main = $index;
                    }
                }
                $sequence = Sequence::create(['organization_id' => $org, 'name' => $entry['name'], 'default_duration' => 5]);
                $this->write($sequence, ['items' => $items, 'links' => $links]);
                $created++;
            }

            return $created;
        });

        return response()->json(['created' => $created], 201);
    }

    /** Saves the sequence and carries the change into every plan it was placed in. */
    public function update(Request $request, string $id): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $sequence = Sequence::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $data = $this->validated($request);

        $skipped = DB::transaction(function () use ($sequence, $data, $request) {
            $sequence->update(['name' => $data['name'], 'default_duration' => $data['default_duration'] ?? $sequence->default_duration]);
            $this->write($sequence, $data);

            return $this->propagate($sequence->load(['items', 'links']), $request);
        });

        return response()->json(['sequence' => $sequence->load(['items', 'links'])->toApi(), 'skipped' => $skipped]);
    }

    /** The sequence goes; the tasks it placed stay as ordinary tasks. */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $sequence = Sequence::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        DB::transaction(function () use ($sequence) {
            Task::query()->where('organization_id', $sequence->organization_id)->where('sequence_id', $sequence->id)
                ->update(['sequence_id' => null, 'sequence_item_id' => null, 'sequence_instance_id' => null, 'sequence_overrides' => null]);
            $sequence->delete();
        });

        return response()->json(null, 204);
    }

    /** Places the sequence into one or several rows, starting on the given day. */
    public function insert(Request $request, string $scheduleId, string $id): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $schedule = $this->findSchedule($membership, $scheduleId);
        $sequence = Sequence::query()->where('organization_id', $membership->organization_id)->with(['items', 'links'])->findOrFail($id);
        $data = $request->validate([
            'parent_ids' => ['required', 'array', 'min:1', 'max:50'],
            'parent_ids.*' => ['uuid', 'distinct'],
            'start_date' => ['required', 'date_format:Y-m-d'],
        ]);
        abort_if($sequence->items->isEmpty(), 422, 'empty_sequence');

        [$created, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($sequence, $data) {
            $origin = WorkCalendar::parseDay($data['start_date']);
            $calendar = new WorkCalendar($schedule->project->calendar(), $origin);
            $first = $calendar->indexOnOrAfter($origin);
            $follows = $sequence->links->pluck('successor_id')->flip();
            $created = [];
            foreach ($data['parent_ids'] as $parentId) {
                $instance = (string) Str::uuid7();
                $rows = $sequence->items->map(fn (SequenceItem $item) => [
                    'ref' => $parentId.':'.$item->id,
                    'parent' => $parentId,
                    'kind' => 'task',
                    ...$item->only(self::SYNCED),
                    // A package that follows another gets its date from the link.
                    'start_date' => isset($follows[$item->id]) ? null : $calendar->dateOf($first + $item->offset_days),
                    'extra' => ['sequence_id' => $sequence->id, 'sequence_item_id' => $item->id, 'sequence_instance_id' => $instance],
                ])->all();
                $links = $sequence->links->map(fn (SequenceLink $link) => [
                    'predecessor' => $parentId.':'.$link->predecessor_id,
                    'successor' => $parentId.':'.$link->successor_id,
                    'type' => $link->type,
                    'lag_days' => $link->lag_days,
                ])->all();
                $created = [...$created, ...array_values($this->writer->insert($schedule, $rows, $links))];
            }

            return ['sequence.inserted', ['sequence_id' => $sequence->id, 'ids' => $created], $created];
        });

        return response()->json(['ids' => $created, 'version' => $version], 201);
    }

    /** Makes a sequence out of tasks of one row; they become its first placement. */
    public function fromTasks(Request $request, string $scheduleId): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $schedule = $this->findSchedule($membership, $scheduleId);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'task_ids' => ['required', 'array', 'min:1', 'max:100'],
            'task_ids.*' => ['uuid', 'distinct'],
        ]);
        $tasks = $schedule->tasks()->whereIn('id', $data['task_ids'])->orderBy('position')->get();
        abort_unless($tasks->count() === count($data['task_ids']), 422, 'invalid_sequence_tasks');
        $fits = $tasks->every(fn (Task $task) => $task->kind === TaskKind::Task && $task->sequence_id === null && $task->progress_percent < 100)
            && $tasks->pluck('parent_id')->unique()->count() === 1;
        abort_unless($fits, 422, 'invalid_sequence_tasks');

        $computed = $this->calculator->present($this->calculator->calculate($schedule))['tasks'];
        $starts = $tasks->mapWithKeys(fn (Task $task) => [$task->id => ((array) $computed)[$task->id]['early_start'] ?? null]);
        $earliest = $starts->filter()->min();
        $calendar = $schedule->project->calendar();

        [$sequence, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($tasks, $data, $starts, $earliest, $calendar) {
            $sequence = Sequence::create(['organization_id' => $schedule->organization_id, 'name' => $data['name'], 'default_duration' => 5]);
            $instance = (string) Str::uuid7();
            $items = [];
            foreach ($tasks->values() as $position => $task) {
                $item = SequenceItem::create([
                    'organization_id' => $schedule->organization_id,
                    'sequence_id' => $sequence->id,
                    ...$task->only(self::SYNCED),
                    'offset_days' => $starts[$task->id] && $earliest ? max(0, WorkCalendar::difference($calendar, $earliest, $starts[$task->id])) : 0,
                    'position' => $position,
                ]);
                $items[$task->id] = $item->id;
                $task->update(['sequence_id' => $sequence->id, 'sequence_item_id' => $item->id, 'sequence_instance_id' => $instance, 'sequence_overrides' => null]);
            }
            foreach ($schedule->dependencies()->whereIn('predecessor_id', array_keys($items))->whereIn('successor_id', array_keys($items))->get() as $dependency) {
                SequenceLink::create([
                    'organization_id' => $schedule->organization_id,
                    'sequence_id' => $sequence->id,
                    'predecessor_id' => $items[$dependency->predecessor_id],
                    'successor_id' => $items[$dependency->successor_id],
                    'type' => $dependency->type,
                    'lag_days' => $dependency->lag_days,
                ]);
            }

            return ['sequence.created', ['sequence_id' => $sequence->id, 'ids' => array_keys($items)], $sequence];
        });

        return response()->json(['sequence' => $sequence->load(['items', 'links'])->toApi(), 'version' => $version], 201);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request): array
    {
        return $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'default_duration' => ['sometimes', 'integer', 'min:1', 'max:365'],
            'items' => ['present', 'array', 'max:100'],
            // The id of a package that exists, or any other name for a new one.
            'items.*.ref' => ['required', 'string', 'max:64', 'distinct'],
            'items.*.name' => ['required', 'string', 'max:255'],
            'items.*.trade_id' => ['sometimes', 'nullable', 'uuid'],
            'items.*.duration_days' => ['required', 'integer', 'min:1', 'max:5000'],
            'items.*.offset_days' => ['sometimes', 'integer', 'min:0', 'max:5000'],
            'items.*.lane' => ['sometimes', 'integer', 'min:0', 'max:50'],
            'items.*.is_waiting' => ['sometimes', 'boolean'],
            'items.*.steps' => ['sometimes', 'array', 'max:50'],
            'items.*.steps.*.text' => ['required', 'string', 'max:255'],
            'links' => ['sometimes', 'array', 'max:500'],
            'links.*.predecessor' => ['required', 'string', 'max:64'],
            'links.*.successor' => ['required', 'string', 'max:64', 'different:links.*.predecessor'],
            'links.*.type' => ['sometimes', Rule::in(Dependency::TYPES)],
            'links.*.lag_days' => ['sometimes', 'integer', 'min:-999', 'max:999'],
        ]);
    }

    /**
     * Replaces the packages and links of a sequence by what was sent.
     *
     * @param  array<string, mixed>  $data
     */
    private function write(Sequence $sequence, array $data): void
    {
        $trades = Trade::query()->where('organization_id', $sequence->organization_id)->pluck('id')->flip();
        $existing = $sequence->items()->get()->keyBy('id');
        $ids = [];
        foreach (array_values($data['items']) as $position => $row) {
            $trade = $row['trade_id'] ?? null;
            abort_if($trade !== null && ! isset($trades[$trade]), 422, 'invalid_trade');
            $waiting = (bool) ($row['is_waiting'] ?? false);
            $fields = [
                'name' => $row['name'],
                'trade_id' => $waiting ? null : $trade,
                'duration_days' => $row['duration_days'],
                'offset_days' => $row['offset_days'] ?? 0,
                'lane' => $row['lane'] ?? 0,
                'is_waiting' => $waiting,
                'steps' => array_map(fn (array $step) => ['text' => $step['text'], 'done' => false], $row['steps'] ?? []),
                'position' => $position,
            ];
            $item = $existing->get($row['ref']);
            if ($item) {
                $item->update($fields);
            } else {
                $item = SequenceItem::create(['organization_id' => $sequence->organization_id, 'sequence_id' => $sequence->id, ...$fields]);
            }
            $ids[$row['ref']] = $item->id;
        }
        SequenceItem::query()->where('sequence_id', $sequence->id)->whereNotIn('id', array_values($ids))->delete();
        SequenceLink::query()->where('sequence_id', $sequence->id)->delete();
        $seen = [];
        foreach ($data['links'] ?? [] as $link) {
            $from = $ids[$link['predecessor']] ?? null;
            $to = $ids[$link['successor']] ?? null;
            abort_if($from === null || $to === null || $from === $to, 422, 'invalid_dependency');
            if (isset($seen[$from.'>'.$to])) {
                continue;
            }
            $seen[$from.'>'.$to] = true;
            SequenceLink::create(['organization_id' => $sequence->organization_id, 'sequence_id' => $sequence->id, 'predecessor_id' => $from, 'successor_id' => $to, 'type' => $link['type'] ?? 'FS', 'lag_days' => $link['lag_days'] ?? 0]);
        }
    }

    /**
     * Carries the sequence into every placement. Returns what was left alone and why.
     *
     * @return list<array{task_id: string, name: string, reason: string}>
     */
    private function propagate(Sequence $sequence, Request $request): array
    {
        $skipped = [];
        $items = $sequence->items->keyBy('id');
        $placed = Task::query()->where('organization_id', $sequence->organization_id)->where('sequence_id', $sequence->id)->get()->groupBy('schedule_id');
        foreach ($placed as $scheduleId => $tasks) {
            $schedule = Schedule::query()->with('project')->find($scheduleId);
            if ($schedule === null) {
                continue;
            }
            $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($sequence, $items, $tasks, &$skipped) {
                foreach ($tasks->groupBy('sequence_instance_id') as $instance => $group) {
                    $byItem = [];
                    foreach ($group as $task) {
                        $item = $items->get($task->sequence_item_id);
                        if ($task->progress_percent >= 100) {
                            $skipped[] = ['task_id' => $task->id, 'name' => $task->name, 'reason' => 'done'];
                            $byItem[$task->sequence_item_id] = $task->id;

                            continue;
                        }
                        if ($item === null) {
                            Dependency::query()->where('schedule_id', $schedule->id)
                                ->where(fn ($query) => $query->where('predecessor_id', $task->id)->orWhere('successor_id', $task->id))->delete();
                            $task->delete();

                            continue;
                        }
                        $manual = $task->sequence_overrides ?? [];
                        $changes = array_diff_key($item->only(self::SYNCED), array_flip($manual));
                        // Steps keep what is already ticked off.
                        if (isset($changes['steps'])) {
                            $done = collect($task->steps ?? [])->where('done', true)->pluck('text')->flip();
                            $changes['steps'] = array_map(fn (array $step) => ['text' => $step['text'], 'done' => isset($done[$step['text']])], $changes['steps']);
                        }
                        $task->fill($changes);
                        $differs = fn (string $field) => json_encode($item->{$field}) !== json_encode($task->{$field});
                        if (array_filter($manual, $differs) !== []) {
                            $skipped[] = ['task_id' => $task->id, 'name' => $task->name, 'reason' => 'manual'];
                        }
                        $task->save();
                        $byItem[$item->id] = $task->id;
                    }
                    $parentId = $group->first()->parent_id;
                    foreach ($items as $item) {
                        if (! isset($byItem[$item->id])) {
                            $byItem[$item->id] = Task::create([
                                'organization_id' => $schedule->organization_id,
                                'schedule_id' => $schedule->id,
                                'parent_id' => $parentId,
                                'kind' => TaskKind::Task,
                                'position' => $schedule->tasks()->where('parent_id', $parentId)->count(),
                                'start_date' => null,
                                'is_contractual' => false,
                                ...$item->only(self::SYNCED),
                                'sequence_id' => $sequence->id,
                                'sequence_item_id' => $item->id,
                                'sequence_instance_id' => $instance,
                            ])->id;
                        }
                    }
                    // The links inside a placement follow the sequence.
                    $own = array_values($byItem);
                    Dependency::query()->where('schedule_id', $schedule->id)->whereIn('predecessor_id', $own)->whereIn('successor_id', $own)->delete();
                    foreach ($sequence->links as $link) {
                        if (isset($byItem[$link->predecessor_id], $byItem[$link->successor_id])) {
                            Dependency::create([
                                'organization_id' => $schedule->organization_id,
                                'schedule_id' => $schedule->id,
                                'predecessor_id' => $byItem[$link->predecessor_id],
                                'successor_id' => $byItem[$link->successor_id],
                                'type' => $link->type,
                                'lag_days' => $link->lag_days,
                            ]);
                        }
                    }
                }
                $this->writer->rejectIfUnschedulable($schedule);

                return ['sequence.updated', ['sequence_id' => $sequence->id], null];
            });
        }

        return $skipped;
    }
}
