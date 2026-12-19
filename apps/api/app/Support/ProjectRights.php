<?php

namespace App\Support;

use App\Enums\Role;
use App\Enums\TaskKind;
use App\Models\Membership;
use App\Models\ProjectParticipant;
use App\Models\ProjectTeam;
use App\Models\Task;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * What one member may do in one project. Members of the organization get it from their role and
 * act on the whole project. Guests (external members) get it from their place in the project:
 * in its management (a level, the whole project) or in a team (a level, the team's own tasks).
 * Single rights can be switched on or off against the level. Planning the project itself
 * (calendar, baselines, variants, participants) stays with the organization's planners.
 */
final class ProjectRights
{
    /** Every right that can be switched, in the order the client shows them. */
    public const ALL = [
        'tasks.view', 'tasks.report', 'files.add', 'tasks.create', 'tasks.edit', 'milestones.edit', 'milestones.report',
        'dependencies.edit', 'sequences.use', 'tickets.report', 'tickets.manage', 'versions', 'export', 'compare',
    ];

    private const READ = ['tasks.view', 'export', 'compare'];

    private const REPORT = [...self::READ, 'tasks.report', 'files.add', 'tickets.report'];

    /** The rights of each level before single switches. */
    public const LEVELS = [
        'management' => ['editor' => self::ALL, 'reporter' => self::REPORT, 'viewer' => self::READ],
        'team' => [
            'basic' => self::REPORT,
            'extended' => [...self::REPORT, 'tasks.create', 'tasks.edit', 'milestones.edit', 'milestones.report', 'dependencies.edit'],
        ],
    ];

    /**
     * @param  list<string>  $granted
     * @param  list<string>  $tradeIds  the trades of the member's team
     */
    private function __construct(
        public readonly bool $visible,
        private readonly array $granted = [],
        public readonly bool $ownOnly = false,
        public readonly ?string $teamId = null,
        public readonly array $tradeIds = [],
        public readonly bool $wholePlan = true,
        public readonly bool $guest = false,
    ) {}

    public static function for(Membership $membership, string $projectId): self
    {
        if (! $membership->is_external) {
            return new self(true, $membership->role->canEditTasks() ? self::ALL : self::READ);
        }
        $where = ['organization_id' => $membership->organization_id, 'project_id' => $projectId, 'membership_id' => $membership->id];
        $manager = ProjectParticipant::query()->where($where)->first();
        if ($manager !== null) {
            return new self(true, self::resolve('management', $manager->level, $manager->rights), guest: true);
        }
        $teamId = DB::table('project_team_members')->where($where)->value('team_id');
        $team = $teamId === null ? null : ProjectTeam::query()->find($teamId);
        if ($team === null) {
            return new self(false, guest: true);
        }

        return new self(
            true, self::resolve('team', $team->level, $team->rights), true, $team->id,
            DB::table('project_team_trades')->where('team_id', $team->id)->pluck('trade_id')->all(), $team->whole_plan, true,
        );
    }

    /**
     * @param  array<string, bool>|null  $switches
     * @return list<string>
     */
    public static function resolve(string $kind, string $level, ?array $switches): array
    {
        $granted = array_fill_keys(self::LEVELS[$kind][$level] ?? [], true);
        foreach ($switches ?? [] as $right => $on) {
            if (in_array($right, self::ALL, true)) {
                $granted[$right] = (bool) $on;
            }
        }

        return array_values(array_filter(self::ALL, fn (string $right) => $granted[$right] ?? false));
    }

    public function can(string $right): bool
    {
        return $this->visible && in_array($right, $this->granted, true);
    }

    /** A team's guest owns the tasks given to the team, and the tasks of the team's trades that are given to no team. */
    public function owns(Task $task): bool
    {
        if (! $this->ownOnly) {
            return true;
        }

        return $task->team_id !== null ? $task->team_id === $this->teamId : ($task->trade_id !== null && in_array($task->trade_id, $this->tradeIds, true));
    }

    /** May the member do this to this entry? Without an entry: anywhere at all. */
    public function allows(string $right, ?Task $task = null): bool
    {
        return $this->can($right) && ($task === null || $this->owns($task));
    }

    public function require(string $right, ?Task $task = null): void
    {
        abort_unless($this->allows($right, $task), 403, 'not_allowed');
    }

    /** For work on the plan as a whole (several entries at once, saved states): not for a team's guest. */
    public function requireWhole(string $right): void
    {
        abort_unless($this->can($right) && ! $this->ownOnly, 403, 'not_allowed');
    }

    /** Changing an entry is one right for tasks and groups and another for milestones. */
    public static function editRight(TaskKind|string $kind): string
    {
        return ($kind instanceof TaskKind ? $kind : TaskKind::from($kind)) === TaskKind::Milestone ? 'milestones.edit' : 'tasks.edit';
    }

    public static function reportRight(Task $task): string
    {
        return $task->kind === TaskKind::Milestone ? 'milestones.report' : 'tasks.report';
    }

    /** Does the member get this entry at all? Only a team that is not shown the whole plan is kept from entries. */
    public function sees(Task $task): bool
    {
        return $this->wholePlan || $this->owns($task);
    }

    /**
     * The entries the member gets of a plan: all of it, or the own ones with the groups above them.
     *
     * @param  Collection<int, Task>  $tasks
     * @return Collection<int, Task>
     */
    public function shown(Collection $tasks): Collection
    {
        if ($this->wholePlan) {
            return $tasks;
        }
        $byId = $tasks->keyBy('id');
        $keep = [];
        foreach ($tasks as $task) {
            if ($task->kind === TaskKind::Group || ! $this->owns($task)) {
                continue;
            }
            for ($at = $task; $at !== null && ! isset($keep[$at->id]); $at = $at->parent_id === null ? null : $byId->get($at->parent_id)) {
                $keep[$at->id] = true;
            }
        }

        return $tasks->filter(fn (Task $task) => isset($keep[$task->id]))->values();
    }

    /** May the member read what is attached to this entry (reports, photos, files, steps)? */
    public function reads(Task $task): bool
    {
        return $this->can('tasks.view') && $this->owns($task);
    }

    /** Whether a report of 100 % by this member closes the task, or is a "finished" report somebody confirms. */
    public function confirms(): bool
    {
        return ! $this->ownOnly && $this->can('tasks.edit');
    }

    /** @return array<string, mixed> for the client, so it offers nothing the server would refuse */
    public function toApi(Membership $membership): array
    {
        return [
            'can_plan' => ! $membership->is_external && $membership->role->canPlan(),
            'guest' => $this->guest,
            'rights' => $this->granted,
            'own_only' => $this->ownOnly,
            'team_id' => $this->teamId,
            'trade_ids' => $this->tradeIds,
            'whole_plan' => $this->wholePlan,
        ];
    }

    /** A member of the organization who is not a guest and plans. */
    public static function plans(Membership $membership): bool
    {
        return ! $membership->is_external && in_array($membership->role, [Role::Admin, Role::Planner], true);
    }
}
