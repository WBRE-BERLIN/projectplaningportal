<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Exports\ScheduleExportData;
use App\Exports\ScheduleGanttPdf;
use App\Exports\ScheduleXlsxExport;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Baseline;
use App\Models\Dependency;
use App\Models\ProjectTeam;
use App\Models\Schedule;
use App\Models\Task;
use App\Support\BaselineComparison;
use App\Support\ProgressRollup;
use App\Support\ScheduleCalculator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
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
        [$schedule, $rights] = $this->scheduleFor($request, $id);
        $data = $request->validate(['baseline' => ['sometimes', 'uuid']]);
        $tasks = $schedule->tasks()->orderBy('position')->orderBy('id')->get();
        $dependencies = $schedule->dependencies()->orderBy('id')->get();
        // The engine always calculates the whole plan; a team that is not shown all of it gets its part of the result.
        $computed = $calculator->present($calculator->calculate($schedule, $tasks, $dependencies));
        $shown = $rights->shown($tasks);
        if ($shown->count() !== $tasks->count()) {
            $ids = $shown->pluck('id')->flip();
            $dependencies = $dependencies->filter(fn (Dependency $d) => $ids->has($d->predecessor_id) && $ids->has($d->successor_id))->values();
            $computed['tasks'] = (object) array_intersect_key((array) $computed['tasks'], $ids->all());
        }
        $tasks = $shown;
        $baselines = $rights->can('compare') && $rights->wholePlan ? $schedule->baselines()->get() : collect();
        $baseline = isset($data['baseline']) ? $baselines->firstWhere('id', $data['baseline']) : $baselines->first();
        abort_if(isset($data['baseline']) && $baseline === null, 404);

        $tradesOf = DB::table('project_team_trades')->where('project_id', $schedule->project_id)->get(['team_id', 'trade_id'])->groupBy('team_id');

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
            // Steps and crew size are details: for the entries the member may read.
            'tasks' => $tasks->map(fn (Task $t) => $rights->reads($t) || $t->kind === TaskKind::Group ? $t->toApi() : ['steps' => [], 'workers' => null] + $t->toApi()),
            'dependencies' => $dependencies->map(fn (Dependency $d) => $d->toApi()),
            // Dates, float and critical path as calculated by the engine. The server is authoritative.
            'computed' => $computed,
            // Progress of every entry; a group's follows from what is below it.
            'progress' => (object) ProgressRollup::of($tasks),
            'baselines' => $baselines->map(fn (Baseline $b) => $b->toApi())->values(),
            // The comparison with one baseline: the one asked for, else the newest.
            'baseline' => $baseline ? $comparison->compare($baseline, $computed, $schedule->project->calendar()) : null,
            // What this member may do here, so the client offers nothing the server would refuse.
            'access' => $rights->toApi($membership),
            // The teams of the project, to show and choose who has a task.
            'teams' => ProjectTeam::query()->where('project_id', $schedule->project_id)->when(! $rights->wholePlan, fn ($query) => $query->whereKey($rights->teamId))->orderBy('name')->get()
                ->map(fn (ProjectTeam $team) => ['id' => $team->id, 'name' => $team->name, 'trade_ids' => $tradesOf->get($team->id, collect())->pluck('trade_id')->values()]),
        ]);
    }

    /** The schedule as a spreadsheet. Everyone who may read the schedule may export it. */
    public function exportXlsx(Request $request, ScheduleCalculator $calculator, ScheduleXlsxExport $export, string $id): BinaryFileResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $id, 'export');
        $data = ScheduleExportData::for($schedule, $calculator, $rights);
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
        [$schedule, $rights] = $this->scheduleFor($request, $id, 'export');
        $data = ScheduleExportData::for($schedule, $calculator, $rights);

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
