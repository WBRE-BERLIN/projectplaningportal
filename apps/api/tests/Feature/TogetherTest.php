<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Phase 2: working in the same schedule at the same time; duplicating a project. */
class TogetherTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    private User $editor;

    private string $project;

    private string $schedule;

    private string $rohbau;

    private string $dach;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
        $this->editor = $this->member(Role::Editor);

        $created = $this->actingAs($this->planner)->postJson('/api/projects', ['name' => 'Wohnhaus Nord', 'start_date' => '2027-03-01', 'holiday_region' => 'DE-BE'])->assertCreated();
        $this->project = $created->json('id');
        $this->schedule = $created->json('schedules.0.id');
        $group = $this->task(['kind' => 'group', 'name' => 'Erdgeschoss']);
        $this->rohbau = $this->task(['kind' => 'task', 'name' => 'Rohbau', 'duration_days' => 5, 'parent_id' => $group]);
        $this->dach = $this->task(['kind' => 'task', 'name' => 'Dach', 'duration_days' => 3]);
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

    public function test_clients_learn_what_changed_and_who_else_is_there(): void
    {
        $version = $this->getJson("/api/schedules/{$this->schedule}/live")->assertOk()
            ->assertJsonPath('viewers', [])->assertJsonPath('changes', [])->json('version');
        $this->assertSame(4, $version);

        // The editor opens the plan too and changes something.
        $this->actingAs($this->editor)->getJson("/api/schedules/{$this->schedule}/live")->assertOk()
            ->assertJsonPath('viewers.0.name', $this->planner->name);
        $this->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 4])->assertOk();

        $this->actingAs($this->planner)->getJson("/api/schedules/{$this->schedule}/live?since={$version}")->assertOk()
            ->assertJsonPath('version', $version + 1)
            ->assertJsonPath('viewers.0.name', $this->editor->name)
            ->assertJsonCount(1, 'changes')
            ->assertJsonPath('changes.0.type', 'task.updated')
            ->assertJsonPath('changes.0.by_me', false)
            ->assertJsonPath('changes.0.user_name', $this->editor->name);

        // Who stopped asking is gone after a few seconds.
        DB::table('schedule_presence')->where('user_id', $this->editor->id)->update(['seen_at' => now()->subMinute()]);
        $this->getJson("/api/schedules/{$this->schedule}/live")->assertJsonPath('viewers', []);
        $this->assertSame(2, DB::table('schedule_presence')->count());
    }

    public function test_live_data_stays_inside_the_organization_and_the_shared_projects(): void
    {
        $stranger = $this->member(Role::Admin, false, Organization::create(['name' => 'Bau Zwei']));
        $this->actingAs($stranger)->getJson("/api/schedules/{$this->schedule}/live")->assertNotFound();
        $outsider = $this->member(Role::Trade, true);
        $this->actingAs($outsider)->getJson("/api/schedules/{$this->schedule}/live")->assertNotFound();
        $this->assertSame(0, DB::table('schedule_presence')->count());
    }

    public function test_a_change_based_on_an_old_state_of_the_same_entry_is_refused(): void
    {
        $seen = $this->getJson("/api/schedules/{$this->schedule}")->json('version');
        $this->actingAs($this->editor)->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 4])->assertOk();

        // The planner still looks at the old state of "Dach".
        $this->actingAs($this->planner)->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 9], ['X-Takto-Base-Version' => (string) $seen])
            ->assertStatus(409)->assertJsonPath('message', 'conflict');
        $this->patchJson("/api/tasks/{$this->dach}/progress", ['progress_percent' => 50], ['X-Takto-Base-Version' => (string) $seen])->assertStatus(409);
        // Another entry is not affected, and neither is a change of one's own.
        $this->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 6], ['X-Takto-Base-Version' => (string) $seen])->assertOk();
        $this->patchJson("/api/tasks/{$this->rohbau}", ['duration_days' => 7], ['X-Takto-Base-Version' => (string) $seen])->assertOk();
        // After reloading, the change goes through.
        $now = $this->getJson("/api/schedules/{$this->schedule}")->json('version');
        $this->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 9], ['X-Takto-Base-Version' => (string) $now])->assertOk();
    }

    public function test_a_planner_duplicates_a_project_with_its_plan_but_without_what_happened(): void
    {
        $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'Betriebsferien', 'start_date' => '2027-08-02', 'end_date' => '2027-08-13'])->assertCreated();
        $this->patchJson("/api/tasks/{$this->rohbau}/progress", ['progress_percent' => 60])->assertOk();
        $this->postJson("/api/schedules/{$this->schedule}/baselines", ['name' => 'Stand'])->assertCreated();
        $original = $this->getJson("/api/schedules/{$this->schedule}")->json();

        $copy = $this->postJson("/api/projects/{$this->project}/duplicate", ['name' => 'Wohnhaus Süd', 'start_date' => '2027-06-07'])->assertCreated()
            ->assertJsonPath('name', 'Wohnhaus Süd')->assertJsonPath('start_date', '2027-06-07')
            ->assertJsonPath('holiday_region', 'DE-BE')->assertJsonPath('closures.0.name', 'Betriebsferien');
        $this->assertNotSame($this->project, $copy->json('id'));

        $plan = $this->getJson('/api/schedules/'.$copy->json('schedules.0.id'))->assertOk()->json();
        $this->assertSame(['Erdgeschoss', 'Rohbau', 'Dach'], array_column($plan['tasks'], 'name'));
        $this->assertSame([], array_intersect(array_column($plan['tasks'], 'id'), array_column($original['tasks'], 'id')));
        $byName = array_column($plan['tasks'], null, 'name');
        $this->assertSame($byName['Erdgeschoss']['id'], $byName['Rohbau']['parent_id']);
        $this->assertSame(0, $byName['Rohbau']['progress_percent']);
        $this->assertSame([$byName['Rohbau']['id'], $byName['Dach']['id']], [$plan['dependencies'][0]['predecessor_id'], $plan['dependencies'][0]['successor_id']]);
        $this->assertSame([], $plan['baselines']);
        // Calculated from the new start: Monday 2027-06-07, five working days.
        $this->assertSame('2027-06-11', $plan['computed']['tasks'][$byName['Rohbau']['id']]['early_finish']);

        // The original is untouched.
        $this->assertSame($original['tasks'], $this->getJson("/api/schedules/{$this->schedule}")->json('tasks'));
    }

    public function test_only_planners_of_the_organization_duplicate(): void
    {
        $this->actingAs($this->editor)->postJson("/api/projects/{$this->project}/duplicate", ['name' => 'x'])->assertForbidden();
        $stranger = $this->member(Role::Admin, false, Organization::create(['name' => 'Bau Zwei']));
        $this->actingAs($stranger)->postJson("/api/projects/{$this->project}/duplicate", ['name' => 'x'])->assertNotFound();
    }
}
