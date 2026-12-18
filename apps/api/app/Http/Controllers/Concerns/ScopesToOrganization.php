<?php

namespace App\Http\Controllers\Concerns;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Project;
use App\Models\ProjectAccess;
use App\Models\Schedule;
use App\Models\Task;
use Illuminate\Http\Request;

/**
 * Lookups for planning data. Everything is found through the session's organization, so a record
 * of another organization is simply "not found". The same holds for external members and the
 * projects that are not shared with them.
 */
trait ScopesToOrganization
{
    protected function membership(Request $request): Membership
    {
        return $request->attributes->get('membership');
    }

    /** Projects, schedules, calendars, trades and sharing are planned by internal members only. */
    protected function requirePlanner(Request $request): Membership
    {
        $membership = $this->membership($request);
        abort_unless(! $membership->is_external && $membership->role->canPlan(), 403, 'planner_required');

        return $membership;
    }

    protected function requireEditor(Request $request): Membership
    {
        $membership = $this->membership($request);
        abort_unless($membership->role->canEditTasks(), 403, 'editor_required');

        return $membership;
    }

    /** The share that lets an external member see this project; null for none and for internal members. */
    protected function projectAccess(Membership $membership, string $projectId): ?ProjectAccess
    {
        if (! $membership->is_external) {
            return null;
        }

        return ProjectAccess::query()->where('organization_id', $membership->organization_id)
            ->where('membership_id', $membership->id)->where('project_id', $projectId)->first();
    }

    protected function findProject(Membership $membership, string $id): Project
    {
        $project = Project::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        abort_if($membership->is_external && $this->projectAccess($membership, $project->id) === null, 404);

        return $project;
    }

    /** A schedule of a deleted project is not reachable. */
    protected function findSchedule(Membership $membership, string $id): Schedule
    {
        $schedule = Schedule::query()->where('organization_id', $membership->organization_id)
            ->whereHas('project')->with('project')->findOrFail($id);
        abort_if($membership->is_external && $this->projectAccess($membership, $schedule->project_id) === null, 404);

        return $schedule;
    }

    /** @return array{0: Task, 1: Schedule} */
    protected function findTask(Membership $membership, string $id): array
    {
        $task = Task::query()->where('organization_id', $membership->organization_id)->findOrFail($id);

        return [$task, $this->findSchedule($membership, $task->schedule_id)];
    }

    /**
     * Whose progress a member may report in a project: "all" tasks, the tasks of one "trade", or
     * "none". Editors report on everything; an external member with the role "trade" reports on
     * the trade of their share, or on everything if the share names none.
     *
     * @return array{scope: 'all'|'trade'|'none', trade_id: ?string}
     */
    protected function progressScope(Membership $membership, string $projectId): array
    {
        if ($membership->role->canEditTasks()) {
            return ['scope' => 'all', 'trade_id' => null];
        }
        $access = $membership->role === Role::Trade ? $this->projectAccess($membership, $projectId) : null;
        if ($access === null) {
            return ['scope' => 'none', 'trade_id' => null];
        }

        return ['scope' => $access->trade_id === null ? 'all' : 'trade', 'trade_id' => $access->trade_id];
    }
}
