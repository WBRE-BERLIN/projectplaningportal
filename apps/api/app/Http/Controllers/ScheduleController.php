<?php

namespace App\Http\Controllers;

use App\Exports\ScheduleExportData;
use App\Exports\ScheduleGanttPdf;
use App\Exports\ScheduleXlsxExport;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Baseline;
use App\Models\Dependency;
use App\Models\Schedule;
use App\Models\Task;
use App\Support\BaselineComparison;
use App\Support\ProgressRollup;
use App\Support\ScheduleCalculator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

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

    public function show(Request $request, ScheduleCalculator $calculator, BaselineComparison $comparison, string $id): JsonResponse
    {
        $membership = $this->membership($request);
        $schedule = $this->findSchedule($membership, $id);
        $data = $request->validate(['baseline' => ['sometimes', 'uuid']]);
        $tasks = $schedule->tasks()->orderBy('position')->orderBy('id')->get();
        $dependencies = $schedule->dependencies()->orderBy('id')->get();
        $baselines = $schedule->baselines()->get();
        $baseline = isset($data['baseline']) ? $baselines->firstWhere('id', $data['baseline']) : $baselines->first();
        abort_if(isset($data['baseline']) && $baseline === null, 404);

        return response()->json([
            'id' => $schedule->id,
            'name' => $schedule->name,
            'variant_of' => $schedule->variant_of,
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
            'computed' => $computed = $calculator->present($calculator->calculate($schedule, $tasks, $dependencies)),
            // Progress of every entry; a group's follows from what is below it.
            'progress' => (object) ProgressRollup::of($tasks),
            'baselines' => $baselines->map(fn (Baseline $b) => $b->toApi())->values(),
            // The comparison with one baseline: the one asked for, else the newest.
            'baseline' => $baseline ? $comparison->compare($baseline, $computed, $schedule->project->calendar()) : null,
            // What this member may do here, so the client offers nothing the server would refuse.
            'access' => [
                'can_plan' => ! $membership->is_external && $membership->role->canPlan(),
                'can_edit' => $membership->role->canEditTasks(),
                'progress' => $this->progressScope($membership, $schedule->project_id),
            ],
        ]);
    }

    /** The schedule as a spreadsheet. Everyone who may read the schedule may export it. */
    public function exportXlsx(Request $request, ScheduleCalculator $calculator, ScheduleXlsxExport $export, string $id): BinaryFileResponse
    {
        $data = ScheduleExportData::for($this->findSchedule($this->membership($request), $id), $calculator);
        // Inside the app's own storage: shared hosting may not allow the system's temp folder.
        $path = $export->write($data, storage_path('app/private/exports'));

        return response()->download($path, $data->fileName().'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** The schedule as a Gantt chart in a PDF. */
    public function exportPdf(Request $request, ScheduleCalculator $calculator, ScheduleGanttPdf $export, string $id): Response
    {
        $format = $request->validate(['format' => ['sometimes', Rule::in(array_keys(ScheduleGanttPdf::FORMATS))]])['format'] ?? 'a3';
        $data = ScheduleExportData::for($this->findSchedule($this->membership($request), $id), $calculator);

        return response($export->render($data, $format), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="'.$data->fileName().'.pdf"',
        ]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $schedule = $this->findSchedule($this->requirePlanner($request), $id);
        $schedule->update($request->validate(['name' => ['required', 'string', 'max:255'], 'description' => ['sometimes', 'nullable', 'string', 'max:1000']]));

        return response()->json(['id' => $schedule->id, 'name' => $schedule->name]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $schedule = $this->findSchedule($this->requirePlanner($request), $id);
        $others = $schedule->variant_of !== null || Schedule::query()->where('project_id', $schedule->project_id)->whereNull('variant_of')->whereKeyNot($schedule->id)->exists();
        abort_unless($others, 422, 'last_schedule');
        $schedule->delete();

        return response()->json(null, 204);
    }
}
