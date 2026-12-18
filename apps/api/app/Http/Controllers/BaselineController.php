<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Baseline;
use App\Models\Schedule;
use App\Models\Task;
use App\Support\ScheduleCalculator;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Baselines (Basispläne): frozen dates of a schedule to compare the current plan with. */
class BaselineController extends Controller
{
    use ScopesToOrganization;

    public function __construct(private ScheduleChanges $changes) {}

    /** Freezes the dates as the engine calculates them right now. */
    public function store(Request $request, ScheduleCalculator $calculator, string $scheduleId): JsonResponse
    {
        $schedule = $this->findSchedule($this->requirePlanner($request), $scheduleId);
        $data = $request->validate(['name' => ['required', 'string', 'max:120']]);

        [$baseline, $version] = $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($data, $calculator, $request) {
            $tasks = $schedule->tasks()->orderBy('position')->orderBy('id')->get();
            $result = $calculator->calculate($schedule->setRelation('project', $schedule->project()->firstOrFail()), $tasks);
            // A plan that cannot be calculated has no dates to freeze.
            abort_unless($result['ok'], 422, 'schedule_not_calculable');
            $dates = collect($result['tasks'])->keyBy('id');

            $baseline = Baseline::create([
                'organization_id' => $schedule->organization_id,
                'schedule_id' => $schedule->id,
                'name' => $data['name'],
                'project_finish' => $result['projectFinish'],
                'tasks' => $tasks->mapWithKeys(fn (Task $task) => [$task->id => [
                    'name' => $task->name,
                    'kind' => $task->kind->value,
                    'early_start' => $dates[$task->id]['earlyStart'] ?? null,
                    'early_finish' => $dates[$task->id]['earlyFinish'] ?? null,
                ]])->all(),
                'created_by' => $request->user()->id,
            ]);

            return ['baseline.created', ['id' => $baseline->id, 'name' => $baseline->name], $baseline];
        });

        return response()->json(['baseline' => $baseline->toApi(), 'version' => $version], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $baseline = Baseline::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $schedule = $this->findSchedule($membership, $baseline->schedule_id);

        $this->changes->apply($schedule, $request->user(), function () use ($baseline) {
            $baseline->delete();

            return ['baseline.deleted', ['id' => $baseline->id, 'name' => $baseline->name], null];
        });

        return response()->json(null, 204);
    }
}
