<?php

namespace App\Support;

use App\Enums\Role;
use App\Mail\NotificationMail;
use App\Models\Membership;
use App\Models\Project;
use App\Models\ProjectAccess;
use App\Models\User;
use App\Models\UserNotification;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Tells members about things that happened in a project: in the app always, by e-mail unless
 * the member turned that off. A mail that cannot be sent never fails the request behind it.
 */
class Notifier
{
    /** @return Collection<int, User> the internal members who plan: admins and planners */
    public function planners(string $organizationId): Collection
    {
        return Membership::query()->where('organization_id', $organizationId)->where('is_external', false)
            ->whereIn('role', [Role::Admin, Role::Planner])->with('user')->get()->map->user->filter()->values();
    }

    /**
     * @return Collection<int, User> the external members with the role "trade" this project is shared
     *                               with for the given trade (or for every trade)
     */
    public function tradeMembers(Project $project, ?string $tradeId): Collection
    {
        if ($tradeId === null) {
            return collect();
        }
        $shares = ProjectAccess::query()->where('project_id', $project->id)
            ->where(fn ($query) => $query->whereNull('trade_id')->orWhere('trade_id', $tradeId))->pluck('membership_id');

        return Membership::query()->whereIn('id', $shares)->where('is_external', true)->where('role', Role::Trade)
            ->with('user')->get()->map->user->filter()->values();
    }

    /**
     * @param  iterable<int, User>  $users
     * @param  array<string, mixed>  $data  what the client needs to word the notification
     */
    public function notify(iterable $users, Project $project, string $type, array $data, ?User $except = null): void
    {
        $data += ['project_name' => $project->name];
        $seen = [];
        foreach ($users as $user) {
            if ($user->id === $except?->id || isset($seen[$user->id])) {
                continue;
            }
            $seen[$user->id] = true;
            UserNotification::create([
                'organization_id' => $project->organization_id,
                'user_id' => $user->id,
                'project_id' => $project->id,
                'type' => $type,
                'data' => $data,
                'created_at' => now(),
            ]);
            if ($user->notify_by_email) {
                $this->mail($user, $project, $type, $data);
            }
        }
    }

    /** @param  array<string, mixed>  $data */
    private function mail(User $user, Project $project, string $type, array $data): void
    {
        $key = 'mail.notification.'.str_replace('.', '_', $type);
        $values = array_map(fn ($value) => is_scalar($value) ? (string) $value : '', $data);
        if (($data['reason'] ?? null) !== null) {
            $values['reason'] = __('mail.notification.reasons.'.$data['reason']);
        }
        try {
            Mail::to($user->email)->send(new NotificationMail(
                __($key.'.subject', $values),
                __($key.(($data['reason'] ?? null) !== null ? '.body_reason' : '.body'), $values),
                url('/projekte/'.$project->id),
            ));
        } catch (Throwable $e) {
            report($e);
        }
    }
}
