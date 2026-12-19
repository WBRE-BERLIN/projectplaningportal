<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Support\ExampleProject;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Creates the example project (a block of flats with well over a hundred tasks) to try the plan with. */
class ExampleProjectController extends Controller
{
    use ScopesToOrganization;

    public function store(Request $request, ExampleProject $example): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $data = $request->validate(['start_date' => ['sometimes', 'date_format:Y-m-d']]);
        $project = $example->create($membership, $request->user(), $data['start_date'] ?? null)->load('schedules');

        // The same shape ProjectController returns for a project.
        return response()->json(['project' => [
            'id' => $project->id,
            'name' => $project->name,
            'number' => $project->number,
            'start_date' => $project->start_date,
            ...$project->calendarToApi(),
            'schedules' => $project->schedules->map(fn ($s) => ['id' => $s->id, 'name' => $s->name, 'variant_of' => $s->variant_of, 'description' => $s->description])->values(),
        ]], 201);
    }
}
