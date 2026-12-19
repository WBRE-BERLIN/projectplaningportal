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
    public function __construct(private ScheduleCalculator $calculator, private Notifier $notifier, private PlanState $states) {}

    /**
     * @template T
     *
     * @param  Closure(Schedule): array{0: string, 1: array<string, mixed>, 2: T}  $change
     *                                                                                      returns event type, event payload and the result
     * @param  bool  $movesDates  false for a change that cannot move a date (progress, a report, a
     *                            file): the plan is then not calculated to look for late contractual dates
     * @return array{0: T, 1: int} the result and the schedule's new version
     */
    public function apply(Schedule $schedule, ?User $user, Closure $change, bool $movesDates = true): array
    {
        $newlyLate = [];
        $done = DB::transaction(function () use ($schedule, $user, $change, $movesDates, &$newlyLate) {
            $locked = Schedule::query()->whereKey($schedule->id)->lockForUpdate()->firstOrFail();
            // The state before the first change of every quarter of an hour stays to go back to.
            $this->states->saveIfDue($locked, $user);
            $lateBefore = $movesDates ? $this->lateDeadlines($locked) : [];
            [$type, $payload, $result] = $change($locked);
            $newlyLate = $movesDates ? array_diff_key($this->lateDeadlines($locked), $lateBefore) : [];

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

        // Told only once the change is stored: a contractual date that this change made late.
        foreach ($newlyLate as $late) {
            $this->notifier->notify($this->notifier->planners($schedule->organization_id), $schedule->project, 'deadline.violated', [
                'task_id' => $late['id'], 'task_name' => $late['name'], 'days' => $late['days'],
            ]);
        }

        return $done;
    }

    /**
     * The contractual dates the plan currently misses, as the engine sees it.
     *
     * @return array<string, array{id: string, name: string, days: int}>
     */
    private function lateDeadlines(Schedule $schedule): array
    {
        $names = $schedule->tasks()->where('is_contractual', true)->whereNotNull('start_date')->pluck('name', 'id');
        if ($names->isEmpty()) {
            return [];
        }
        $result = $this->calculator->calculate($schedule);
        $late = [];
        foreach ($result['ok'] ? $result['tasks'] : [] as $task) {
            if (isset($names[$task['id']]) && ($task['deadlineOverrunDays'] ?? 0) > 0) {
                $late[$task['id']] = ['id' => $task['id'], 'name' => $names[$task['id']], 'days' => $task['deadlineOverrunDays']];
            }
        }

        return $late;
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
