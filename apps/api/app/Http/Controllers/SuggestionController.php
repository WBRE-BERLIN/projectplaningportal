<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Organization;
use App\Models\TaskSuggestion;
use App\Support\FollowUps;
use App\Support\TaskNames;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Suggestions for the next task: the organization's list, and what to offer after a given task. */
class SuggestionController extends Controller
{
    use ScopesToOrganization;

    public function index(Request $request): JsonResponse
    {
        $membership = $this->requireEditor($request);

        return response()->json([
            'suggestions' => FollowUps::all($membership->organization_id),
            'learned_at' => Organization::query()->whereKey($membership->organization_id)->value('suggestions_learned_at'),
        ]);
    }

    /** What usually follows a task with this name. */
    public function next(Request $request): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $data = $request->validate(['name' => ['required', 'string', 'max:255']]);

        return response()->json(['suggestions' => FollowUps::after($membership->organization_id, $data['name'])]);
    }

    /** Counts again what follows what in the organization's plans. */
    public function learn(Request $request): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $learned = FollowUps::learn($membership->organization_id);

        return response()->json(['learned' => $learned, 'suggestions' => FollowUps::all($membership->organization_id)]);
    }

    /** An own entry. For a pair of names that has one already, that one is changed. */
    public function store(Request $request): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $data = $this->validated($request, $membership->organization_id);
        $keys = ['after_key' => TaskNames::key($data['after_name']), 'name_key' => TaskNames::key($data['name'])];
        abort_if($keys['after_key'] === '' || $keys['name_key'] === '', 422, 'name_required');

        $row = TaskSuggestion::query()->where('organization_id', $membership->organization_id)->where('source', 'own')->where($keys)->first();
        if ($row === null) {
            $row = TaskSuggestion::create($data + $keys + ['organization_id' => $membership->organization_id, 'source' => 'own']);
        } else {
            $row->update($data);
        }

        return response()->json(['suggestion' => FollowUps::shape($row->refresh())], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $row = TaskSuggestion::query()->where('organization_id', $membership->organization_id)->where('source', 'own')->findOrFail($id);
        $data = $this->validated($request, $membership->organization_id);
        $keys = ['after_key' => TaskNames::key($data['after_name']), 'name_key' => TaskNames::key($data['name'])];
        abort_if($keys['after_key'] === '' || $keys['name_key'] === '', 422, 'name_required');
        $row->update($data + $keys);

        return response()->json(['suggestion' => FollowUps::shape($row->refresh())]);
    }

    /** Removes an own entry; a learned or standard one for the same names shows again. */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        TaskSuggestion::query()->where('organization_id', $membership->organization_id)->where('source', 'own')->findOrFail($id)->delete();

        return response()->json(['ok' => true]);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, string $organizationId): array
    {
        $data = $request->validate([
            'after_name' => ['required', 'string', 'max:255'],
            'name' => ['required', 'string', 'max:255'],
            'trade_id' => ['sometimes', 'nullable', 'uuid', Rule::exists('trades', 'id')->where('organization_id', $organizationId)->whereNull('deleted_at')],
            'link_type' => ['sometimes', 'in:FS,SS,FF,SF'],
            'lag_days' => ['sometimes', 'integer', 'between:-999,999'],
            'duration_days' => ['sometimes', 'integer', 'between:1,9999'],
            'is_waiting' => ['sometimes', 'boolean'],
            'hidden' => ['sometimes', 'boolean'],
        ]);
        $data['after_name'] = TaskNames::tidy($data['after_name']);
        $data['name'] = TaskNames::tidy($data['name']);
        if ($data['is_waiting'] ?? false) {
            $data['trade_id'] = null;
        }

        return $data;
    }
}
