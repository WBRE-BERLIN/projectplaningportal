<?php

namespace App\Support;

use App\Models\Membership;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;

/**
 * Which organization a session works in. All tenant data access goes through the
 * membership resolved here; the organization id is never taken from request input.
 */
class OrganizationContext
{
    public const SESSION_KEY = 'organization_id';

    public const AUTH_METHOD_KEY = 'auth_method';

    /** @return Collection<int, Membership> */
    public function memberships(User $user): Collection
    {
        return $user->memberships()->with('organization')->get()
            ->filter(fn (Membership $m) => $m->organization !== null)
            ->sortBy(fn (Membership $m) => $m->organization->name)
            ->values();
    }

    /** An organization that forbids password login can only be entered after a Microsoft sign-in. */
    public function isSelectable(Membership $membership, ?string $authMethod): bool
    {
        return $membership->organization->allow_password_login || $authMethod === 'microsoft';
    }

    public function current(Request $request): ?Membership
    {
        $user = $request->user();
        if ($user === null) {
            return null;
        }

        $authMethod = $request->session()->get(self::AUTH_METHOD_KEY);
        $selectable = $this->memberships($user)->filter(fn (Membership $m) => $this->isSelectable($m, $authMethod));
        $current = $selectable->firstWhere('organization_id', $request->session()->get(self::SESSION_KEY))
            ?? $selectable->first();

        if ($current !== null) {
            $request->session()->put(self::SESSION_KEY, $current->organization_id);
        }

        return $current;
    }

    /** @return array<string, mixed> */
    public function sessionPayload(Request $request): array
    {
        $user = $request->user();
        $authMethod = $request->session()->get(self::AUTH_METHOD_KEY);
        $current = $this->current($request);

        return [
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'has_password' => $user->hasPassword(),
                'has_microsoft' => $user->hasMicrosoft(),
                'notify_by_email' => (bool) ($user->notify_by_email ?? true),
            ],
            'auth_method' => $authMethod,
            'current_organization_id' => $current?->organization_id,
            'organizations' => $this->memberships($user)->map(fn (Membership $m) => [
                'id' => $m->organization_id,
                'name' => $m->organization->name,
                'role' => $m->role->value,
                'is_external' => $m->is_external,
                'selectable' => $this->isSelectable($m, $authMethod),
            ])->all(),
        ];
    }
}
