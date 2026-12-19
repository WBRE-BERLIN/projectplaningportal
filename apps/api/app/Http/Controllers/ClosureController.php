<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\ProjectClosure;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Periods without work on a project. They belong to the project's work calendar. */
class ClosureController extends Controller
{
    use ScopesToOrganization;

    /** A closure of more than two years is a typing mistake, not a plan. */
    private const MAX_DAYS = 731;

    public function __construct(private ScheduleChanges $changes) {}

    public function store(Request $request, string $projectId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'start_date' => ['required', 'date_format:Y-m-d'],
            'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
            'kind' => ['sometimes', 'in:pause,info,work'],
        ]);
        $days = (strtotime($data['end_date'].' UTC') - strtotime($data['start_date'].' UTC')) / 86400 + 1;
        abort_if($days > self::MAX_DAYS, 422, 'closure_too_long');

        $closure = DB::transaction(function () use ($project, $membership, $data, $request) {
            $closure = $project->closures()->create($data + ['organization_id' => $membership->organization_id]);
            $this->changes->applyToProject($project, $request->user(), 'calendar.closure_added', $closure->toApi());

            return $closure;
        });

        return response()->json(['closure' => $closure->toApi()], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $closure = ProjectClosure::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $project = $this->findProject($membership, $closure->project_id);

        DB::transaction(function () use ($project, $closure, $request) {
            $closure->delete();
            $this->changes->applyToProject($project, $request->user(), 'calendar.closure_removed', $closure->toApi());
        });

        return response()->json(null, 204);
    }
}
