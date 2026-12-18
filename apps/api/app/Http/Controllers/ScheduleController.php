<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Dependency;
use App\Models\Schedule;
use App\Models\Task;
use App\Support\ScheduleCalculator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ScheduleController extends Controller
{
    use ScopesToOrganization;

    public function store(Request $request, string $projectId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        $data = $request->validate(['name' => ['required', 'string', 'max:255']]);

        $schedule = $project->schedules()->create($data + ['organization_id' => $membership->organization_id]);

        return response()->json(['id' => $schedule->id, 'name' => $schedule->name], 201);
    }

    public function show(Request $request, ScheduleCalculator $calculator, string $id): JsonResponse
    {
        $schedule = $this->findSchedule($this->membership($request), $id);
        $tasks = $schedule->tasks()->orderBy('position')->orderBy('id')->get();
        $dependencies = $schedule->dependencies()->orderBy('id')->get();

        return response()->json([
            'id' => $schedule->id,
            'name' => $schedule->name,
            'version' => $schedule->version,
            'project' => [
                'id' => $schedule->project->id,
                'name' => $schedule->project->name,
                'number' => $schedule->project->number,
                'start_date' => $schedule->project->start_date,
                ...$schedule->project->calendarToApi(),
            ],
            // The work calendar as the engine takes it, so the client can tell working days apart.
            'calendar' => $schedule->project->calendar(),
            'tasks' => $tasks->map(fn (Task $t) => $t->toApi()),
            'dependencies' => $dependencies->map(fn (Dependency $d) => $d->toApi()),
            // Dates, float and critical path as calculated by the engine. The server is authoritative.
            'computed' => $calculator->present($calculator->calculate($schedule, $tasks, $dependencies)),
        ]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $schedule = $this->findSchedule($this->requirePlanner($request), $id);
        $schedule->update($request->validate(['name' => ['required', 'string', 'max:255']]));

        return response()->json(['id' => $schedule->id, 'name' => $schedule->name]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $schedule = $this->findSchedule($this->requirePlanner($request), $id);
        $others = Schedule::query()->where('project_id', $schedule->project_id)->whereKeyNot($schedule->id)->exists();
        abort_unless($others, 422, 'last_schedule');
        $schedule->delete();

        return response()->json(null, 204);
    }
}
