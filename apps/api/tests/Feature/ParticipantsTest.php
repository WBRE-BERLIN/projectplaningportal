<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Invitation;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\User;
use App\Support\Invitations;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Guests in a project: its management and its teams, their levels, single rights and what a team is shown. */
class ParticipantsTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    private string $project;

    private string $schedule;

    private string $roofing;

    private string $shell;

    private string $rohbau;

    private string $dach;

    private string $group;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        Mail::fake();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
        $this->actingAs($this->planner);
        $this->shell = $this->postJson('/api/trades', ['name' => 'Rohbau'])->json('trade.id');
        $this->roofing = $this->postJson('/api/trades', ['name' => 'Dach'])->json('trade.id');
        $created = $this->postJson('/api/projects', ['name' => 'Wohnhaus Nord', 'start_date' => '2027-03-01'])->assertCreated();
        $this->project = $created->json('id');
        $this->schedule = $created->json('schedules.0.id');
        $this->group = $this->task(['kind' => 'group', 'name' => 'Haus A']);
        $this->rohbau = $this->task(['kind' => 'task', 'name' => 'Rohbau', 'duration_days' => 5, 'trade_id' => $this->shell, 'parent_id' => $this->group, 'steps' => [['text' => 'Schalen']]]);
        $this->dach = $this->task(['kind' => 'task', 'name' => 'Dach', 'duration_days' => 3, 'trade_id' => $this->roofing, 'parent_id' => $this->group]);
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $this->rohbau, 'successor_id' => $this->dach])->assertCreated();
    }

    private function member(Role $role, bool $external = false, ?Organization $org = null): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    /** @param  array<string, mixed>  $data */
    private function task(array $data): string
    {
        return $this->postJson("/api/schedules/{$this->schedule}/tasks", $data)->assertCreated()->json('task.id');
    }

    private function membershipOf(User $user): string
    {
        return Membership::query()->where('user_id', $user->id)->value('id');
    }

    /** @param  array<string, mixed>  $more */
    private function team(User $guest, string $level = 'basic', array $more = []): string
    {
        $id = collect($this->actingAs($this->planner)->postJson("/api/projects/{$this->project}/teams", ['name' => 'Dach GmbH', 'level' => $level])->assertCreated()->json('teams'))->firstWhere('name', 'Dach GmbH')['id'];
        $this->patchJson("/api/teams/$id", ['trade_ids' => [$this->roofing], 'member_ids' => [$this->membershipOf($guest)]] + $more)->assertOk();

        return $id;
    }

    public function test_a_guest_sees_no_project_until_placed_and_the_management_levels_differ(): void
    {
        $guest = $this->member(Role::Editor, external: true);
        $second = $this->postJson('/api/projects', ['name' => 'Schule Süd', 'start_date' => '2027-03-01'])->json('id');

        // The role of the membership gives a guest nothing.
        $this->actingAs($guest)->getJson('/api/projects')->assertOk()->assertJsonCount(0, 'projects');
        $this->getJson("/api/schedules/{$this->schedule}")->assertNotFound();
        $this->patchJson("/api/tasks/{$this->rohbau}", ['name' => 'X'])->assertNotFound();

        $manager = "/api/projects/{$this->project}/participants/managers/{$this->membershipOf($guest)}";
        $this->actingAs($this->planner)->putJson($manager, ['level' => 'viewer'])->assertOk()->assertJsonPath('managers.0.level', 'viewer');
        $this->putJson("/api/projects/{$this->project}/participants/managers/{$this->membershipOf($this->planner)}", ['level' => 'viewer'])->assertStatus(422)->assertJsonPath('message', 'not_external');

        $this->actingAs($guest)->getJson('/api/projects')->assertJsonCount(1, 'projects')->assertJsonPath('projects.0.id', $this->project);
        $this->getJson("/api/projects/$second")->assertNotFound();
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()->assertJsonPath('access.guest', true)->assertJsonPath('access.own_only', false)
            ->assertJsonPath('access.rights', ['tasks.view', 'export', 'compare']);
        $this->get("/api/schedules/{$this->schedule}/export.pdf")->assertOk();
        $this->patchJson("/api/tasks/{$this->rohbau}", ['name' => 'X'])->assertForbidden();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 10])->assertForbidden();
        $this->getJson("/api/projects/{$this->project}/participants")->assertForbidden();

        $this->actingAs($this->planner)->putJson($manager, ['level' => 'reporter'])->assertOk();
        $this->actingAs($guest)->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 10])->assertOk();
        $this->patchJson("/api/tasks/{$this->rohbau}", ['name' => 'X'])->assertForbidden();
        $this->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'X'])->assertForbidden();

        $this->actingAs($this->planner)->putJson($manager, ['level' => 'editor'])->assertOk();
        $this->actingAs($guest)->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 6])->assertOk();
        $this->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'X'])->assertCreated();
        // Planning the project stays with the organization's planners.
        $this->patchJson("/api/projects/{$this->project}", ['name' => 'X'])->assertForbidden();
        $this->postJson('/api/projects', ['name' => 'X', 'start_date' => '2027-03-01'])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'X'])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/variants", ['name' => 'X'])->assertForbidden();
        $this->postJson('/api/sequences', ['name' => 'X', 'items' => []])->assertForbidden();

        $this->actingAs($this->planner)->deleteJson("/api/projects/{$this->project}/participants/{$this->membershipOf($guest)}")->assertOk()->assertJsonCount(0, 'managers');
        $this->actingAs($guest)->getJson("/api/schedules/{$this->schedule}")->assertNotFound();
    }

    public function test_single_rights_are_switched_against_the_level(): void
    {
        $guest = $this->member(Role::Viewer, external: true);
        $manager = "/api/projects/{$this->project}/participants/managers/{$this->membershipOf($guest)}";
        $this->putJson($manager, ['level' => 'viewer', 'rights' => ['export' => false, 'tasks.report' => true, 'nonsense' => true]])->assertOk()
            ->assertJsonPath('managers.0.rights', ['tasks.view', 'tasks.report', 'compare']);

        $this->actingAs($guest)->get("/api/schedules/{$this->schedule}/export.pdf")->assertForbidden();
        $this->get("/api/schedules/{$this->schedule}/export.xlsx")->assertForbidden();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 10])->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('baselines', []);

        // Without the right to read details there are no reports and no files.
        $this->actingAs($this->planner)->post("/api/tasks/{$this->rohbau}/reports", ['text' => 'Läuft'])->assertCreated();
        $this->putJson($manager, ['level' => 'viewer', 'rights' => ['tasks.view' => false]])->assertOk();
        $this->actingAs($guest)->getJson("/api/schedules/{$this->schedule}/reports")->assertOk()->assertJsonCount(0, 'reports');
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()->assertJsonPath('tasks.1.steps', []);
    }

    public function test_a_basic_team_reports_on_its_own_tasks_and_reads_only_their_details(): void
    {
        $roofer = $this->member(Role::Viewer, external: true);
        $this->post("/api/tasks/{$this->rohbau}/reports", ['text' => 'Decke betoniert'])->assertCreated();
        $file = $this->post("/api/tasks/{$this->rohbau}/files", ['file' => UploadedFile::fake()->createWithContent('plan.pdf', "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF")])->assertCreated()->json('file.id');
        $this->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'Rohbau: Grat', 'trade_id' => $this->shell])->assertCreated();
        $ticket = $this->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'Dach: Ziegel', 'trade_id' => $this->roofing])->assertCreated()->json('ticket.id');
        $team = $this->team($roofer);

        $plan = $this->actingAs($roofer)->getJson("/api/schedules/{$this->schedule}")->assertOk()
            ->assertJsonPath('access.own_only', true)->assertJsonPath('access.team_id', $team)->assertJsonPath('access.trade_ids', [$this->roofing])
            ->assertJsonCount(3, 'tasks')->assertJsonCount(1, 'dependencies');
        // The whole plan is shown, the details of foreign tasks are not.
        $this->assertSame([], collect($plan->json('tasks'))->firstWhere('id', $this->rohbau)['steps']);
        $this->getJson("/api/schedules/{$this->schedule}/reports")->assertOk()->assertJsonCount(0, 'reports');
        $this->getJson("/api/schedules/{$this->schedule}/files")->assertOk()->assertJsonCount(0, 'files');
        $this->get("/api/task-files/$file")->assertNotFound();
        $this->actingAs($this->planner)->get("/api/task-files/$file")->assertOk();
        $this->actingAs($roofer);
        $this->getJson("/api/projects/{$this->project}/tickets")->assertOk()->assertJsonCount(1, 'tickets')->assertJsonPath('tickets.0.id', $ticket)
            ->assertJsonPath('access', ['can_edit' => false, 'can_set_status' => true]);
        $this->patchJson("/api/tickets/$ticket", ['status' => 'done'])->assertOk();
        $this->patchJson("/api/tickets/$ticket", ['title' => 'X'])->assertOk()->assertJsonPath('ticket.title', 'Dach: Ziegel');

        $this->patchJson("/api/tasks/{$this->dach}/progress", ['progress_percent' => 40])->assertOk();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 40])->assertForbidden()->assertJsonPath('message', 'progress_not_allowed');
        $this->post("/api/tasks/{$this->rohbau}/reports", ['text' => 'X'])->assertForbidden();
        // 100 % from a team is a notice for the planners, not the end of the task.
        $this->post("/api/tasks/{$this->dach}/reports", ['progress_percent' => 100])->assertCreated()->assertJsonPath('report.state', 'finished');
        $this->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 9])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/tasks", ['kind' => 'task', 'name' => 'X', 'trade_id' => $this->roofing])->assertForbidden();
        $this->getJson("/api/schedules/{$this->schedule}/versions")->assertForbidden();

        // A task given to another team by hand is no longer theirs, whatever its trade.
        $other = collect($this->actingAs($this->planner)->postJson("/api/projects/{$this->project}/teams", ['name' => 'Zimmerei', 'level' => 'basic'])->json('teams'))->firstWhere('name', 'Zimmerei')['id'];
        $this->patchJson("/api/tasks/{$this->dach}", ['team_id' => $other])->assertOk()->assertJsonPath('task.team_id', $other);
        $this->actingAs($roofer)->patchJson("/api/tasks/{$this->dach}/progress", ['progress_percent' => 50])->assertForbidden();
        $this->actingAs($this->planner)->patchJson("/api/tasks/{$this->rohbau}", ['team_id' => $team])->assertOk();
        $this->actingAs($roofer)->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 50])->assertOk();
        $this->actingAs($this->planner)->patchJson("/api/tasks/{$this->rohbau}", ['team_id' => '01920000-0000-7000-8000-000000000000'])->assertStatus(422)->assertJsonPath('message', 'invalid_team');
    }

    public function test_a_team_that_is_not_shown_the_whole_plan_gets_its_own_tasks_and_nothing_else(): void
    {
        $roofer = $this->member(Role::Viewer, external: true);
        $report = $this->post("/api/tasks/{$this->rohbau}/reports", ['text' => 'Decke', 'photos' => [UploadedFile::fake()->image('a.jpg')]])->assertCreated()->json('report');
        $this->team($roofer, 'basic', ['whole_plan' => false]);

        $plan = $this->actingAs($roofer)->getJson("/api/schedules/{$this->schedule}")->assertOk()->assertJsonPath('access.whole_plan', false);
        $this->assertEqualsCanonicalizing([$this->group, $this->dach], array_column($plan->json('tasks'), 'id'));
        $plan->assertJsonCount(0, 'dependencies')->assertJsonMissingPath("computed.tasks.{$this->rohbau}")->assertJsonPath("computed.tasks.{$this->dach}.early_start", '2027-03-08');
        $this->assertStringNotContainsString('Rohbau', (string) json_encode($plan->json('tasks')));

        $plan->assertJsonCount(1, 'teams');
        $this->getJson('/api/sequences')->assertForbidden();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 10])->assertNotFound();
        $this->post("/api/tasks/{$this->rohbau}/reports", ['text' => 'X'])->assertNotFound();
        $this->get("/api/report-photos/{$report['photos'][0]}")->assertNotFound();
        $this->deleteJson("/api/reports/{$report['id']}")->assertNotFound();
        $this->getJson("/api/schedules/{$this->schedule}/live?since=0")->assertOk()->assertJsonPath('viewers', []);
        $this->get("/api/schedules/{$this->schedule}/export.xlsx")->assertOk();
    }

    public function test_an_extended_team_plans_inside_its_trades(): void
    {
        $roofer = $this->member(Role::Viewer, external: true);
        $team = $this->team($roofer, 'extended');

        $this->actingAs($roofer)->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 4])->assertOk();
        $this->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 4])->assertForbidden();
        $this->patchJson("/api/tasks/{$this->dach}", ['trade_id' => $this->shell])->assertForbidden();
        $this->patchJson("/api/tasks/{$this->dach}", ['team_id' => null])->assertOk()->assertJsonPath('task.team_id', null);

        $own = $this->postJson("/api/schedules/{$this->schedule}/tasks", ['kind' => 'task', 'name' => 'Dachrinne', 'trade_id' => $this->roofing, 'parent_id' => $this->group])
            ->assertCreated()->assertJsonPath('task.team_id', $team)->json('task.id');
        $this->postJson("/api/schedules/{$this->schedule}/tasks", ['kind' => 'task', 'name' => 'X', 'trade_id' => $this->shell])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/tasks", ['kind' => 'group', 'name' => 'X'])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/tasks", ['kind' => 'milestone', 'name' => 'Abnahme', 'is_contractual' => true, 'start_date' => '2027-04-01'])->assertForbidden();

        // Links go into the team's own tasks only.
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $this->rohbau, 'successor_id' => $own])->assertCreated();
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $own, 'successor_id' => $this->rohbau])->assertForbidden();

        $many = "/api/schedules/{$this->schedule}/tasks/bulk";
        $this->postJson($many, ['tasks' => [['ref' => 'a', 'parent' => $this->group, 'kind' => 'task', 'name' => 'Blech', 'trade_id' => $this->roofing]]])->assertCreated();
        $this->postJson($many, ['tasks' => [['ref' => 'a', 'parent' => null, 'kind' => 'task', 'name' => 'X', 'trade_id' => $this->shell]]])->assertForbidden();
        $this->postJson($many, ['tasks' => [['ref' => 'a', 'parent' => null, 'kind' => 'group', 'name' => 'X']]])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/tasks/delete", ['ids' => [$this->rohbau]])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/tasks/delete", ['ids' => [$this->group]])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/tasks/delete", ['ids' => [$own]])->assertOk();
        $this->postJson("/api/schedules/{$this->schedule}/tasks/restore", ['ids' => [$own]])->assertOk();
        $this->deleteJson("/api/tasks/{$this->rohbau}")->assertForbidden();
        $this->postJson("/api/tasks/{$this->rohbau}/move", ['parent_id' => null, 'position' => 0])->assertForbidden();
    }

    public function test_teams_trades_and_members_are_kept_apart_and_planners_alone_manage_them(): void
    {
        $a = $this->member(Role::Viewer, external: true);
        $b = $this->member(Role::Viewer, external: true);
        $team = $this->team($a);
        $this->postJson("/api/projects/{$this->project}/teams", ['name' => 'Dach GmbH', 'level' => 'basic'])->assertStatus(422)->assertJsonPath('message', 'team_exists');
        $this->postJson("/api/projects/{$this->project}/teams", ['name' => 'X', 'level' => 'editor'])->assertStatus(422);
        $second = collect($this->postJson("/api/projects/{$this->project}/teams", ['name' => 'Zimmerei', 'level' => 'extended'])->assertCreated()->assertJsonCount(2, 'companies')->json('teams'))->firstWhere('name', 'Zimmerei')['id'];

        // A trade and a person belong to one team of a project.
        $this->patchJson("/api/teams/$second", ['trade_ids' => [$this->roofing], 'member_ids' => [$this->membershipOf($a), $this->membershipOf($b)]])->assertOk();
        $teams = collect($this->getJson("/api/projects/{$this->project}/participants")->assertOk()->json('teams'))->keyBy('id');
        $this->assertSame([], $teams[$team]['trade_ids']);
        $this->assertSame([], $teams[$team]['members']);
        $this->assertCount(2, $teams[$second]['members']);
        $this->patchJson("/api/teams/$second", ['member_ids' => [$this->membershipOf($this->planner)]])->assertStatus(422)->assertJsonPath('message', 'not_external');
        $this->patchJson("/api/teams/$second", ['trade_ids' => ['01920000-0000-7000-8000-000000000000']])->assertStatus(422)->assertJsonPath('message', 'invalid_trade');

        // Management and team exclude each other.
        $this->putJson("/api/projects/{$this->project}/participants/managers/{$this->membershipOf($a)}", ['level' => 'viewer'])->assertOk()->assertJsonCount(1, 'managers');
        $this->assertCount(1, collect($this->getJson("/api/projects/{$this->project}/participants")->json('teams'))->firstWhere('id', $second)['members']);

        foreach ([$this->member(Role::Editor), $b] as $user) {
            $this->actingAs($user)->getJson("/api/projects/{$this->project}/participants")->assertForbidden();
            $this->postJson("/api/projects/{$this->project}/teams", ['name' => 'Y', 'level' => 'basic'])->assertForbidden();
            $this->patchJson("/api/teams/$second", ['level' => 'extended'])->assertForbidden();
            $this->deleteJson("/api/teams/$second")->assertForbidden();
        }

        // Another organization reaches nothing of this.
        $foreign = Organization::create(['name' => 'Bau Zwei']);
        $this->actingAs($this->member(Role::Admin, org: $foreign))->patchJson("/api/teams/$second", ['level' => 'basic'])->assertNotFound();
        $this->getJson("/api/projects/{$this->project}/participants")->assertNotFound();

        $this->actingAs($this->planner)->patchJson("/api/tasks/{$this->dach}", ['team_id' => $second])->assertOk();
        $this->deleteJson("/api/teams/$second")->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('tasks.2.team_id', null);
        $this->actingAs($b)->getJson("/api/schedules/{$this->schedule}")->assertNotFound();
    }

    public function test_an_invitation_places_the_guest_in_the_project(): void
    {
        $roofer = $this->member(Role::Viewer, external: true);
        $team = $this->team($roofer);
        $invite = "/api/projects/{$this->project}/participants/invite";

        // A guest the organization already has is placed at once; a member needs no place.
        $known = $this->member(Role::Viewer, external: true);
        $this->postJson($invite, ['email' => $known->email, 'level' => 'reporter'])->assertOk()->assertJsonPath('invited', false)->assertJsonCount(1, 'managers');
        $this->postJson($invite, ['email' => $this->planner->email, 'team_id' => $team])->assertStatus(422)->assertJsonPath('message', 'is_member');
        $this->postJson($invite, ['email' => 'x@example.test'])->assertStatus(422);
        $this->postJson($invite, ['email' => 'x@example.test', 'team_id' => '01920000-0000-7000-8000-000000000000'])->assertStatus(422)->assertJsonPath('message', 'invalid_team');

        $this->postJson($invite, ['email' => 'Neu@Example.test', 'team_id' => $team])->assertCreated()->assertJsonPath('invited', true)
            ->assertJsonPath('invitations.0.email', 'neu@example.test')->assertJsonPath('invitations.0.team_id', $team);
        $invitation = Invitation::query()->where('email', 'neu@example.test')->firstOrFail();
        $this->assertTrue($invitation->is_external);

        $new = User::factory()->create(['email' => 'neu@example.test']);
        app(Invitations::class)->accept($invitation, $new);
        $this->actingAs($new)->getJson("/api/schedules/{$this->schedule}")->assertOk()->assertJsonPath('access.team_id', $team);
        $this->patchJson("/api/tasks/{$this->dach}/progress", ['progress_percent' => 20])->assertOk();

        // Removed from the organization, a guest loses every place; coming back starts empty.
        $this->actingAs($this->member(Role::Admin))->deleteJson('/api/members/'.$this->membershipOf($new))->assertNoContent();
        $again = app(Invitations::class)->invite($this->org, 'neu@example.test', Role::Viewer, true, $this->planner)[0];
        app(Invitations::class)->accept($again, $new);
        $this->actingAs($new)->getJson('/api/projects')->assertOk()->assertJsonCount(0, 'projects');
    }

    public function test_members_of_the_organization_keep_their_roles_and_guests_get_no_variants(): void
    {
        $this->actingAs($this->member(Role::Editor))->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 6])->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('access.guest', false)->assertJsonPath('access.can_plan', false);
        $this->actingAs($this->member(Role::Viewer))->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 7])->assertForbidden();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 10])->assertForbidden();

        $variant = $this->actingAs($this->planner)->postJson("/api/schedules/{$this->schedule}/variants", ['name' => 'Entwurf'])->assertCreated()->json('id');
        $guest = $this->member(Role::Viewer, external: true);
        $this->putJson("/api/projects/{$this->project}/participants/managers/{$this->membershipOf($guest)}", ['level' => 'editor'])->assertOk();
        $this->actingAs($guest)->getJson("/api/schedules/$variant")->assertNotFound();
        $this->getJson('/api/projects')->assertJsonCount(1, 'projects.0.schedules');
    }
}
