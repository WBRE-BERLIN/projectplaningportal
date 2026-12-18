<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Membership;
use App\Models\ProjectAccess;
use App\Models\Trade;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Sharing a project with external members (trades, subcontractors, clients). What a member may
 * do in a shared project follows from the role of their membership.
 */
class ProjectAccessController extends Controller
{
    use ScopesToOrganization;

    /** The organization's external members and whether this project is shared with each. */
    public function index(Request $request, string $projectId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        $shares = ProjectAccess::query()->where('project_id', $project->id)->get()->keyBy('membership_id');

        return response()->json([
            'members' => Membership::query()->where('organization_id', $membership->organization_id)->where('is_external', true)
                ->with('user')->get()->sortBy(fn (Membership $m) => $m->user->name)->values()
                ->map(fn (Membership $m) => [
                    'membership_id' => $m->id,
                    'name' => $m->user->name,
                    'email' => $m->user->email,
                    'role' => $m->role->value,
                    'has_access' => $shares->has($m->id),
                    'trade_id' => $shares->get($m->id)?->trade_id,
                ]),
        ]);
    }

    /** Shares the project with an external member, or changes the trade of the share. */
    public function update(Request $request, string $projectId, string $membershipId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        $target = Membership::query()->where('organization_id', $membership->organization_id)->findOrFail($membershipId);
        // Internal members see every project; a share would only mislead.
        abort_unless($target->is_external, 422, 'not_external');

        $data = $request->validate(['trade_id' => ['sometimes', 'nullable', 'uuid']]);
        $tradeId = $data['trade_id'] ?? null;
        abort_if($tradeId !== null && ! Trade::query()->where('organization_id', $membership->organization_id)->whereKey($tradeId)->exists(), 422, 'invalid_trade');

        $access = ProjectAccess::query()->updateOrCreate(
            ['project_id' => $project->id, 'membership_id' => $target->id],
            ['organization_id' => $membership->organization_id, 'trade_id' => $tradeId],
        );

        return response()->json(['membership_id' => $target->id, 'has_access' => true, 'trade_id' => $access->trade_id]);
    }

    public function destroy(Request $request, string $projectId, string $membershipId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        ProjectAccess::query()->where('organization_id', $membership->organization_id)
            ->where('project_id', $project->id)->where('membership_id', $membershipId)->delete();

        return response()->json(null, 204);
    }
}
