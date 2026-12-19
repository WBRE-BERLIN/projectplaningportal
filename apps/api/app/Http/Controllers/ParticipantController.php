<?php

namespace App\Http\Controllers;

use App\Enums\Role;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Company;
use App\Models\Invitation;
use App\Models\Membership;
use App\Models\Project;
use App\Models\ProjectParticipant;
use App\Models\ProjectTeam;
use App\Models\Trade;
use App\Support\Invitations;
use App\Support\ProjectRights;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Who takes part in a project besides the organization's own members: guests in its management
 * (they see the whole project) and teams (firms working in their trades). Planners decide this.
 */
class ParticipantController extends Controller
{
    use ScopesToOrganization;

    public function index(Request $request, string $projectId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);

        return response()->json($this->present($project));
    }

    /** Puts a guest into the project's management, or changes level and single rights. */
    public function putManager(Request $request, string $projectId, string $membershipId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        $guest = $this->guest($project, $membershipId);
        $data = $request->validate(['level' => ['required', Rule::in(array_keys(ProjectRights::LEVELS['management']))], ...$this->switchRules()]);

        DB::transaction(function () use ($project, $guest, $data) {
            // A person is in the management or in a team, not both.
            DB::table('project_team_members')->where('project_id', $project->id)->where('membership_id', $guest->id)->delete();
            ProjectParticipant::query()->updateOrCreate(
                ['project_id' => $project->id, 'membership_id' => $guest->id],
                ['organization_id' => $project->organization_id, 'level' => $data['level'], 'rights' => $this->switches('management', $data)],
            );
        });

        return response()->json($this->present($project));
    }

    /** Takes a guest out of the project: out of its management and out of its teams. */
    public function removeGuest(Request $request, string $projectId, string $membershipId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        ProjectParticipant::query()->where('project_id', $project->id)->where('membership_id', $membershipId)->delete();
        DB::table('project_team_members')->where('project_id', $project->id)->where('membership_id', $membershipId)->delete();

        return response()->json($this->present($project));
    }

    public function storeTeam(Request $request, string $projectId): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'company_id' => ['sometimes', 'nullable', 'uuid'],
            'level' => ['required', Rule::in(array_keys(ProjectRights::LEVELS['team']))],
            'whole_plan' => ['sometimes', 'boolean'],
        ]);
        $name = trim($data['name']);
        abort_if(ProjectTeam::query()->where('project_id', $project->id)->where('name', $name)->exists(), 422, 'team_exists');
        // A team stands for a firm of the organization's list; a new name becomes a firm.
        $company = isset($data['company_id'])
            ? Company::query()->where('organization_id', $project->organization_id)->findOrFail($data['company_id'])
            : Company::query()->firstOrCreate(['organization_id' => $project->organization_id, 'name' => $name]);
        ProjectTeam::create([
            'organization_id' => $project->organization_id, 'project_id' => $project->id, 'company_id' => $company->id,
            'name' => $name, 'level' => $data['level'], 'whole_plan' => $data['whole_plan'] ?? true,
        ]);

        return response()->json($this->present($project), 201);
    }

    /** Name, level, single rights, what the team is shown, its trades and its members: whatever is sent. */
    public function updateTeam(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $team = ProjectTeam::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $project = $this->findProject($membership, $team->project_id);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:255'],
            'level' => ['sometimes', Rule::in(array_keys(ProjectRights::LEVELS['team']))],
            'whole_plan' => ['sometimes', 'boolean'],
            ...$this->switchRules(),
            'trade_ids' => ['sometimes', 'array', 'max:200'],
            'trade_ids.*' => ['uuid', 'distinct'],
            'member_ids' => ['sometimes', 'array', 'max:500'],
            'member_ids.*' => ['uuid', 'distinct'],
        ]);

        DB::transaction(function () use ($team, $project, $data) {
            $team->fill(array_intersect_key($data, ['name' => true, 'level' => true, 'whole_plan' => true]));
            if (array_key_exists('rights', $data)) {
                $team->rights = $this->switches('team', $data + ['level' => $team->level]);
            }
            $team->save();
            $row = ['organization_id' => $project->organization_id, 'project_id' => $project->id, 'team_id' => $team->id];
            if (isset($data['trade_ids'])) {
                $known = Trade::query()->where('organization_id', $project->organization_id)->whereIn('id', $data['trade_ids'])->count();
                abort_unless($known === count($data['trade_ids']), 422, 'invalid_trade');
                // A trade given to this team leaves the team that had it.
                DB::table('project_team_trades')->where('project_id', $project->id)
                    ->where(fn ($query) => $query->where('team_id', $team->id)->orWhereIn('trade_id', $data['trade_ids']))->delete();
                DB::table('project_team_trades')->insert(array_map(fn (string $trade) => $row + ['id' => (string) Str::uuid7(), 'trade_id' => $trade], $data['trade_ids']));
            }
            if (isset($data['member_ids'])) {
                foreach ($data['member_ids'] as $memberId) {
                    $this->guest($project, $memberId);
                }
                DB::table('project_team_members')->where('project_id', $project->id)
                    ->where(fn ($query) => $query->where('team_id', $team->id)->orWhereIn('membership_id', $data['member_ids']))->delete();
                ProjectParticipant::query()->where('project_id', $project->id)->whereIn('membership_id', $data['member_ids'])->delete();
                DB::table('project_team_members')->insert(array_map(fn (string $member) => $row + ['id' => (string) Str::uuid7(), 'membership_id' => $member], $data['member_ids']));
            }
        });

        return response()->json($this->present($project));
    }

    /** Removes a team. Its tasks stay; those given to it by hand fall back to the team of their trade. */
    public function destroyTeam(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $team = ProjectTeam::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $project = $this->findProject($membership, $team->project_id);
        $team->delete();

        return response()->json($this->present($project));
    }

    /**
     * Brings somebody into the project by e-mail: a guest of the organization is placed at once,
     * anybody else gets an invitation that places them when they accept.
     */
    public function invite(Request $request, string $projectId, Invitations $invitations): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $project = $this->findProject($membership, $projectId);
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'team_id' => ['required_without:level', 'nullable', 'uuid'],
            'level' => ['required_without:team_id', 'nullable', Rule::in(array_keys(ProjectRights::LEVELS['management']))],
        ]);
        $teamId = $data['team_id'] ?? null;
        abort_if($teamId !== null && ! ProjectTeam::query()->where('project_id', $project->id)->whereKey($teamId)->exists(), 422, 'invalid_team');
        $placement = ['project_id' => $project->id] + ($teamId !== null ? ['team_id' => $teamId] : ['level' => $data['level']]);

        $email = Str::lower(trim($data['email']));
        $existing = Membership::query()->where('organization_id', $project->organization_id)
            ->whereHas('user', fn ($query) => $query->where('email', $email))->first();
        // The organization's own members see every project already.
        abort_if($existing !== null && ! $existing->is_external, 422, 'is_member');
        if ($existing !== null) {
            $invitations->place($existing, $placement);

            return response()->json($this->present($project) + ['invited' => false]);
        }
        $invitations->invite($membership->organization, $email, Role::Viewer, true, $request->user(), $placement);

        return response()->json($this->present($project) + ['invited' => true], 201);
    }

    private function guest(Project $project, string $membershipId): Membership
    {
        $guest = Membership::query()->where('organization_id', $project->organization_id)->findOrFail($membershipId);
        abort_unless($guest->is_external, 422, 'not_external');

        return $guest;
    }

    /** @return array<string, array<int, mixed>> */
    private function switchRules(): array
    {
        return ['rights' => ['sometimes', 'nullable', 'array'], 'rights.*' => ['boolean']];
    }

    /**
     * Keeps the switches that differ from the level, so a later change of the level's defaults carries over.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, bool>|null
     */
    private function switches(string $kind, array $data): ?array
    {
        $default = array_flip(ProjectRights::LEVELS[$kind][$data['level']]);
        $kept = [];
        foreach ($data['rights'] ?? [] as $right => $on) {
            if (in_array($right, ProjectRights::ALL, true) && (bool) $on !== isset($default[$right])) {
                $kept[$right] = (bool) $on;
            }
        }

        return $kept === [] ? null : $kept;
    }

    /** @return array<string, mixed> */
    private function present(Project $project): array
    {
        $guests = Membership::query()->where('organization_id', $project->organization_id)->where('is_external', true)->with('user')->get()
            ->filter(fn (Membership $m) => $m->user !== null)->sortBy(fn (Membership $m) => Str::lower($m->user->name))->values();
        $person = fn (Membership $m) => ['membership_id' => $m->id, 'name' => $m->user->name, 'email' => $m->user->email];
        $byId = $guests->keyBy('id');
        $managers = ProjectParticipant::query()->where('project_id', $project->id)->get();
        $teams = ProjectTeam::query()->where('project_id', $project->id)->orderBy('name')->get();
        $trades = DB::table('project_team_trades')->where('project_id', $project->id)->get()->groupBy('team_id');
        $members = DB::table('project_team_members')->where('project_id', $project->id)->get()->groupBy('team_id');
        $open = Invitation::query()->where('organization_id', $project->organization_id)->open()->orderBy('email')->get()
            ->filter(fn (Invitation $i) => ($i->placement['project_id'] ?? null) === $project->id);

        return [
            'rights' => ProjectRights::ALL,
            'levels' => ProjectRights::LEVELS,
            'managers' => $managers->filter(fn (ProjectParticipant $p) => $byId->has($p->membership_id))
                ->map(fn (ProjectParticipant $p) => $person($byId[$p->membership_id]) + ['level' => $p->level, 'rights' => ProjectRights::resolve('management', $p->level, $p->rights)])
                ->sortBy(fn (array $row) => Str::lower($row['name']))->values(),
            'teams' => $teams->map(fn (ProjectTeam $team) => [
                'id' => $team->id,
                'name' => $team->name,
                'company_id' => $team->company_id,
                'level' => $team->level,
                'whole_plan' => $team->whole_plan,
                'rights' => ProjectRights::resolve('team', $team->level, $team->rights),
                'trade_ids' => $trades->get($team->id, collect())->pluck('trade_id')->values(),
                'members' => $members->get($team->id, collect())->filter(fn ($row) => $byId->has($row->membership_id))->map(fn ($row) => $person($byId[$row->membership_id]))->values(),
            ]),
            // Every guest of the organization, to pick from.
            'guests' => $guests->map($person),
            'companies' => Company::query()->where('organization_id', $project->organization_id)->orderBy('name')->get(['id', 'name']),
            'invitations' => $open->map(fn (Invitation $i) => [
                'id' => $i->id, 'email' => $i->email, 'team_id' => $i->placement['team_id'] ?? null, 'level' => $i->placement['level'] ?? null,
                'expires_at' => $i->expires_at->toDateString(),
            ])->values(),
        ];
    }
}
