<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\ScheduleEvent;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Phase 2: baselines with plan/actual comparison, progress, sharing projects with externals. */
class ControlTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    private string $project;

    private string $schedule;

    private string $rohbau;

    private string $dach;

    private string $abnahme;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);

        // Monday 2027-03-01, Monday to Friday, no holidays: Rohbau 5 days, Dach 3 days, then Abnahme.
        $created = $this->actingAs($this->planner)->postJson('/api/projects', ['name' => 'Wohnhaus Nord', 'start_date' => '2027-03-01'])->assertCreated();
        $this->project = $created->json('id');
        $this->schedule = $created->json('schedules.0.id');
        $this->rohbau = $this->task(['kind' => 'task', 'name' => 'Rohbau', 'duration_days' => 5]);
        $this->dach = $this->task(['kind' => 'task', 'name' => 'Dach', 'duration_days' => 3]);
        $this->abnahme = $this->task(['kind' => 'milestone', 'name' => 'Abnahme']);
        $this->link($this->rohbau, $this->dach);
        $this->link($this->dach, $this->abnahme);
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

    private function link(string $from, string $to): void
    {
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $from, 'successor_id' => $to])->assertCreated();
    }

    private function membershipOf(User $user): string
    {
        return Membership::query()->where('user_id', $user->id)->value('id');
    }

    public function test_a_baseline_freezes_the_dates_and_later_changes_show_as_variance(): void
    {
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()->assertJsonPath('baseline', null)->assertJsonPath('baselines', []);

        $baseline = $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'Vertragsstand'])->assertCreated()
            ->assertJsonPath('baseline.name', 'Vertragsstand')->assertJsonPath('baseline.project_finish', '2027-03-10')->json('baseline.id');

        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()
            ->assertJsonPath('baseline.id', $baseline)
            ->assertJsonPath('baseline.finish_variance_days', 0)
            ->assertJsonPath("baseline.tasks.{$this->dach}.finish_variance_days", 0);

        // Rohbau takes two working days longer: Fri 05.03. becomes Tue 09.03., everything after follows.
        $this->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 7])->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()
            ->assertJsonPath("computed.tasks.{$this->rohbau}.early_finish", '2027-03-09')
            ->assertJsonPath("baseline.tasks.{$this->rohbau}.early_finish", '2027-03-05')
            ->assertJsonPath("baseline.tasks.{$this->rohbau}.finish_variance_days", 2)
            ->assertJsonPath("baseline.tasks.{$this->abnahme}.finish_variance_days", 2)
            ->assertJsonPath('baseline.finish_variance_days', 2)
            ->assertJsonPath('baseline.project_finish', '2027-03-10')
            ->assertJsonPath('computed.project_finish', '2027-03-12');

        // Dach gets faster by three days: one day ahead of the baseline over all.
        $this->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 1])->assertOk();
        $this->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 6])->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")
            ->assertJsonPath("baseline.tasks.{$this->rohbau}.finish_variance_days", 1)
            ->assertJsonPath('baseline.finish_variance_days', -1);

        $this->assertSame('baseline.created', ScheduleEvent::query()->where('type', 'like', 'baseline.%')->value('type'));
    }

    public function test_the_newest_baseline_is_compared_unless_another_is_asked_for(): void
    {
        $first = $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'Stand 1'])->json('baseline.id');
        $this->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 6])->assertOk();
        $this->travel(1)->minutes();
        $second = $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'Stand 2'])->json('baseline.id');

        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('baseline.id', $second)
            ->assertJsonPath('baseline.finish_variance_days', 0)->assertJsonPath('baselines.*.name', ['Stand 2', 'Stand 1']);
        $this->getJson("/api/schedules/{$this->schedule}?baseline=$first")->assertJsonPath('baseline.id', $first)->assertJsonPath('baseline.finish_variance_days', 1);

        // A task added after the baseline has nothing to compare with; a deleted one stays in the baseline.
        $new = $this->task(['kind' => 'task', 'name' => 'Maler']);
        $this->deleteJson("/api/tasks/{$this->abnahme}")->assertOk();
        $shown = $this->getJson("/api/schedules/{$this->schedule}")->assertOk();
        $this->assertArrayNotHasKey($new, $shown->json('baseline.tasks'));
        $shown->assertJsonPath("baseline.tasks.{$this->abnahme}.finish_variance_days", null);

        $this->deleteJson("/api/baselines/$second")->assertNoContent();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('baseline.id', $first)->assertJsonCount(1, 'baselines');
        $this->getJson("/api/schedules/{$this->schedule}?baseline=$second")->assertNotFound();
    }

    public function test_only_planners_freeze_and_delete_baselines_within_their_organization(): void
    {
        $baseline = $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'Stand 1'])->json('baseline.id');
        $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => ''])->assertStatus(422);

        $this->actingAs($this->member(Role::Editor))->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'X'])->assertForbidden();
        $this->deleteJson("/api/baselines/$baseline")->assertForbidden();

        $this->actingAs($this->member(Role::Admin, org: Organization::create(['name' => 'Bau Zwei'])));
        $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'X'])->assertNotFound();
        $this->deleteJson("/api/baselines/$baseline")->assertNotFound();
    }

    public function test_progress_is_stored_per_task_and_rolled_up_into_groups_by_duration(): void
    {
        $group = $this->task(['kind' => 'group', 'name' => 'Bauabschnitt 1']);
        foreach ([$this->rohbau, $this->dach, $this->abnahme] as $position => $id) {
            $this->postJson("/api/tasks/$id/move", ['parent_id' => $group, 'position' => $position])->assertOk();
        }

        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 80])->assertOk()->assertJsonPath('task.progress_percent', 80);
        $this->patchJson("/api/tasks/{$this->abnahme}/progress", ['progress_percent' => 100])->assertOk();

        // (5 days × 80 % + 3 days × 0 %) / 8 days = 50 %; the milestone has no duration and no weight.
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()
            ->assertJsonPath("progress.{$this->rohbau}", 80)->assertJsonPath("progress.{$this->dach}", 0)
            ->assertJsonPath("progress.{$this->abnahme}", 100)->assertJsonPath("progress.$group", 50);

        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 101])->assertStatus(422);
        $this->patchJson("/api/tasks/{$this->abnahme}/progress", ['progress_percent' => 50])->assertStatus(422)->assertJsonPath('message', 'invalid_progress');
        $this->patchJson("/api/tasks/$group/progress", ['progress_percent' => 50])->assertStatus(422)->assertJsonPath('message', 'invalid_progress');
        $this->assertSame(['id' => $this->rohbau, 'from' => 0, 'to' => 80], ScheduleEvent::query()->where('type', 'task.progress')->orderBy('version')->first()->payload);

        // A group with nothing but milestones shows the share that is reached.
        $only = $this->task(['kind' => 'group', 'name' => 'Termine']);
        $open = $this->task(['kind' => 'milestone', 'name' => 'Übergabe']);
        $this->postJson("/api/tasks/$open/move", ['parent_id' => $only, 'position' => 0])->assertOk();
        $this->postJson("/api/tasks/{$this->abnahme}/move", ['parent_id' => $only, 'position' => 1])->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath("progress.$only", 50);

        $this->actingAs($this->member(Role::Viewer))->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 10])
            ->assertForbidden()->assertJsonPath('message', 'progress_not_allowed');
    }

    public function test_a_project_is_shared_with_external_members_one_by_one(): void
    {
        $viewer = $this->member(Role::Viewer, external: true);
        $other = $this->member(Role::Viewer, external: true);
        $second = $this->postJson('/api/projects', ['name' => 'Schule Süd', 'start_date' => '2027-03-01'])->json('id');

        $this->getJson("/api/projects/{$this->project}/access")->assertOk()->assertJsonCount(2, 'members')->assertJsonPath('members.0.has_access', false);
        $this->putJson("/api/projects/{$this->project}/access/{$this->membershipOf($viewer)}")->assertOk()->assertJsonPath('has_access', true);
        $this->putJson("/api/projects/{$this->project}/access/{$this->membershipOf($this->planner)}")->assertStatus(422)->assertJsonPath('message', 'not_external');

        $this->actingAs($viewer)->getJson('/api/projects')->assertOk()->assertJsonCount(1, 'projects')->assertJsonPath('projects.0.id', $this->project);
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()
            ->assertJsonPath('access', ['can_plan' => false, 'can_edit' => false, 'progress' => ['scope' => 'none', 'trade_id' => null]]);
        $this->get("/api/schedules/{$this->schedule}/export.pdf")->assertOk();
        $this->getJson("/api/projects/$second")->assertNotFound();
        $this->patchJson("/api/tasks/{$this->rohbau}", ['name' => 'X'])->assertForbidden();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 10])->assertForbidden();
        $this->getJson("/api/projects/{$this->project}/access")->assertForbidden();
        $this->putJson("/api/projects/{$this->project}/access/{$this->membershipOf($other)}")->assertForbidden();

        $this->actingAs($other)->getJson("/api/schedules/{$this->schedule}")->assertNotFound();

        $this->actingAs($this->planner)->deleteJson("/api/projects/{$this->project}/access/{$this->membershipOf($viewer)}")->assertNoContent();
        $this->actingAs($viewer)->getJson("/api/schedules/{$this->schedule}")->assertNotFound();
    }

    public function test_an_external_trade_reports_progress_on_its_own_tasks_only(): void
    {
        $roofing = $this->postJson('/api/trades', ['name' => 'Dach'])->json('trade.id');
        $this->patchJson("/api/tasks/{$this->dach}", ['trade_id' => $roofing])->assertOk();
        $roofer = $this->member(Role::Trade, external: true);

        $foreign = '01920000-0000-7000-8000-000000000000';
        $this->putJson("/api/projects/{$this->project}/access/{$this->membershipOf($roofer)}", ['trade_id' => $foreign])->assertStatus(422)->assertJsonPath('message', 'invalid_trade');
        $this->putJson("/api/projects/{$this->project}/access/{$this->membershipOf($roofer)}", ['trade_id' => $roofing])->assertOk()->assertJsonPath('trade_id', $roofing);

        $this->actingAs($roofer)->getJson("/api/schedules/{$this->schedule}")->assertOk()
            ->assertJsonPath('access.progress', ['scope' => 'trade', 'trade_id' => $roofing])->assertJsonPath('access.can_edit', false);
        $this->patchJson("/api/tasks/{$this->dach}/progress", ['progress_percent' => 40])->assertOk()->assertJsonPath('task.progress_percent', 40);
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 40])->assertForbidden()->assertJsonPath('message', 'progress_not_allowed');
        $this->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 9])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'X'])->assertForbidden();

        // Without a trade on the share, the member reports on every task of the project.
        $this->actingAs($this->planner)->putJson("/api/projects/{$this->project}/access/{$this->membershipOf($roofer)}", ['trade_id' => null])->assertOk();
        $this->actingAs($roofer)->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 40])->assertOk();

        // An internal member with the role "trade" reads only.
        $this->actingAs($this->member(Role::Trade))->patchJson("/api/tasks/{$this->dach}/progress", ['progress_percent' => 60])->assertForbidden();
    }

    public function test_an_external_editor_changes_tasks_in_shared_projects_but_plans_nothing(): void
    {
        $editor = $this->member(Role::Editor, external: true);
        $planner = $this->member(Role::Planner, external: true);
        foreach ([$editor, $planner] as $user) {
            $this->actingAs($this->planner)->putJson("/api/projects/{$this->project}/access/{$this->membershipOf($user)}")->assertOk();
        }

        $this->actingAs($editor)->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 6])->assertOk();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 30])->assertOk();

        $this->actingAs($planner)->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('access.can_plan', false)->assertJsonPath('access.can_edit', true);
        $this->patchJson("/api/projects/{$this->project}", ['name' => 'X'])->assertForbidden();
        $this->postJson('/api/projects', ['name' => 'X', 'start_date' => '2027-03-01'])->assertForbidden();
        $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'X'])->assertForbidden();
    }
}
