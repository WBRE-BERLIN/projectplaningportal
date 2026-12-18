<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Schedule;
use App\Models\Task;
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

    public function show(Request $request, string $id): JsonResponse
    {
        $schedule = $this->findSchedule($this->membership($request), $id);

        return response()->json([
            'id' => $schedule->id,
            'name' => $schedule->name,
            'version' => $schedule->version,
            'project' => [
                'id' => $schedule->project->id,
                'name' => $schedule->project->name,
                'number' => $schedule->project->number,
                'start_date' => $schedule->project->start_date,
            ],
            'tasks' => $schedule->tasks()->orderBy('position')->orderBy('id')->get()->map(fn (Task $t) => $t->toApi()),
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
