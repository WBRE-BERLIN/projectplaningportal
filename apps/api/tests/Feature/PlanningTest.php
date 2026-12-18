<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\Project;
use App\Models\ScheduleEvent;
use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PlanningTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
    }

    private function member(Role $role, bool $external = false, ?Organization $org = null): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    /** @return array{project: string, schedule: string} */
    private function project(string $name = 'Wohnhaus Nord'): array
    {
        $response = $this->actingAs($this->planner)->postJson('/api/projects', ['name' => $name, 'number' => 'P-1', 'start_date' => '2027-03-01'])->assertCreated();

        return ['project' => $response->json('id'), 'schedule' => $response->json('schedules.0.id')];
    }

    /** @param  array<string, mixed>  $data */
    private function task(string $schedule, array $data): string
    {
        return $this->postJson("/api/schedules/$schedule/tasks", $data)->assertCreated()->json('task.id');
    }

    public function test_a_new_project_starts_with_one_schedule(): void
    {
        $response = $this->actingAs($this->planner)->postJson('/api/projects', ['name' => 'Wohnhaus Nord', 'start_date' => '2027-03-01'])->assertCreated();

        $response->assertJsonPath('name', 'Wohnhaus Nord')->assertJsonPath('start_date', '2027-03-01')->assertJsonPath('schedules.0.name', 'Terminplan');
        $this->getJson('/api/projects')->assertOk()->assertJsonCount(1, 'projects');
        $this->assertDatabaseHas('projects', ['organization_id' => $this->org->id, 'name' => 'Wohnhaus Nord']);
    }

    public function test_project_needs_a_name_and_a_valid_start_date(): void
    {
        $this->actingAs($this->planner)->postJson('/api/projects', ['name' => '', 'start_date' => '01.03.2027'])
            ->assertStatus(422)->assertJsonValidationErrors(['name', 'start_date']);
    }

    public function test_data_of_another_organization_is_not_found(): void
    {
        $ids = $this->project();
        $task = $this->task($ids['schedule'], ['kind' => 'task', 'name' => 'Rohbau']);

        $other = Organization::create(['name' => 'Bau Zwei']);
        $stranger = $this->member(Role::Admin, org: $other);

        $this->actingAs($stranger)->getJson('/api/projects')->assertOk()->assertJsonCount(0, 'projects');
        $this->getJson("/api/projects/{$ids['project']}")->assertNotFound();
        $this->patchJson("/api/projects/{$ids['project']}", ['name' => 'X'])->assertNotFound();
        $this->deleteJson("/api/projects/{$ids['project']}")->assertNotFound();
        $this->getJson("/api/schedules/{$ids['schedule']}")->assertNotFound();
        $this->postJson("/api/schedules/{$ids['schedule']}/tasks", ['kind' => 'task', 'name' => 'X'])->assertNotFound();
        $this->patchJson("/api/tasks/$task", ['name' => 'X'])->assertNotFound();
        $this->postJson("/api/tasks/$task/move", ['parent_id' => null, 'position' => 0])->assertNotFound();
        $this->deleteJson("/api/tasks/$task")->assertNotFound();
        $this->assertSame('Rohbau', Task::findOrFail($task)->name);
    }

    public function test_roles_limit_what_a_member_may_change(): void
    {
        $ids = $this->project();
        $task = $this->task($ids['schedule'], ['kind' => 'task', 'name' => 'Rohbau']);

        $this->actingAs($this->member(Role::Viewer))->getJson("/api/schedules/{$ids['schedule']}")->assertOk();
        $this->patchJson("/api/tasks/$task", ['name' => 'X'])->assertForbidden()->assertJsonPath('message', 'editor_required');
        $this->postJson('/api/projects', ['name' => 'X', 'start_date' => '2027-03-01'])->assertForbidden();

        $this->actingAs($this->member(Role::Editor))->patchJson("/api/tasks/$task", ['name' => 'Rohbau EG'])->assertOk();
        $this->postJson('/api/projects', ['name' => 'X', 'start_date' => '2027-03-01'])->assertForbidden()->assertJsonPath('message', 'planner_required');
        $this->deleteJson("/api/projects/{$ids['project']}")->assertForbidden();
    }

    public function test_external_members_see_nothing_that_is_not_shared_with_them(): void
    {
        $ids = $this->project();

        $this->actingAs($this->member(Role::Editor, external: true))->getJson('/api/projects')->assertOk()->assertJsonCount(0, 'projects');
        $this->getJson("/api/projects/{$ids['project']}")->assertNotFound();
        $this->getJson("/api/schedules/{$ids['schedule']}")->assertNotFound();
        $this->postJson("/api/schedules/{$ids['schedule']}/tasks", ['kind' => 'task', 'name' => 'X'])->assertNotFound();
    }

    public function test_guests_are_rejected(): void
    {
        $this->getJson('/api/projects')->assertUnauthorized();
    }

    public function test_each_kind_stores_only_what_it_can_carry(): void
    {
        $ids = $this->project();
        $s = $ids['schedule'];

        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'task', 'name' => 'Rohbau'])
            ->assertJsonPath('task.start_date', null)->assertJsonPath('task.duration_days', 1)->assertJsonPath('task.is_contractual', false);
        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'task', 'name' => 'Dach', 'start_date' => '2027-04-05', 'duration_days' => 10, 'is_contractual' => true])
            ->assertJsonPath('task.start_date', '2027-04-05')->assertJsonPath('task.duration_days', 10)->assertJsonPath('task.is_contractual', false);
        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'milestone', 'name' => 'Übergabe', 'start_date' => '2027-09-30', 'duration_days' => 5, 'is_contractual' => true])
            ->assertJsonPath('task.duration_days', 0)->assertJsonPath('task.is_contractual', true)->assertJsonPath('task.position', 2);
        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'group', 'name' => 'Ausbau', 'start_date' => '2027-04-05', 'duration_days' => 3])
            ->assertJsonPath('task.start_date', null)->assertJsonPath('task.duration_days', null);

        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'task', 'name' => 'X', 'duration_days' => 0])->assertStatus(422);
        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'task', 'name' => 'X', 'start_date' => '5.4.2027'])->assertStatus(422);
        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'phase', 'name' => 'X'])->assertStatus(422);
    }

    public function test_updating_keeps_the_rules_of_the_kind(): void
    {
        $ids = $this->project();
        $milestone = $this->task($ids['schedule'], ['kind' => 'milestone', 'name' => 'Übergabe']);
        $task = $this->task($ids['schedule'], ['kind' => 'task', 'name' => 'Rohbau', 'duration_days' => 20]);

        $this->patchJson("/api/tasks/$milestone", ['duration_days' => 4, 'is_contractual' => true, 'start_date' => '2027-10-01'])
            ->assertOk()->assertJsonPath('task.duration_days', 0)->assertJsonPath('task.is_contractual', true)->assertJsonPath('task.start_date', '2027-10-01');
        $this->patchJson("/api/tasks/$task", ['name' => 'Rohbau EG'])
            ->assertOk()->assertJsonPath('task.name', 'Rohbau EG')->assertJsonPath('task.duration_days', 20)->assertJsonPath('task.start_date', null);
        $this->patchJson("/api/tasks/$milestone", ['start_date' => null])->assertOk()->assertJsonPath('task.start_date', null)->assertJsonPath('task.is_contractual', true);
    }

    public function test_a_waiting_time_is_a_task_without_a_trade(): void
    {
        ['schedule' => $schedule] = $this->project();
        $trade = $this->postJson('/api/trades', ['name' => 'Estrich', 'color' => 2])->assertCreated()->json('trade.id');
        $task = $this->task($schedule, ['kind' => 'task', 'name' => 'Trockenzeit', 'duration_days' => 10, 'trade_id' => $trade]);

        $this->patchJson("/api/tasks/$task", ['is_waiting' => true])->assertOk()
            ->assertJsonPath('task.is_waiting', true)->assertJsonPath('task.trade_id', null)->assertJsonPath('task.duration_days', 10);
        // While it waits it takes no trade.
        $this->patchJson("/api/tasks/$task", ['trade_id' => $trade])->assertOk()->assertJsonPath('task.trade_id', null);
        $this->patchJson("/api/tasks/$task", ['is_waiting' => false, 'trade_id' => $trade])->assertOk()
            ->assertJsonPath('task.is_waiting', false)->assertJsonPath('task.trade_id', $trade);

        // Milestones and groups cannot wait.
        $milestone = $this->task($schedule, ['kind' => 'milestone', 'name' => 'Abnahme', 'is_waiting' => true]);
        $this->getJson("/api/schedules/$schedule")->assertOk()
            ->assertJsonPath('tasks.1.id', $milestone)->assertJsonPath('tasks.1.is_waiting', false);
    }

    public function test_standard_trades_are_added_once_and_know_their_waiting_time(): void
    {
        $this->actingAs($this->planner)->postJson('/api/trades', ['name' => 'estrich', 'color' => 1])->assertCreated();
        $first = $this->postJson('/api/trades/standard')->assertCreated()->assertJsonPath('completed', 1)->json('created');
        $this->assertGreaterThan(10, $first);
        // Again: nothing new. The trade that was there keeps name and colour and got its waiting time.
        $this->postJson('/api/trades/standard')->assertCreated()->assertJsonPath('created', 0)->assertJsonPath('completed', 0);
        $trades = collect($this->getJson('/api/trades')->assertOk()->json('trades'))->keyBy('name');
        $this->assertSame([1, 'Trockenzeit', 20], [$trades['estrich']['color'], $trades['estrich']['waiting_name'], $trades['estrich']['waiting_days']]);
        $this->assertArrayNotHasKey('Estrich', $trades->all());
        $this->assertSame(['Trockenzeit', 10], [$trades['Innenputz']['waiting_name'], $trades['Innenputz']['waiting_days']]);
        $this->assertNull($trades['Elektro']['waiting_days']);

        $this->patchJson('/api/trades/'.$trades['estrich']['id'], ['waiting_name' => ' Trockenzeit ', 'waiting_days' => 15])->assertOk()
            ->assertJsonPath('trade.waiting_name', 'Trockenzeit')->assertJsonPath('trade.waiting_days', 15);
        $this->patchJson('/api/trades/'.$trades['estrich']['id'], ['waiting_days' => 0])->assertStatus(422);
        $this->actingAs($this->member(Role::Editor))->postJson('/api/trades/standard')->assertForbidden();
    }

    public function test_the_waiting_time_of_a_trade_is_put_between_a_task_and_what_follows_it(): void
    {
        ['schedule' => $schedule] = $this->project();
        $estrich = $this->postJson('/api/trades', ['name' => 'Estrich', 'color' => 2, 'waiting_name' => 'Trockenzeit', 'waiting_days' => 10])->assertCreated()->json('trade.id');
        $elektro = $this->postJson('/api/trades', ['name' => 'Elektro', 'color' => 5])->assertCreated()->json('trade.id');
        $screed = $this->task($schedule, ['kind' => 'task', 'name' => 'Estrich', 'duration_days' => 5, 'trade_id' => $estrich]);
        $floor = $this->task($schedule, ['kind' => 'task', 'name' => 'Bodenbelag', 'duration_days' => 2]);
        $cables = $this->task($schedule, ['kind' => 'task', 'name' => 'Kabel', 'duration_days' => 2, 'trade_id' => $elektro]);
        $this->postJson("/api/schedules/$schedule/dependencies", ['predecessor_id' => $screed, 'successor_id' => $floor])->assertCreated();

        $waiting = $this->postJson("/api/tasks/$screed/waiting")->assertCreated()
            ->assertJsonPath('task.name', 'Trockenzeit')->assertJsonPath('task.is_waiting', true)
            ->assertJsonPath('task.duration_days', 10)->assertJsonPath('task.trade_id', null)->assertJsonPath('task.position', 1)->json('task.id');

        $plan = $this->getJson("/api/schedules/$schedule")->assertOk();
        $links = collect($plan->json('dependencies'))->map(fn (array $d) => [$d['predecessor_id'], $d['successor_id']])->all();
        $this->assertEqualsCanonicalizing([[$screed, $waiting], [$waiting, $floor]], $links);
        // Project start Monday 2027-03-01: screed five days, drying ten, then the floor.
        $plan->assertJsonPath("computed.tasks.$waiting.early_start", '2027-03-08')->assertJsonPath("computed.tasks.$floor.early_start", '2027-03-22');

        // Nothing to add for a trade without a waiting time, for a waiting time, or without a trade.
        $this->postJson("/api/tasks/$cables/waiting")->assertStatus(422)->assertJsonPath('message', 'no_waiting_time');
        $this->postJson("/api/tasks/$waiting/waiting")->assertStatus(422);
        $this->postJson("/api/tasks/$floor/waiting")->assertStatus(422);
        $this->actingAs($this->member(Role::Viewer))->postJson("/api/tasks/$screed/waiting")->assertForbidden();
    }

    public function test_tasks_can_only_be_placed_below_groups_of_the_same_schedule(): void
    {
        $ids = $this->project();
        $other = $this->project('Zweites Projekt');
        $group = $this->task($ids['schedule'], ['kind' => 'group', 'name' => 'Rohbau']);
        $plain = $this->task($ids['schedule'], ['kind' => 'task', 'name' => 'Aushub']);
        $foreignGroup = $this->task($other['schedule'], ['kind' => 'group', 'name' => 'Fremd']);

        $child = $this->task($ids['schedule'], ['kind' => 'task', 'name' => 'Bodenplatte', 'parent_id' => $group]);
        $this->assertSame($group, Task::findOrFail($child)->parent_id);

        foreach ([$plain, $foreignGroup, '018f0000-0000-7000-8000-000000000000'] as $parent) {
            $this->postJson("/api/schedules/{$ids['schedule']}/tasks", ['kind' => 'task', 'name' => 'X', 'parent_id' => $parent])
                ->assertStatus(422)->assertJsonPath('message', 'invalid_parent');
        }
    }

    public function test_moving_reorders_siblings_and_rejects_cycles(): void
    {
        $ids = $this->project();
        $s = $ids['schedule'];
        $a = $this->task($s, ['kind' => 'task', 'name' => 'A']);
        $group = $this->task($s, ['kind' => 'group', 'name' => 'G']);
        $c = $this->task($s, ['kind' => 'task', 'name' => 'C']);
        $inner = $this->task($s, ['kind' => 'group', 'name' => 'Inner', 'parent_id' => $group]);

        $this->postJson("/api/tasks/$c/move", ['parent_id' => null, 'position' => 0])->assertOk();
        $this->assertSame(['C', 'A', 'G'], Task::whereNull('parent_id')->orderBy('position')->pluck('name')->all());

        $this->postJson("/api/tasks/$a/move", ['parent_id' => $group, 'position' => 0])->assertOk();
        $this->assertSame(['A', 'Inner'], Task::where('parent_id', $group)->orderBy('position')->pluck('name')->all());
        $this->assertSame([0, 1], Task::whereNull('parent_id')->orderBy('position')->pluck('position')->all());

        $this->postJson("/api/tasks/$group/move", ['parent_id' => $inner, 'position' => 0])->assertStatus(422)->assertJsonPath('message', 'invalid_parent');
        $this->postJson("/api/tasks/$group/move", ['parent_id' => $group, 'position' => 0])->assertStatus(422);
        $this->postJson("/api/tasks/$c/move", ['parent_id' => $a, 'position' => 0])->assertStatus(422);
        $this->assertNull(Task::findOrFail($group)->parent_id);
    }

    public function test_deleting_a_group_removes_everything_below_it(): void
    {
        $ids = $this->project();
        $s = $ids['schedule'];
        $group = $this->task($s, ['kind' => 'group', 'name' => 'G']);
        $inner = $this->task($s, ['kind' => 'group', 'name' => 'Inner', 'parent_id' => $group]);
        $leaf = $this->task($s, ['kind' => 'task', 'name' => 'Leaf', 'parent_id' => $inner]);
        $keep = $this->task($s, ['kind' => 'task', 'name' => 'Keep']);

        $this->deleteJson("/api/tasks/$group")->assertOk()->assertJsonCount(3, 'deleted');

        $this->getJson("/api/schedules/$s")->assertJsonCount(1, 'tasks')->assertJsonPath('tasks.0.id', $keep)->assertJsonPath('tasks.0.position', 0);
        $this->assertSoftDeleted('tasks', ['id' => $leaf]);
    }

    public function test_every_change_raises_the_version_and_is_logged(): void
    {
        $ids = $this->project();
        $s = $ids['schedule'];

        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'task', 'name' => 'Rohbau'])->assertJsonPath('version', 1);
        $task = Task::firstOrFail()->id;
        $this->patchJson("/api/tasks/$task", ['name' => 'Rohbau EG', 'duration_days' => 12])->assertJsonPath('version', 2);
        $this->postJson("/api/tasks/$task/move", ['parent_id' => null, 'position' => 0])->assertJsonPath('version', 3);
        $this->deleteJson("/api/tasks/$task")->assertJsonPath('version', 4);
        // A rejected change leaves no trace.
        $this->postJson("/api/schedules/$s/tasks", ['kind' => 'task', 'name' => 'X', 'parent_id' => $task])->assertStatus(422);

        $events = ScheduleEvent::where('schedule_id', $s)->orderBy('version')->get();
        $this->assertSame(['task.created', 'task.updated', 'task.moved', 'task.deleted'], $events->pluck('type')->all());
        $this->assertSame([1, 2, 3, 4], $events->pluck('version')->all());
        $this->assertSame($this->planner->id, $events[1]->user_id);
        $this->assertSame(['name' => 'Rohbau EG', 'duration_days' => 12], $events[1]->payload['changes']);
        $this->getJson("/api/schedules/$s")->assertJsonPath('version', 4);
    }

    public function test_schedules_can_be_added_renamed_and_removed_except_the_last(): void
    {
        $ids = $this->project();
        $second = $this->postJson("/api/projects/{$ids['project']}/schedules", ['name' => 'Variante B'])->assertCreated()->json('id');
        $this->patchJson("/api/schedules/$second", ['name' => 'Variante C'])->assertOk()->assertJsonPath('name', 'Variante C');
        $this->getJson("/api/projects/{$ids['project']}")->assertJsonCount(2, 'schedules');

        $this->deleteJson("/api/schedules/$second")->assertNoContent();
        $this->deleteJson("/api/schedules/{$ids['schedule']}")->assertStatus(422)->assertJsonPath('message', 'last_schedule');
    }

    public function test_a_deleted_project_takes_its_schedules_out_of_reach(): void
    {
        $ids = $this->project();
        $task = $this->task($ids['schedule'], ['kind' => 'task', 'name' => 'Rohbau']);

        $this->deleteJson("/api/projects/{$ids['project']}")->assertNoContent();

        $this->getJson('/api/projects')->assertJsonCount(0, 'projects');
        $this->getJson("/api/schedules/{$ids['schedule']}")->assertNotFound();
        $this->patchJson("/api/tasks/$task", ['name' => 'X'])->assertNotFound();
        $this->assertSoftDeleted(Project::class, ['id' => $ids['project']]);
    }
}
