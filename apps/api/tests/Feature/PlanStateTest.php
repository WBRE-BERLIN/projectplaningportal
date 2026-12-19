<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\ScheduleVersion;
use App\Models\Sequence;
use App\Models\Task;
use App\Models\Trade;
use App\Models\User;
use App\Support\StandardSequences;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Several entries at once, saved states, variants and sequences. */
class PlanStateTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    private string $project;

    private string $schedule;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
        $response = $this->actingAs($this->planner)->postJson('/api/projects', ['name' => 'Wohnhaus', 'start_date' => '2027-03-01'])->assertCreated();
        $this->project = $response->json('id');
        $this->schedule = $response->json('schedules.0.id');
    }

    private function member(Role $role, bool $external = false): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => $this->org->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    /** @param  array<string, mixed>  $data */
    private function task(array $data, ?string $schedule = null): string
    {
        return $this->postJson('/api/schedules/'.($schedule ?? $this->schedule).'/tasks', $data)->assertCreated()->json('task.id');
    }

    /** @return array<string, mixed> */
    private function plan(?string $schedule = null): array
    {
        return $this->getJson('/api/schedules/'.($schedule ?? $this->schedule))->assertOk()->json();
    }

    public function test_several_entries_and_their_links_are_created_in_one_step(): void
    {
        $area = $this->task(['kind' => 'group', 'name' => 'EG']);
        $before = $this->task(['kind' => 'task', 'name' => 'Rohbau', 'parent_id' => $area]);

        $ids = $this->postJson("/api/schedules/$this->schedule/tasks/bulk", [
            'tasks' => [
                ['ref' => 'a', 'parent' => $area, 'kind' => 'task', 'name' => 'Estrich', 'duration_days' => 3],
                ['ref' => 'b', 'parent' => $area, 'kind' => 'task', 'name' => 'Trockenzeit', 'duration_days' => 10, 'is_waiting' => true],
                ['ref' => 'g', 'parent' => null, 'kind' => 'group', 'name' => 'OG'],
                ['ref' => 'c', 'parent' => 'g', 'kind' => 'task', 'name' => 'Maler'],
            ],
            'dependencies' => [
                ['predecessor' => $before, 'successor' => 'a'],
                ['predecessor' => 'a', 'successor' => 'b'],
                ['predecessor' => 'b', 'successor' => 'c', 'lag_days' => 2],
            ],
        ])->assertCreated()->json('ids');

        $plan = $this->plan();
        $this->assertCount(6, $plan['tasks']);
        $this->assertCount(3, $plan['dependencies']);
        $this->assertSame($ids['g'], collect($plan['tasks'])->firstWhere('id', $ids['c'])['parent_id']);
        $this->assertTrue(collect($plan['tasks'])->firstWhere('id', $ids['b'])['is_waiting']);
        // Rohbau 1 day (01.03.), Estrich 3 days from 02.03.
        $this->assertSame('2027-03-02', $plan['computed']['tasks'][$ids['a']]['early_start']);
    }

    public function test_a_circle_among_pasted_entries_creates_nothing(): void
    {
        $this->postJson("/api/schedules/$this->schedule/tasks/bulk", [
            'tasks' => [['ref' => 'a', 'parent' => null, 'kind' => 'task', 'name' => 'A'], ['ref' => 'b', 'parent' => null, 'kind' => 'task', 'name' => 'B']],
            'dependencies' => [['predecessor' => 'a', 'successor' => 'b'], ['predecessor' => 'b', 'successor' => 'a']],
        ])->assertStatus(422)->assertJsonPath('message', 'dependency_cycle');

        $this->assertCount(0, $this->plan()['tasks']);
    }

    public function test_deleted_entries_come_back_with_their_links(): void
    {
        $area = $this->task(['kind' => 'group', 'name' => 'EG']);
        $a = $this->task(['kind' => 'task', 'name' => 'A', 'parent_id' => $area]);
        $b = $this->task(['kind' => 'task', 'name' => 'B', 'parent_id' => $area]);
        $c = $this->task(['kind' => 'task', 'name' => 'C']);
        $this->postJson("/api/schedules/$this->schedule/dependencies", ['predecessor_id' => $a, 'successor_id' => $b])->assertCreated();
        $this->postJson("/api/schedules/$this->schedule/dependencies", ['predecessor_id' => $b, 'successor_id' => $c])->assertCreated();

        $deleted = $this->postJson("/api/schedules/$this->schedule/tasks/delete", ['ids' => [$area]])->assertOk()->json('deleted');
        $this->assertEqualsCanonicalizing([$area, $a, $b], $deleted);
        $this->assertCount(1, $this->plan()['tasks']);
        $this->assertCount(0, $this->plan()['dependencies']);

        $this->postJson("/api/schedules/$this->schedule/tasks/restore", ['ids' => $deleted])->assertOk();
        $plan = $this->plan();
        $this->assertCount(4, $plan['tasks']);
        $this->assertCount(2, $plan['dependencies']);
    }

    public function test_links_between_chosen_entries_are_removed_together(): void
    {
        $a = $this->task(['kind' => 'task', 'name' => 'A']);
        $b = $this->task(['kind' => 'task', 'name' => 'B']);
        $c = $this->task(['kind' => 'task', 'name' => 'C']);
        $this->postJson("/api/schedules/$this->schedule/dependencies", ['predecessor_id' => $a, 'successor_id' => $b])->assertCreated();
        $this->postJson("/api/schedules/$this->schedule/dependencies", ['predecessor_id' => $b, 'successor_id' => $c])->assertCreated();

        $this->postJson("/api/schedules/$this->schedule/dependencies/delete", ['task_ids' => [$a, $b]])->assertOk()->assertJsonCount(1, 'removed');
        $this->assertCount(1, $this->plan()['dependencies']);
        // One entry alone: everything that touches it.
        $this->postJson("/api/schedules/$this->schedule/dependencies/delete", ['task_ids' => [$c]])->assertOk()->assertJsonCount(1, 'removed');
        $this->assertCount(0, $this->plan()['dependencies']);
    }

    public function test_a_saved_state_can_be_looked_at_and_restored_and_keeps_progress(): void
    {
        $a = $this->task(['kind' => 'task', 'name' => 'Rohbau', 'duration_days' => 5]);
        $b = $this->task(['kind' => 'task', 'name' => 'Dach']);
        $this->postJson("/api/schedules/$this->schedule/dependencies", ['predecessor_id' => $a, 'successor_id' => $b])->assertCreated();
        $version = $this->postJson("/api/schedules/$this->schedule/versions", ['name' => 'Vor der Umplanung'])->assertCreated()->json('version.id');

        $this->patchJson("/api/tasks/$a", ['name' => 'Rohbau neu', 'duration_days' => 9])->assertOk();
        $this->patchJson("/api/tasks/$a/progress", ['progress_percent' => 40])->assertOk();
        $this->deleteJson("/api/tasks/$b")->assertOk();
        $c = $this->task(['kind' => 'task', 'name' => 'Zusatz']);

        $this->getJson("/api/versions/$version")->assertOk()->assertJsonCount(2, 'tasks')->assertJsonPath('tasks.0.name', 'Rohbau')
            ->assertJsonPath("computed.tasks.$b.early_start", '2027-03-08');

        $this->postJson("/api/versions/$version/restore")->assertOk();
        $plan = $this->plan();
        $this->assertEqualsCanonicalizing([$a, $b], array_column($plan['tasks'], 'id'));
        $rohbau = collect($plan['tasks'])->firstWhere('id', $a);
        $this->assertSame('Rohbau', $rohbau['name']);
        $this->assertSame(5, $rohbau['duration_days']);
        // What happened on site is not planning data.
        $this->assertSame(40, $rohbau['progress_percent']);
        $this->assertCount(1, $plan['dependencies']);
        $this->assertSoftDeleted('tasks', ['id' => $c]);
        // The state before going back is kept as well.
        $this->assertTrue(ScheduleVersion::query()->where('schedule_id', $this->schedule)->where('is_auto', true)->exists());
    }

    public function test_a_state_is_kept_by_itself_at_most_every_quarter_of_an_hour(): void
    {
        $a = $this->task(['kind' => 'task', 'name' => 'A']);
        $this->assertSame(0, ScheduleVersion::query()->count());
        $this->patchJson("/api/tasks/$a", ['name' => 'B'])->assertOk();
        $this->patchJson("/api/tasks/$a", ['name' => 'C'])->assertOk();
        $this->assertSame(1, ScheduleVersion::query()->count());
        $this->assertSame('A', ScheduleVersion::query()->first()->state['tasks'][0]['name']);

        $this->travel(16)->minutes();
        $this->patchJson("/api/tasks/$a", ['name' => 'D'])->assertOk();
        $this->assertSame(2, ScheduleVersion::query()->count());
        $this->getJson("/api/schedules/$this->schedule/versions")->assertOk()->assertJsonCount(2, 'versions')->assertJsonPath('versions.0.is_auto', true);
    }

    public function test_readers_see_states_but_do_not_save_or_restore_them(): void
    {
        $this->task(['kind' => 'task', 'name' => 'A']);
        $version = $this->postJson("/api/schedules/$this->schedule/versions", ['name' => 'Stand 1'])->assertCreated()->json('version.id');

        $this->actingAs($this->member(Role::Viewer));
        $this->getJson("/api/schedules/$this->schedule/versions")->assertOk();
        $this->getJson("/api/versions/$version")->assertOk();
        $this->postJson("/api/schedules/$this->schedule/versions", ['name' => 'x'])->assertForbidden();
        $this->postJson("/api/versions/$version/restore")->assertForbidden();
    }

    public function test_a_variant_is_planned_apart_and_taken_over_without_losing_what_happened_on_site(): void
    {
        $a = $this->task(['kind' => 'task', 'name' => 'Rohbau', 'duration_days' => 5]);
        $b = $this->task(['kind' => 'task', 'name' => 'Dach']);
        $this->postJson("/api/schedules/$this->schedule/dependencies", ['predecessor_id' => $a, 'successor_id' => $b])->assertCreated();
        $this->patchJson("/api/tasks/$a/progress", ['progress_percent' => 30])->assertOk();

        $variant = $this->postJson("/api/schedules/$this->schedule/variants", ['name' => 'Variante Winter', 'description' => 'Dach später'])->assertCreated()->json('id');
        $this->getJson("/api/projects/$this->project")->assertJsonPath('schedules.1.variant_of', $this->schedule)->assertJsonPath('schedules.1.description', 'Dach später');

        $copy = $this->plan($variant);
        $this->assertCount(2, $copy['tasks']);
        $this->assertCount(1, $copy['dependencies']);
        $rohbau = collect($copy['tasks'])->firstWhere('name', 'Rohbau')['id'];
        $dach = collect($copy['tasks'])->firstWhere('name', 'Dach')['id'];
        $this->assertNotSame($a, $rohbau);

        // Changes in the variant leave the live plan alone.
        $this->patchJson("/api/tasks/$rohbau", ['duration_days' => 8])->assertOk();
        $this->deleteJson("/api/tasks/$dach")->assertOk();
        $new = $this->task(['kind' => 'task', 'name' => 'Abdichtung'], $variant);
        $this->postJson("/api/schedules/$variant/dependencies", ['predecessor_id' => $rohbau, 'successor_id' => $new])->assertCreated();
        $this->assertSame(5, collect($this->plan()['tasks'])->firstWhere('id', $a)['duration_days']);

        $this->postJson("/api/schedules/$variant/live")->assertOk()->assertJsonPath('id', $this->schedule);
        $live = $this->plan();
        $this->assertEqualsCanonicalizing(['Rohbau', 'Abdichtung'], array_column($live['tasks'], 'name'));
        $kept = collect($live['tasks'])->firstWhere('id', $a);
        $this->assertSame(8, $kept['duration_days']);
        $this->assertSame(30, $kept['progress_percent']);
        $this->assertCount(1, $live['dependencies']);
        $this->assertSoftDeleted('tasks', ['id' => $b]);

        // A second take-over changes the same entries again instead of adding them twice.
        $this->patchJson("/api/tasks/$new", ['name' => 'Abdichtung Dach'])->assertOk();
        $this->postJson("/api/schedules/$variant/live")->assertOk();
        $this->assertEqualsCanonicalizing(['Rohbau', 'Abdichtung Dach'], array_column($this->plan()['tasks'], 'name'));
    }

    public function test_a_variant_copies_entries_that_were_created_before_their_area(): void
    {
        // The task is older than the area it was moved into, so it comes first in every state.
        $task = $this->task(['kind' => 'task', 'name' => 'Estrich']);
        $area = $this->task(['kind' => 'group', 'name' => 'EG']);
        $this->postJson("/api/tasks/$task/move", ['parent_id' => $area, 'position' => 0])->assertOk();

        $variant = $this->postJson("/api/schedules/$this->schedule/variants", ['name' => 'Variante'])->assertCreated()->json('id');
        $copy = collect($this->plan($variant)['tasks']);
        $this->assertSame($copy->firstWhere('name', 'EG')['id'], $copy->firstWhere('name', 'Estrich')['parent_id']);

        // The same holds when a saved state is brought back after the area was deleted.
        $version = $this->postJson("/api/schedules/$this->schedule/versions", ['name' => 'Stand'])->assertCreated()->json('version.id');
        $this->deleteJson("/api/tasks/$area")->assertOk();
        $this->postJson("/api/versions/$version/restore")->assertOk();
        $this->assertSame($area, collect($this->plan()['tasks'])->firstWhere('id', $task)['parent_id']);
    }

    public function test_only_planners_create_variants_and_the_live_plan_cannot_go_live(): void
    {
        $this->postJson("/api/schedules/$this->schedule/live")->assertStatus(422)->assertJsonPath('message', 'not_a_variant');
        $this->actingAs($this->member(Role::Editor));
        $this->postJson("/api/schedules/$this->schedule/variants", ['name' => 'x'])->assertForbidden();
    }

    public function test_a_sequence_is_placed_into_several_rows_and_updated_in_one_place(): void
    {
        $estrich = Trade::create(['organization_id' => $this->org->id, 'name' => 'Estrich', 'color' => 2])->id;
        $maler = Trade::create(['organization_id' => $this->org->id, 'name' => 'Maler', 'color' => 3])->id;
        $eg = $this->task(['kind' => 'group', 'name' => 'EG']);
        $og = $this->task(['kind' => 'group', 'name' => 'OG']);

        $sequence = $this->postJson('/api/sequences', [
            'name' => 'Ausbau',
            'items' => [
                ['ref' => 'e', 'name' => 'Estrich', 'trade_id' => $estrich, 'duration_days' => 3],
                ['ref' => 't', 'name' => 'Trockenzeit', 'duration_days' => 10, 'is_waiting' => true],
                ['ref' => 'm', 'name' => 'Maler', 'trade_id' => $maler, 'duration_days' => 4, 'steps' => [['text' => 'Decke'], ['text' => 'Wände']]],
            ],
            'links' => [['predecessor' => 'e', 'successor' => 't'], ['predecessor' => 't', 'successor' => 'm']],
        ])->assertCreated()->json('sequence');
        $this->getJson('/api/sequences')->assertOk()->assertJsonCount(1, 'sequences')->assertJsonCount(3, 'sequences.0.items');

        // Placed on a Saturday: the first package starts on the next working day.
        $this->postJson("/api/schedules/$this->schedule/sequences/{$sequence['id']}/insert", ['parent_ids' => [$eg, $og], 'start_date' => '2027-03-06'])->assertCreated()->assertJsonCount(6, 'ids');
        $plan = $this->plan();
        $this->assertCount(8, $plan['tasks']);
        $this->assertCount(4, $plan['dependencies']);
        $inEg = collect($plan['tasks'])->where('parent_id', $eg);
        $this->assertSame('2027-03-08', $plan['computed']['tasks'][$inEg->firstWhere('name', 'Estrich')['id']]['early_start']);
        $this->assertCount(2, $inEg->firstWhere('name', 'Maler')['steps']);

        // One task is renamed by hand, another is finished.
        $own = $inEg->firstWhere('name', 'Estrich')['id'];
        $this->patchJson("/api/tasks/$own", ['name' => 'Estrich EG (Sonderfläche)'])->assertOk();
        $done = collect($plan['tasks'])->where('parent_id', $og)->firstWhere('name', 'Maler')['id'];
        $this->patchJson("/api/tasks/$done/progress", ['progress_percent' => 100])->assertOk();

        $items = collect($sequence['items'])->keyBy('name');
        $skipped = $this->putJson("/api/sequences/{$sequence['id']}", [
            'name' => 'Ausbau',
            'items' => [
                ['ref' => $items['Estrich']['id'], 'name' => 'Zementestrich', 'trade_id' => $estrich, 'duration_days' => 4],
                ['ref' => $items['Maler']['id'], 'name' => 'Maler', 'trade_id' => $maler, 'duration_days' => 6],
                ['ref' => 'new', 'name' => 'Reinigung', 'duration_days' => 1],
            ],
            'links' => [['predecessor' => $items['Estrich']['id'], 'successor' => $items['Maler']['id'], 'lag_days' => 10], ['predecessor' => $items['Maler']['id'], 'successor' => 'new']],
        ])->assertOk()->json('skipped');

        $this->assertEqualsCanonicalizing(['manual', 'done'], array_column($skipped, 'reason'));
        $plan = $this->plan();
        $names = collect($plan['tasks'])->where('kind', 'task')->pluck('name')->sort()->values()->all();
        // The waiting time is gone everywhere, the cleaning was added everywhere.
        $this->assertSame(['Estrich EG (Sonderfläche)', 'Maler', 'Maler', 'Reinigung', 'Reinigung', 'Zementestrich'], $names);
        $this->assertSame(4, collect($plan['tasks'])->firstWhere('id', $own)['duration_days']);
        $this->assertSame(4, collect($plan['tasks'])->firstWhere('id', $done)['duration_days']);
        $this->assertSame(6, collect($plan['tasks'])->where('parent_id', $eg)->firstWhere('name', 'Maler')['duration_days']);
        $this->assertCount(4, $plan['dependencies']);

        $this->deleteJson("/api/sequences/{$sequence['id']}")->assertNoContent();
        $this->assertNull(Task::query()->find($own)->sequence_id);
        $this->assertCount(8, $this->plan()['tasks']);
    }

    public function test_tasks_of_one_row_become_a_sequence(): void
    {
        $eg = $this->task(['kind' => 'group', 'name' => 'EG']);
        $og = $this->task(['kind' => 'group', 'name' => 'OG']);
        $a = $this->task(['kind' => 'task', 'name' => 'Estrich', 'parent_id' => $eg, 'duration_days' => 2]);
        $b = $this->task(['kind' => 'task', 'name' => 'Maler', 'parent_id' => $eg, 'duration_days' => 3]);
        $elsewhere = $this->task(['kind' => 'task', 'name' => 'Dach', 'parent_id' => $og]);
        $this->postJson("/api/schedules/$this->schedule/dependencies", ['predecessor_id' => $a, 'successor_id' => $b])->assertCreated();

        $this->postJson("/api/schedules/$this->schedule/sequences", ['name' => 'x', 'task_ids' => [$a, $elsewhere]])->assertStatus(422)->assertJsonPath('message', 'invalid_sequence_tasks');

        $sequence = $this->postJson("/api/schedules/$this->schedule/sequences", ['name' => 'Ausbau EG', 'task_ids' => [$a, $b]])->assertCreated()->json('sequence');
        $this->assertCount(2, $sequence['items']);
        $this->assertCount(1, $sequence['links']);
        $this->assertSame($sequence['id'], collect($this->plan()['tasks'])->firstWhere('id', $a)['sequence_id']);

        $this->postJson("/api/schedules/$this->schedule/sequences/{$sequence['id']}/insert", ['parent_ids' => [$og], 'start_date' => '2027-03-01'])->assertCreated()->assertJsonCount(2, 'ids');
    }

    public function test_an_info_period_is_only_a_note_and_a_pause_moves_the_work(): void
    {
        $a = $this->task(['kind' => 'task', 'name' => 'A', 'duration_days' => 3]);
        $this->postJson("/api/projects/$this->project/closures", ['name' => 'Richtfest', 'start_date' => '2027-03-02', 'end_date' => '2027-03-02', 'kind' => 'info'])->assertCreated()->assertJsonPath('closure.kind', 'info');
        $this->assertSame('2027-03-03', $this->plan()['computed']['tasks'][$a]['early_finish']);

        $this->postJson("/api/projects/$this->project/closures", ['name' => 'Pause', 'start_date' => '2027-03-02', 'end_date' => '2027-03-02'])->assertCreated()->assertJsonPath('closure.kind', 'pause');
        $this->assertSame('2027-03-04', $this->plan()['computed']['tasks'][$a]['early_finish']);
    }

    public function test_milestones_carry_a_colour_criteria_and_only_one_ends_the_project(): void
    {
        $one = $this->task(['kind' => 'milestone', 'name' => 'Rohbau fertig', 'color' => 4, 'is_end' => true, 'steps' => [['text' => 'Abnahme Statik']]]);
        $two = $this->task(['kind' => 'milestone', 'name' => 'Übergabe']);
        $this->patchJson("/api/tasks/$two", ['is_end' => true, 'steps' => [['text' => 'Schlüssel', 'done' => true]]])->assertOk()->assertJsonPath('task.is_end', true)->assertJsonPath('task.steps.0.done', true);

        $tasks = collect($this->plan()['tasks'])->keyBy('id');
        $this->assertFalse($tasks[$one]['is_end']);
        $this->assertSame(4, $tasks[$one]['color']);
        $task = $this->task(['kind' => 'task', 'name' => 'Mauern', 'workers' => 6, 'is_end' => true]);
        $this->assertSame(6, collect($this->plan()['tasks'])->firstWhere('id', $task)['workers']);
        $this->assertFalse(collect($this->plan()['tasks'])->firstWhere('id', $task)['is_end']);
    }

    public function test_a_report_names_how_the_work_stands(): void
    {
        $a = $this->task(['kind' => 'task', 'name' => 'A']);
        $this->postJson("/api/tasks/$a/reports", ['state' => 'delay', 'reason' => 'rework', 'progress_percent' => 20])->assertCreated()->assertJsonPath('report.state', 'delay')->assertJsonPath('report.reason', 'rework');
        $this->postJson("/api/tasks/$a/reports", ['state' => 'nonsense'])->assertStatus(422);
    }

    public function test_standard_sequences_are_added_once_with_their_trades(): void
    {
        $this->postJson('/api/sequences/standard')->assertCreated()->assertJson(['created' => count(StandardSequences::LIST)]);
        $sequences = collect($this->getJson('/api/sequences')->assertOk()->json('sequences'))->keyBy('name');
        $flat = $sequences['Innenausbau Wohnung'];
        $this->assertCount(14, $flat['items']);
        // Every package but the first has exactly one predecessor, so the editor can show it.
        $this->assertCount(13, $flat['links']);
        $this->assertSame(13, collect($flat['links'])->pluck('successor_id')->unique()->count());
        $wait = collect($flat['items'])->firstWhere('name', 'Trockenzeit Estrich');
        $this->assertTrue($wait['is_waiting']);
        $this->assertNull($wait['trade_id']);
        $this->assertSame(20, $wait['duration_days']);
        $this->assertNotNull(collect($flat['items'])->firstWhere('name', 'Estrich')['trade_id']);
        $this->assertTrue(Trade::query()->where('name', 'Estrich')->where('waiting_days', 20)->exists());

        // A second call adds nothing, and a sequence someone renamed or changed stays as it is.
        $this->postJson('/api/sequences/standard')->assertCreated()->assertJson(['created' => 0]);
        $this->assertSame(count(StandardSequences::LIST), Sequence::query()->count());
    }
}
