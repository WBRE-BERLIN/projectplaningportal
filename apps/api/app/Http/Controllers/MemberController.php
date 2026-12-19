<?php

namespace App\Http\Controllers;

use App\Enums\Role;
use App\Models\Invitation;
use App\Models\Membership;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class MemberController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $organization = $request->attributes->get('membership')->organization;

        return response()->json([
            'members' => $organization->memberships()->with('user')->get()
                ->sortBy(fn (Membership $m) => $m->user->name)->values()
                ->map(fn (Membership $m) => [
                    'id' => $m->id,
                    'name' => $m->user->name,
                    'email' => $m->user->email,
                    'role' => $m->role->value,
                    'is_external' => $m->is_external,
                    'sign_in' => array_values(array_filter([
                        $m->user->hasMicrosoft() ? 'microsoft' : null,
                        $m->user->hasPassword() ? 'password' : null,
                    ])),
                    'is_self' => $m->user_id === $request->user()->id,
                ]),
            'invitations' => $organization->invitations()->open()->orderBy('email')->get()
                ->map(fn (Invitation $i) => [
                    'id' => $i->id,
                    'email' => $i->email,
                    'role' => $i->role->value,
                    'is_external' => $i->is_external,
                    'expires_at' => $i->expires_at->toDateString(),
                ]),
        ]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'role' => ['required', Rule::enum(Role::class)],
            'is_external' => ['sometimes', 'boolean'],
        ]);

        $target = $this->find($request, $id);
        abort_if($target->role === Role::Admin && $data['role'] !== Role::Admin->value && $this->isLastAdmin($target), 422, 'last_admin');
        $target->update($data);

        return response()->json(null, 204);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $target = $this->find($request, $id);
        abort_if($target->role === Role::Admin && $this->isLastAdmin($target), 422, 'last_admin');
        // Somebody who comes back later starts without the places they had in projects.
        DB::table('project_participants')->where('membership_id', $target->id)->delete();
        DB::table('project_team_members')->where('membership_id', $target->id)->delete();
        $target->delete();

        return response()->json(null, 204);
    }

    /** Only memberships of the session's organization can be addressed. */
    private function find(Request $request, string $id): Membership
    {
        return $request->attributes->get('membership')->organization->memberships()->findOrFail($id);
    }

    private function isLastAdmin(Membership $membership): bool
    {
        return Membership::query()
            ->where('organization_id', $membership->organization_id)
            ->where('role', Role::Admin)
            ->count() <= 1;
    }
}
