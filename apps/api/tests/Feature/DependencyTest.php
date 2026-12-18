<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Dependency;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\ScheduleEvent;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DependencyTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private string $schedule;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->actingAs($this->member(Role::Planner));
        // 2027-03-01 is a Monday.
        $this->schedule = $this->postJson('/api/projects', ['name' => 'Wohnhaus Nord', 'start_date' => '2027-03-01'])->assertCreated()->json('schedules.0.id');
    }

    private function member(Role $role, ?Organization $org = null): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role]);

        return $user;
    }

    /** @param  array<string, mixed>  $data */
    private function task(string $name, array $data = [], ?string $schedule = null): string
    {
        return $this->postJson('/api/schedules/'.($schedule ?? $this->schedule).'/tasks', $data + ['kind' => 'task', 'name' => $name])->assertCreated()->json('task.id');
    }

    /** @param  array<string, mixed>  $data */
    private function link(string $from, string $to, array $data = []): string
    {
        return $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $from, 'successor_id' => $to] + $data)->assertCreated()->json('dependency.id');
    }

    public function test_a_schedule_comes_with_dates_float_and_critical_path(): void
    {
        $a = $this->task('Rohbau', ['duration_days' => 5]);
        $b = $this->task('Dach', ['duration_days' => 2]);
        $c = $this->task('Abnahme', ['kind' => 'milestone']);
        $this->link($a, $c);
        $this->link($b, $c);

        $response = $this->getJson("/api/schedules/{$this->schedule}")->assertOk();

        $response->assertJsonPath('computed.ok', true)->assertJsonPath('computed.project_finish', '2027-03-05')->assertJsonCount(2, 'dependencies');
        $response->assertJsonPath("computed.tasks.$a", [
            'early_start' => '2027-03-01', 'early_finish' => '2027-03-05', 'late_start' => '2027-03-01', 'late_finish' => '2027-03-05',
            'total_float_days' => 0, 'free_float_days' => 0, 'critical' => true, 'deadline_overrun_days' => null,
        ]);
        $response->assertJsonPath("computed.tasks.$b.early_finish", '2027-03-02')->assertJsonPath("computed.tasks.$b.total_float_days", 3)->assertJsonPath("computed.tasks.$b.critical", false);
        $response->assertJsonPath("computed.tasks.$c.early_start", '2027-03-05');
    }

    public function test_an_empty_schedule_is_calculated_too(): void
    {
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()
            ->assertJsonPath('computed.ok', true)->assertJsonPath('computed.project_finish', null)->assertJsonPath('computed.tasks', []);
    }

    public function test_type_and_lag_can_be_set_and_changed(): void
    {
        $a = $this->task('A', ['duration_days' => 4]);
        $b = $this->task('B', ['duration_days' => 3]);

        $id = $this->link($a, $b, ['type' => 'SS', 'lag_days' => 2]);
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath("computed.tasks.$b.early_start", '2027-03-03');

        $this->patchJson("/api/dependencies/$id", ['type' => 'FS', 'lag_days' => -1])->assertOk()->assertJsonPath('dependency.type', 'FS')->assertJsonPath('dependency.lag_days', -1);
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath("computed.tasks.$b.early_start", '2027-03-04');

        $this->patchJson("/api/dependencies/$id", ['type' => 'XX'])->assertStatus(422);
        $this->patchJson("/api/dependencies/$id", ['lag_days' => 1.5])->assertStatus(422);
    }

    public function test_cycles_are_rejected_and_leave_no_trace(): void
    {
        $a = $this->task('A');
        $b = $this->task('B');
        $c = $this->task('C');
        $this->link($a, $b);
        $this->link($b, $c);
        $before = ScheduleEvent::count();

        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $c, 'successor_id' => $a])
            ->assertStatus(422)->assertJsonPath('message', 'dependency_cycle');

        $this->assertSame(2, Dependency::count());
        $this->assertSame($before, ScheduleEvent::count());
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('computed.ok', true);
    }

    public function test_only_tasks_and_milestones_of_the_same_schedule_can_be_linked_once(): void
    {
        $a = $this->task('A');
        $b = $this->task('B');
        $group = $this->task('G', ['kind' => 'group']);
        $otherSchedule = $this->postJson('/api/projects', ['name' => 'Zweites', 'start_date' => '2027-03-01'])->json('schedules.0.id');
        $foreign = $this->task('Fremd', [], $otherSchedule);
        $url = "/api/schedules/{$this->schedule}/dependencies";

        $this->postJson($url, ['predecessor_id' => $a, 'successor_id' => $group])->assertStatus(422)->assertJsonPath('message', 'invalid_dependency');
        $this->postJson($url, ['predecessor_id' => $a, 'successor_id' => $foreign])->assertStatus(422)->assertJsonPath('message', 'invalid_dependency');
        $this->postJson($url, ['predecessor_id' => $a, 'successor_id' => $a])->assertStatus(422);
        $this->link($a, $b);
        $this->postJson($url, ['predecessor_id' => $a, 'successor_id' => $b, 'type' => 'SS'])->assertStatus(422)->assertJsonPath('message', 'dependency_exists');
        $this->assertSame(1, Dependency::count());
    }

    public function test_a_removed_link_can_be_created_again(): void
    {
        $a = $this->task('A');
        $b = $this->task('B');
        $id = $this->link($a, $b);

        $this->deleteJson("/api/dependencies/$id")->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonCount(0, 'dependencies');
        $this->assertSoftDeleted('dependencies', ['id' => $id]);
        $this->link($a, $b);
    }

    public function test_deleting_a_task_removes_its_links(): void
    {
        $a = $this->task('A', ['duration_days' => 3]);
        $b = $this->task('B');
        $c = $this->task('C');
        $this->link($a, $b);
        $this->link($b, $c);

        $this->deleteJson("/api/tasks/$b")->assertOk();

        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonCount(0, 'dependencies')
            ->assertJsonPath('computed.ok', true)->assertJsonPath("computed.tasks.$c.early_start", '2027-03-01');
    }

    public function test_changes_are_logged_and_need_edit_rights(): void
    {
        $a = $this->task('A');
        $b = $this->task('B');
        $id = $this->link($a, $b);
        $this->patchJson("/api/dependencies/$id", ['lag_days' => 2])->assertOk();

        $this->assertSame(['task.created', 'task.created', 'dependency.created', 'dependency.updated'], ScheduleEvent::orderBy('version')->pluck('type')->all());
        $this->assertSame(['lag_days' => 2], ScheduleEvent::orderByDesc('version')->first()->payload['changes']);

        $this->actingAs($this->member(Role::Viewer));
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $b, 'successor_id' => $a])->assertForbidden();
        $this->patchJson("/api/dependencies/$id", ['lag_days' => 0])->assertForbidden();
        $this->deleteJson("/api/dependencies/$id")->assertForbidden();
        $this->getJson("/api/schedules/{$this->schedule}")->assertOk()->assertJsonCount(1, 'dependencies');
    }

    public function test_links_of_another_organization_are_not_found(): void
    {
        $a = $this->task('A');
        $b = $this->task('B');
        $id = $this->link($a, $b);

        $this->actingAs($this->member(Role::Admin, Organization::create(['name' => 'Bau Zwei'])));

        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $b, 'successor_id' => $a])->assertNotFound();
        $this->patchJson("/api/dependencies/$id", ['lag_days' => 5])->assertNotFound();
        $this->deleteJson("/api/dependencies/$id")->assertNotFound();
        $this->assertSame(0, Dependency::findOrFail($id)->lag_days);
    }

    public function test_a_start_date_holds_a_task_back_and_can_be_cleared(): void
    {
        $a = $this->task('A', ['duration_days' => 2]);
        $b = $this->task('B');
        $this->link($a, $b);

        // Saturday: moves to Monday.
        $this->patchJson("/api/tasks/$b", ['start_date' => '2027-03-13'])->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath("computed.tasks.$b.early_start", '2027-03-15');

        // Earlier than the predecessor allows: the predecessor wins.
        $this->patchJson("/api/tasks/$b", ['start_date' => '2027-03-01'])->assertOk();
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath("computed.tasks.$b.early_start", '2027-03-03');

        $this->patchJson("/api/tasks/$b", ['start_date' => null])->assertOk()->assertJsonPath('task.start_date', null);
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath("computed.tasks.$b.early_start", '2027-03-03');
    }
}
