<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Membership;
use App\Models\Project;
use App\Models\Schedule;
use App\Models\Task;
use Illuminate\Http\Request;

/**
 * Lookups for planning data. Everything is found through the session's organization, so a record
 * of another organization is simply "not found".
 */
trait ScopesToOrganization
{
    protected function membership(Request $request): Membership
    {
        $membership = $request->attributes->get('membership');
        // Project-level sharing with externals (trades, subcontractors) comes in phase 2.
        // Until then they see no planning data at all.
        abort_if($membership->is_external, 403, 'project_access_denied');

        return $membership;
    }

    protected function requirePlanner(Request $request): Membership
    {
        $membership = $this->membership($request);
        abort_unless($membership->role->canPlan(), 403, 'planner_required');

        return $membership;
    }

    protected function requireEditor(Request $request): Membership
    {
        $membership = $this->membership($request);
        abort_unless($membership->role->canEditTasks(), 403, 'editor_required');

        return $membership;
    }

    protected function findProject(Membership $membership, string $id): Project
    {
        return Project::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
    }

    /** A schedule of a deleted project is not reachable. */
    protected function findSchedule(Membership $membership, string $id): Schedule
    {
        return Schedule::query()->where('organization_id', $membership->organization_id)
            ->whereHas('project')->with('project')->findOrFail($id);
    }

    /** @return array{0: Task, 1: Schedule} */
    protected function findTask(Membership $membership, string $id): array
    {
        $task = Task::query()->where('organization_id', $membership->organization_id)->findOrFail($id);

        return [$task, $this->findSchedule($membership, $task->schedule_id)];
    }
}
