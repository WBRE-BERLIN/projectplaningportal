<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Project;
use App\Models\ProjectAccess;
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
            'projects' => Project::query()->where('organization_id', $membership->organization_id)
                // External members see the projects shared with them.
                ->when($membership->is_external, fn ($query) => $query->whereIn('id', ProjectAccess::query()->where('membership_id', $membership->id)->select('project_id')))
                ->with(['schedules', 'closures'])->orderBy('name')->get()->map($this->present(...)),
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

        return response()->json($this->present($this->findProject($membership, $id)->load('schedules')));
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
            'schedules' => $project->schedules->map(fn ($s) => ['id' => $s->id, 'name' => $s->name])->values(),
        ];
    }
}
