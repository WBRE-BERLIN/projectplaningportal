<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Dependency;
use App\Models\Schedule;
use App\Support\ProjectRights;
use App\Support\ScheduleCalculator;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class DependencyController extends Controller
{
    use ScopesToOrganization;

    public function __construct(private ScheduleChanges $changes, private ScheduleCalculator $calculator) {}

    public function store(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId, 'dependencies.edit');
        $data = $request->validate([
            'predecessor_id' => ['required', 'uuid'],
            'successor_id' => ['required', 'uuid', 'different:predecessor_id'],
            ...$this->rules('sometimes'),
        ]);
        $this->ownSuccessor($rights, $schedule, $data['successor_id'], $data['predecessor_id']);

        [$dependency, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($data) {
            // Both ends must be tasks or milestones of this schedule; groups cannot be linked yet.
            $ends = $schedule->tasks()->whereIn('id', [$data['predecessor_id'], $data['successor_id']])
                ->where('kind', '!=', TaskKind::Group)->count();
            abort_unless($ends === 2, 422, 'invalid_dependency');
            $exists = $schedule->dependencies()->where('predecessor_id', $data['predecessor_id'])->where('successor_id', $data['successor_id'])->exists();
            abort_if($exists, 422, 'dependency_exists');

            $dependency = Dependency::create([
                'organization_id' => $schedule->organization_id,
                'schedule_id' => $schedule->id,
                'predecessor_id' => $data['predecessor_id'],
                'successor_id' => $data['successor_id'],
                'type' => $data['type'] ?? 'FS',
                'lag_days' => $data['lag_days'] ?? 0,
            ]);
            $this->rejectIfUnschedulable($schedule);

            return ['dependency.created', $dependency->toApi(), $dependency];
        });

        return response()->json(['dependency' => $dependency->toApi(), 'version' => $version], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        [$dependency, $schedule] = $this->find($request, $id);
        $data = $request->validate($this->rules('sometimes'));

        [, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($dependency, $data) {
            $dependency->fill($data);
            $changed = $dependency->getDirty();
            $dependency->save();
            $this->rejectIfUnschedulable($schedule);

            return ['dependency.updated', ['id' => $dependency->id, 'changes' => $changed], null];
        });

        return response()->json(['dependency' => $dependency->toApi(), 'version' => $version]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        [$dependency, $schedule] = $this->find($request, $id);

        [, $version] = $this->changes->apply($schedule, $request->user(), function () use ($dependency) {
            $dependency->delete();

            return ['dependency.deleted', ['id' => $dependency->id], null];
        });

        return response()->json(['version' => $version]);
    }

    /** @return array<string, array<int, mixed>> */
    private function rules(string $presence): array
    {
        return [
            'type' => [$presence, Rule::in(Dependency::TYPES)],
            'lag_days' => [$presence, 'integer', 'min:-999', 'max:999'],
        ];
    }

    /** @return array{0: Dependency, 1: Schedule} */
    private function find(Request $request, string $id): array
    {
        $membership = $this->membership($request);
        $dependency = Dependency::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        [$schedule, $rights] = $this->scheduleFor($request, $dependency->schedule_id, 'dependencies.edit');
        $this->ownSuccessor($rights, $schedule, $dependency->successor_id, $dependency->predecessor_id);

        return [$dependency, $schedule];
    }

    /** A team's guest links into the team's own tasks only: what their task waits for, from entries they are shown. */
    private function ownSuccessor(ProjectRights $rights, Schedule $schedule, string $successorId, string $predecessorId): void
    {
        if (! $rights->ownOnly) {
            return;
        }
        $ends = $schedule->tasks()->whereIn('id', [$successorId, $predecessorId])->get()->keyBy('id');
        $successor = $ends->get($successorId);
        $predecessor = $ends->get($predecessorId);
        abort_if($successor === null || $predecessor === null || ! $rights->sees($predecessor), 422, 'invalid_dependency');
        abort_unless($rights->owns($successor), 403, 'not_allowed');
    }

    /** Runs inside the change's transaction, so a refused link is rolled back. */
    private function rejectIfUnschedulable(Schedule $schedule): void
    {
        $result = $this->calculator->calculate($schedule);
        if ($result['ok']) {
            return;
        }
        $codes = array_column($result['errors'], 'code');
        abort(422, in_array('cycle', $codes, true) ? 'dependency_cycle' : 'invalid_dependency');
    }
}
