<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Dependency;
use App\Models\Project;
use App\Models\Task;
use App\Scheduling\Holidays;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ProjectController extends Controller
{
    use ScopesToOrganization;

    public function __construct(private ScheduleChanges $changes) {}

    public function index(Request $request): JsonResponse
    {
        $membership = $this->membership($request);

        return response()->json([
            'projects' => $this->visibleProjects($membership)
                ->with(['schedules' => fn ($query) => $query->when($membership->is_external, fn ($q) => $q->whereNull('variant_of')), 'closures'])->orderBy('name')->get()->map($this->present(...)),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $data = $this->validated($request, required: true);

        $project = DB::transaction(function () use ($membership, $data) {
            $project = Project::create($data + ['organization_id' => $membership->organization_id]);
            // A project is never without a schedule; further variants can be added later.
            $project->schedules()->create(['organization_id' => $membership->organization_id, 'name' => __('planning.default_schedule')]);

            return $project;
        });

        return response()->json($this->present($project->load('schedules')), 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $membership = $this->membership($request);

        $project = $this->findProject($membership, $id);

        // With what the member may do here, so the client offers the right views before a plan is loaded.
        return response()->json(['access' => $this->rights($membership, $project->id)->toApi($membership)] + $this->present($project->load(['schedules' => fn ($query) => $query->when($membership->is_external, fn ($q) => $q->whereNull('variant_of'))])));
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $id);
        $project->fill($this->validated($request, required: false));
        // Start and calendar move the dates of every schedule, so the change goes into their logs.
        $moved = array_intersect_key($project->getDirty(), ['start_date' => true, 'holiday_region' => true, 'working_weekdays' => true]);
        DB::transaction(function () use ($project, $request, $moved) {
            $project->save();
            if ($moved !== []) {
                $this->changes->applyToProject($project, $request->user(), 'calendar.changed', $moved);
            }
        });

        return response()->json($this->present($project->load('schedules')));
    }

    /**
     * A new project with the same calendar, schedules, tasks and links. What happened in the
     * original stays there: progress, baselines, reports, tickets and shares are not copied.
     */
    public function duplicate(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $source = $this->findProject($membership, $id);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'start_date' => ['sometimes', 'date_format:Y-m-d'],
        ]);

        $copy = DB::transaction(function () use ($source, $data) {
            $copy = Project::create([
                ...$source->only(['organization_id', 'number', 'holiday_region', 'working_weekdays']),
                'name' => $data['name'],
                'start_date' => $data['start_date'] ?? $source->start_date,
            ]);
            foreach ($source->closures()->get() as $closure) {
                $copy->closures()->create($closure->only(['organization_id', 'name', 'start_date', 'end_date', 'kind']));
            }
            foreach ($source->schedules()->whereNull('variant_of')->orderBy('created_at')->orderBy('id')->get() as $schedule) {
                $new = $copy->schedules()->create($schedule->only(['organization_id', 'name']));
                $ids = [];
                // Parents first, so every copy can point at the copy of its group.
                $pending = $schedule->tasks()->orderBy('position')->orderBy('id')->get()->all();
                while ($pending !== []) {
                    $later = [];
                    foreach ($pending as $task) {
                        if ($task->parent_id !== null && ! isset($ids[$task->parent_id])) {
                            $later[] = $task;

                            continue;
                        }
                        $ids[$task->id] = Task::create([
                            ...$task->only(['organization_id', 'kind', 'name', 'position', 'start_date', 'duration_days', 'is_contractual', 'is_waiting', 'trade_id', 'color', 'is_end', 'workers', 'steps']),
                            'schedule_id' => $new->id,
                            'parent_id' => $task->parent_id === null ? null : $ids[$task->parent_id],
                        ])->id;
                    }
                    // Nothing placed in a whole pass: entries whose group is gone. Leave them out.
                    if (count($later) === count($pending)) {
                        break;
                    }
                    $pending = $later;
                }
                foreach ($schedule->dependencies()->get() as $dependency) {
                    if (isset($ids[$dependency->predecessor_id], $ids[$dependency->successor_id])) {
                        Dependency::create([
                            ...$dependency->only(['organization_id', 'type', 'lag_days']),
                            'schedule_id' => $new->id,
                            'predecessor_id' => $ids[$dependency->predecessor_id],
                            'successor_id' => $ids[$dependency->successor_id],
                        ]);
                    }
                }
            }

            return $copy;
        });

        return response()->json($this->present($copy->load('schedules')), 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $this->findProject($membership, $id)->delete();

        return response()->json(null, 204);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, bool $required): array
    {
        $presence = $required ? 'required' : 'sometimes';

        $data = $request->validate([
            'name' => [$presence, 'string', 'max:255'],
            'number' => ['sometimes', 'nullable', 'string', 'max:50'],
            'start_date' => [$presence, 'date_format:Y-m-d'],
            // Null: no public holidays.
            'holiday_region' => ['sometimes', 'nullable', Rule::in(Holidays::REGIONS)],
            'working_weekdays' => ['sometimes', 'array', 'min:1'],
            'working_weekdays.*' => ['integer', 'between:1,7', 'distinct'],
        ]);
        if (isset($data['working_weekdays'])) {
            sort($data['working_weekdays']);
            $data['working_weekdays'] = implode('', $data['working_weekdays']);
        }

        return $data;
    }

    /** @return array<string, mixed> */
    private function present(Project $project): array
    {
        return [
            'id' => $project->id,
            'name' => $project->name,
            'number' => $project->number,
            'start_date' => $project->start_date,
            ...$project->calendarToApi(),
            'schedules' => $project->schedules->map(fn ($s) => ['id' => $s->id, 'name' => $s->name, 'variant_of' => $s->variant_of, 'description' => $s->description])->values(),
        ];
    }
}
