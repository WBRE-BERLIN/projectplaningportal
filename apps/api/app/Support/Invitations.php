<?php

namespace App\Support;

use App\Enums\Role;
use App\Mail\InvitationMail;
use App\Models\Invitation;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class Invitations
{
    /**
     * Create an invitation and e-mail the link. Earlier open invitations for the same
     * address in this organization are revoked so only one link is valid.
     *
     * @return array{0: Invitation, 1: string} the invitation and its accept URL
     */
    public function invite(Organization $organization, string $email, Role $role, bool $isExternal, ?User $invitedBy): array
    {
        $email = Str::lower(trim($email));
        $token = Str::random(64);

        $invitation = DB::transaction(function () use ($organization, $email, $role, $isExternal, $invitedBy, $token) {
            $organization->invitations()->open()->where('email', $email)->update(['revoked_at' => now()]);

            return $organization->invitations()->create([
                'email' => $email,
                'role' => $role,
                'is_external' => $isExternal,
                'token_hash' => Invitation::hashToken($token),
                'invited_by' => $invitedBy?->id,
                'expires_at' => now()->addDays(Invitation::VALID_DAYS),
            ]);
        });

        $url = url('/einladung/'.$token);
        Mail::to($email)->send(new InvitationMail($organization->name, $invitedBy?->name, $url, $invitation->expires_at));

        return [$invitation, $url];
    }

    /** Make the user a member as described by the invitation and mark it used. */
    public function accept(Invitation $invitation, User $user): Membership
    {
        return DB::transaction(function () use ($invitation, $user) {
            $membership = Membership::withTrashed()->firstOrNew([
                'organization_id' => $invitation->organization_id,
                'user_id' => $user->id,
            ]);
            $membership->fill(['role' => $invitation->role, 'is_external' => $invitation->is_external]);
            $membership->deleted_at = null;
            $membership->save();

            $invitation->update(['accepted_at' => now()]);

            return $membership;
        });
    }
}
