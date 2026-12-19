<?php

namespace App\Support;

use App\Enums\Role;
use App\Mail\InvitationMail;
use App\Models\Invitation;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\Project;
use App\Models\ProjectParticipant;
use App\Models\ProjectTeam;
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
    /** @param  array<string, string>|null  $placement  where a guest goes in a project on accepting */
    public function invite(Organization $organization, string $email, Role $role, bool $isExternal, ?User $invitedBy, ?array $placement = null): array
    {
        $email = Str::lower(trim($email));
        $token = Str::random(64);

        $invitation = DB::transaction(function () use ($organization, $email, $role, $isExternal, $invitedBy, $token, $placement) {
            $organization->invitations()->open()->where('email', $email)->update(['revoked_at' => now()]);

            return $organization->invitations()->create([
                'email' => $email,
                'role' => $role,
                'is_external' => $isExternal,
                'placement' => $isExternal ? $placement : null,
                'token_hash' => Invitation::hashToken($token),
                'invited_by' => $invitedBy?->id,
                'expires_at' => now()->addDays(Invitation::VALID_DAYS),
            ]);
        });

        $url = url('/einladung/'.$token);
        Mail::to($email)->send(new InvitationMail($organization->name, $invitedBy?->name, $url, $invitation->expires_at));

        return [$invitation, $url];
    }

    /**
     * Gives a guest their place in a project: in a team, or in the management at a level. A place
     * that is gone meanwhile (project or team deleted) is skipped.
     *
     * @param  array<string, string>  $placement
     */
    public function place(Membership $guest, array $placement): void
    {
        $project = Project::query()->where('organization_id', $guest->organization_id)->find($placement['project_id'] ?? '');
        if ($project === null || ! $guest->is_external) {
            return;
        }
        $where = ['project_id' => $project->id, 'membership_id' => $guest->id];
        DB::transaction(function () use ($guest, $placement, $project, $where) {
            if (isset($placement['team_id'])) {
                if (! ProjectTeam::query()->where('project_id', $project->id)->whereKey($placement['team_id'])->exists()) {
                    return;
                }
                ProjectParticipant::query()->where($where)->delete();
                DB::table('project_team_members')->where($where)->delete();
                DB::table('project_team_members')->insert($where + ['id' => (string) Str::uuid7(), 'organization_id' => $guest->organization_id, 'team_id' => $placement['team_id']]);

                return;
            }
            if (isset(ProjectRights::LEVELS['management'][$placement['level'] ?? ''])) {
                DB::table('project_team_members')->where($where)->delete();
                ProjectParticipant::query()->updateOrCreate($where, ['organization_id' => $guest->organization_id, 'level' => $placement['level']]);
            }
        });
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
            if ($membership->is_external && $invitation->placement !== null) {
                $this->place($membership, $invitation->placement);
            }

            $invitation->update(['accepted_at' => now()]);

            return $membership;
        });
    }
}
