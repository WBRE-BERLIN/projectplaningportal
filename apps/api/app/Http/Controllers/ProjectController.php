<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Project;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ProjectController extends Controller
{
    use ScopesToOrganization;

    public function index(Request $request): JsonResponse
    {
        $membership = $this->membership($request);

        return response()->json([
            'projects' => Project::query()->where('organization_id', $membership->organization_id)
                ->with('schedules')->orderBy('name')->get()->map($this->present(...)),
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
        $project->update($this->validated($request, required: false));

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

        return $request->validate([
            'name' => [$presence, 'string', 'max:255'],
            'number' => ['sometimes', 'nullable', 'string', 'max:50'],
            'start_date' => [$presence, 'date_format:Y-m-d'],
        ]);
    }

    /** @return array<string, mixed> */
    private function present(Project $project): array
    {
        return [
            'id' => $project->id,
            'name' => $project->name,
            'number' => $project->number,
            'start_date' => $project->start_date,
            'schedules' => $project->schedules->map(fn ($s) => ['id' => $s->id, 'name' => $s->name])->values(),
        ];
    }
}
