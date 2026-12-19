<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Membership;
use App\Models\Project;
use App\Models\Schedule;
use App\Models\Task;
use App\Support\ProjectRights;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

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

    /** For what belongs to the organization (sequences): members who edit, never guests. */
    protected function requireEditor(Request $request): Membership
    {
        $membership = $this->membership($request);
        abort_unless(! $membership->is_external && $membership->role->canEditTasks(), 403, 'editor_required');

        return $membership;
    }

    /** What the member may do in a project. Asked once per request and project. */
    protected function rights(Membership $membership, string $projectId): ProjectRights
    {
        $known = request()->attributes->get('project_rights', []);
        $known[$membership->id.'|'.$projectId] ??= ProjectRights::for($membership, $projectId);
        request()->attributes->set('project_rights', $known);

        return $known[$membership->id.'|'.$projectId];
    }

    /** The projects a member gets: all of the organization's, for a guest those they have a place in. */
    protected function visibleProjects(Membership $membership): Builder
    {
        $query = Project::query()->where('organization_id', $membership->organization_id);
        if (! $membership->is_external) {
            return $query;
        }
        $places = fn (string $table) => DB::table($table)->where('organization_id', $membership->organization_id)->where('membership_id', $membership->id)->select('project_id');

        return $query->where(fn (Builder $q) => $q->whereIn('id', $places('project_participants'))->orWhereIn('id', $places('project_team_members')));
    }

    protected function findProject(Membership $membership, string $id): Project
    {
        $project = Project::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        abort_unless($this->rights($membership, $project->id)->visible, 404);

        return $project;
    }

    /** A schedule of a deleted project is not reachable. */
    protected function findSchedule(Membership $membership, string $id): Schedule
    {
        $schedule = Schedule::query()->where('organization_id', $membership->organization_id)
            ->whereHas('project')->with('project')->findOrFail($id);
        abort_unless($this->rights($membership, $schedule->project_id)->visible, 404);
        // A variant is a draft of the planners: guests work in the valid plan.
        abort_if($membership->is_external && $schedule->variant_of !== null, 404);

        return $schedule;
    }

    /** @return array{0: Task, 1: Schedule} */
    protected function findTask(Membership $membership, string $id): array
    {
        $task = Task::query()->where('organization_id', $membership->organization_id)->findOrFail($id);

        return [$task, $this->findSchedule($membership, $task->schedule_id)];
    }

    /**
     * A task for somebody who needs this right on it. A team's guest who is not shown the whole
     * plan does not learn that a foreign task exists.
     *
     * @return array{0: Task, 1: Schedule, 2: ProjectRights}
     */
    protected function taskFor(Request $request, string $id, ?string $right): array
    {
        [$task, $schedule] = $this->findTask($this->membership($request), $id);
        $rights = $this->rights($this->membership($request), $schedule->project_id);
        abort_unless($rights->sees($task), 404);
        $rights->require($right ?? ProjectRights::editRight($task->kind), $task);

        return [$task, $schedule, $rights];
    }

    /**
     * The entries whose reports, photos, files and steps the member may read: null for all of them.
     *
     * @return list<string>|null
     */
    protected function readableTaskIds(ProjectRights $rights, Schedule $schedule): ?array
    {
        if (! $rights->can('tasks.view')) {
            return [];
        }
        if (! $rights->ownOnly) {
            return null;
        }

        return $schedule->tasks()->get()->filter(fn (Task $task) => $rights->owns($task))->pluck('id')->all();
    }

    /** What hangs on an entry the member may not read is not there for them. */
    protected function mayRead(ProjectRights $rights, Schedule $schedule, string $taskId): void
    {
        $readable = $this->readableTaskIds($rights, $schedule);
        abort_if($readable !== null && ! in_array($taskId, $readable, true), 404);
    }

    /** @return array{0: Schedule, 1: ProjectRights} */
    protected function scheduleFor(Request $request, string $id, ?string $right = null): array
    {
        $schedule = $this->findSchedule($this->membership($request), $id);
        $rights = $this->rights($this->membership($request), $schedule->project_id);
        if ($right !== null) {
            $rights->require($right);
        }

        return [$schedule, $rights];
    }
}
