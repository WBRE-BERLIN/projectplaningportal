<?php

namespace App\Support;

use App\Models\Project;
use App\Models\Schedule;
use App\Models\User;
use Closure;
use Illuminate\Support\Facades\DB;

/**
 * Every change to a schedule goes through here: it runs in a transaction that holds the schedule
 * row, raises the schedule's version by one and writes the matching entry of the change log.
 */
class ScheduleChanges
{
    /**
     * @template T
     *
     * @param  Closure(Schedule): array{0: string, 1: array<string, mixed>, 2: T}  $change
     *                                                                                      returns event type, event payload and the result
     * @return array{0: T, 1: int} the result and the schedule's new version
     */
    public function apply(Schedule $schedule, ?User $user, Closure $change): array
    {
        return DB::transaction(function () use ($schedule, $user, $change) {
            $locked = Schedule::query()->whereKey($schedule->id)->lockForUpdate()->firstOrFail();
            [$type, $payload, $result] = $change($locked);

            $locked->version++;
            $locked->save();
            $locked->events()->create([
                'organization_id' => $locked->organization_id,
                'version' => $locked->version,
                'user_id' => $user?->id,
                'type' => $type,
                'payload' => $payload,
                'created_at' => now(),
            ]);

            return [$result, $locked->version];
        });
    }

    /**
     * Notes a change that touches every schedule of a project (its start or its work calendar),
     * because the dates of all of them may move.
     *
     * @param  array<string, mixed>  $payload
     */
    public function applyToProject(Project $project, ?User $user, string $type, array $payload): void
    {
        foreach ($project->schedules()->get() as $schedule) {
            $this->apply($schedule, $user, fn () => [$type, $payload, null]);
        }
    }
}
