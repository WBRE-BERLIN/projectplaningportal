<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\ScheduleEvent;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CalendarAndTradesTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private string $project;

    private string $schedule;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->actingAs($this->member(Role::Planner));
        // 2027-05-05 is a Wednesday; Thursday 2027-05-06 is Ascension Day.
        $response = $this->postJson('/api/projects', ['name' => 'Wohnhaus Nord', 'start_date' => '2027-05-05', 'holiday_region' => 'DE-BE'])->assertCreated();
        $this->project = $response->json('id');
        $this->schedule = $response->json('schedules.0.id');
    }

    private function member(Role $role, ?Organization $org = null, bool $external = false): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    /** @param  array<string, mixed>  $data */
    private function task(string $name, array $data = []): string
    {
        return $this->postJson("/api/schedules/{$this->schedule}/tasks", $data + ['kind' => 'task', 'name' => $name])->assertCreated()->json('task.id');
    }

    private function finish(string $task): ?string
    {
        return $this->getJson("/api/schedules/{$this->schedule}")->assertOk()->json("computed.tasks.$task.early_finish");
    }

    public function test_a_project_has_a_calendar_with_defaults(): void
    {
        $this->postJson('/api/projects', ['name' => 'Ohne Angabe', 'start_date' => '2027-05-05'])->assertCreated()
            ->assertJsonPath('holiday_region', null)->assertJsonPath('working_weekdays', [1, 2, 3, 4, 5])->assertJsonPath('closures', []);
        $this->getJson("/api/projects/{$this->project}")->assertJsonPath('holiday_region', 'DE-BE');
        $this->getJson("/api/schedules/{$this->schedule}")
            ->assertJsonPath('calendar', ['workingWeekdays' => [1, 2, 3, 4, 5], 'nonWorkingDates' => [], 'holidayRegion' => 'DE-BE', 'extraWorkingDates' => []])
            ->assertJsonPath('project.holiday_region', 'DE-BE');
    }

    public function test_public_holidays_of_the_region_are_not_worked(): void
    {
        $task = $this->task('Rohbau', ['duration_days' => 3]);

        // Wed 5, (Thu 6 Ascension), Fri 7, Mon 10.
        $this->assertSame('2027-05-10', $this->finish($task));

        $this->patchJson("/api/projects/{$this->project}", ['holiday_region' => null])->assertOk();
        $this->assertSame('2027-05-07', $this->finish($task));
    }

    public function test_working_weekdays_can_include_saturday(): void
    {
        $task = $this->task('Rohbau', ['duration_days' => 4]);
        $this->assertSame('2027-05-11', $this->finish($task));

        $this->patchJson("/api/projects/{$this->project}", ['working_weekdays' => [6, 1, 2, 3, 4, 5]])->assertOk()
            ->assertJsonPath('working_weekdays', [1, 2, 3, 4, 5, 6]);
        // Wed 5, Fri 7, Sat 8, Mon 10.
        $this->assertSame('2027-05-10', $this->finish($task));
    }

    public function test_calendar_input_is_validated(): void
    {
        $url = "/api/projects/{$this->project}";
        $this->patchJson($url, ['holiday_region' => 'DE-XX'])->assertStatus(422);
        $this->patchJson($url, ['working_weekdays' => []])->assertStatus(422);
        $this->patchJson($url, ['working_weekdays' => [1, 8]])->assertStatus(422);
        $this->patchJson($url, ['working_weekdays' => [1, 1]])->assertStatus(422);
    }

    public function test_closures_are_not_worked_and_can_be_removed(): void
    {
        $task = $this->task('Rohbau', ['duration_days' => 3]);

        $closure = $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'Betriebsferien', 'start_date' => '2027-05-07', 'end_date' => '2027-05-11'])
            ->assertCreated()->assertJsonPath('closure.name', 'Betriebsferien')->json('closure.id');

        // Wed 5, (Thu 6 holiday, Fri 7 – Tue 11 closed), Wed 12, Thu 13.
        $this->assertSame('2027-05-13', $this->finish($task));
        $this->getJson("/api/projects/{$this->project}")->assertJsonPath('closures.0.id', $closure);
        $this->getJson("/api/schedules/{$this->schedule}")
            ->assertJsonPath('calendar.nonWorkingDates', ['2027-05-07', '2027-05-08', '2027-05-09', '2027-05-10', '2027-05-11']);

        $this->deleteJson("/api/closures/$closure")->assertNoContent();
        $this->assertSame('2027-05-10', $this->finish($task));
    }

    public function test_closure_input_is_validated(): void
    {
        $url = "/api/projects/{$this->project}/closures";
        $this->postJson($url, ['name' => 'X', 'start_date' => '2027-05-07', 'end_date' => '2027-05-06'])->assertStatus(422);
        $this->postJson($url, ['name' => '', 'start_date' => '2027-05-07', 'end_date' => '2027-05-08'])->assertStatus(422);
        $this->postJson($url, ['name' => 'X', 'start_date' => '2027-05-07', 'end_date' => '2030-05-08'])->assertStatus(422)->assertJsonPath('message', 'closure_too_long');
    }

    public function test_calendar_changes_are_logged_in_every_schedule_of_the_project(): void
    {
        $second = $this->postJson("/api/projects/{$this->project}/schedules", ['name' => 'Variante B'])->assertCreated()->json('id');

        $this->patchJson("/api/projects/{$this->project}", ['holiday_region' => 'DE-BY'])->assertOk();
        $this->patchJson("/api/projects/{$this->project}", ['name' => 'Nur der Name'])->assertOk();
        $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'Winterpause', 'start_date' => '2027-12-20', 'end_date' => '2028-01-07'])->assertCreated();

        foreach ([$this->schedule, $second] as $schedule) {
            $this->assertSame(['calendar.changed', 'calendar.closure_added'], ScheduleEvent::query()->where('schedule_id', $schedule)->orderBy('version')->pluck('type')->all());
            $this->getJson("/api/schedules/$schedule")->assertJsonPath('version', 2);
        }
        $this->assertSame(['holiday_region' => 'DE-BY'], ScheduleEvent::query()->where('schedule_id', $second)->where('version', 1)->firstOrFail()->payload);
    }

    public function test_only_planners_change_the_calendar_and_only_in_their_organization(): void
    {
        $closure = $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'Betriebsferien', 'start_date' => '2027-05-07', 'end_date' => '2027-05-11'])->json('closure.id');

        $this->actingAs($this->member(Role::Editor));
        $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'X', 'start_date' => '2027-06-01', 'end_date' => '2027-06-02'])->assertForbidden();
        $this->deleteJson("/api/closures/$closure")->assertForbidden();

        $this->actingAs($this->member(Role::Admin, Organization::create(['name' => 'Bau Zwei'])));
        $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'X', 'start_date' => '2027-06-01', 'end_date' => '2027-06-02'])->assertNotFound();
        $this->deleteJson("/api/closures/$closure")->assertNotFound();
        $this->assertDatabaseHas('project_closures', ['id' => $closure, 'deleted_at' => null]);
    }

    public function test_trades_are_managed_by_planners(): void
    {
        $first = $this->postJson('/api/trades', ['name' => ' Rohbau '])->assertCreated()->assertJsonPath('trade.name', 'Rohbau')->assertJsonPath('trade.color', 1)->json('trade.id');
        $this->postJson('/api/trades', ['name' => 'Elektro'])->assertCreated()->assertJsonPath('trade.color', 2);
        $this->postJson('/api/trades', ['name' => 'Dach', 'color' => 7])->assertCreated()->assertJsonPath('trade.color', 7);
        $this->postJson('/api/trades', ['name' => 'Rohbau'])->assertStatus(422)->assertJsonPath('message', 'trade_exists');
        $this->postJson('/api/trades', ['name' => 'X', 'color' => 9])->assertStatus(422);

        $this->patchJson("/api/trades/$first", ['name' => 'Rohbau', 'color' => 4])->assertOk()->assertJsonPath('trade.color', 4);
        $this->patchJson("/api/trades/$first", ['name' => 'Elektro'])->assertStatus(422)->assertJsonPath('message', 'trade_exists');
        $this->getJson('/api/trades')->assertOk()->assertJsonPath('trades.*.name', ['Dach', 'Elektro', 'Rohbau']);

        $this->actingAs($this->member(Role::Editor))->getJson('/api/trades')->assertOk()->assertJsonCount(3, 'trades');
        $this->postJson('/api/trades', ['name' => 'Maler'])->assertForbidden();
        $this->patchJson("/api/trades/$first", ['color' => 2])->assertForbidden();
        $this->deleteJson("/api/trades/$first")->assertForbidden();

        // External members read the trades (names and colours of a shared plan) but never change them.
        $this->actingAs($this->member(Role::Planner, external: true))->getJson('/api/trades')->assertOk()->assertJsonCount(3, 'trades');
        $this->postJson('/api/trades', ['name' => 'Maler'])->assertForbidden();
    }

    public function test_trades_of_another_organization_are_out_of_reach(): void
    {
        $trade = $this->postJson('/api/trades', ['name' => 'Rohbau'])->json('trade.id');
        $task = $this->task('Bodenplatte');

        $this->actingAs($this->member(Role::Admin, $other = Organization::create(['name' => 'Bau Zwei'])));
        $this->getJson('/api/trades')->assertJsonCount(0, 'trades');
        $this->patchJson("/api/trades/$trade", ['name' => 'X'])->assertNotFound();
        $this->deleteJson("/api/trades/$trade")->assertNotFound();
        // The same name is free in another organization.
        $foreign = $this->postJson('/api/trades', ['name' => 'Rohbau'])->assertCreated()->json('trade.id');

        $this->actingAs($this->member(Role::Planner));
        $this->patchJson("/api/tasks/$task", ['trade_id' => $foreign])->assertStatus(422)->assertJsonPath('message', 'invalid_trade');
    }

    public function test_tasks_and_milestones_carry_a_trade_groups_do_not(): void
    {
        $trade = $this->postJson('/api/trades', ['name' => 'Rohbau'])->json('trade.id');

        $task = $this->task('Bodenplatte', ['trade_id' => $trade]);
        $milestone = $this->task('Rohbau fertig', ['kind' => 'milestone', 'trade_id' => $trade]);
        $group = $this->task('Erdgeschoss', ['kind' => 'group', 'trade_id' => $trade]);

        $tasks = collect($this->getJson("/api/schedules/{$this->schedule}")->json('tasks'))->pluck('trade_id', 'id');
        $this->assertSame([$task => $trade, $milestone => $trade, $group => null], $tasks->all());

        // Other changes leave the trade alone; null takes it away.
        $this->patchJson("/api/tasks/$task", ['name' => 'Bodenplatte EG'])->assertJsonPath('task.trade_id', $trade);
        $this->patchJson("/api/tasks/$task", ['trade_id' => null])->assertJsonPath('task.trade_id', null);
    }

    public function test_deleting_a_trade_leaves_its_tasks_without_one(): void
    {
        $trade = $this->postJson('/api/trades', ['name' => 'Rohbau'])->json('trade.id');
        $task = $this->task('Bodenplatte', ['trade_id' => $trade]);

        $this->deleteJson("/api/trades/$trade")->assertNoContent();

        $this->getJson('/api/trades')->assertJsonCount(0, 'trades');
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('tasks.0.id', $task)->assertJsonPath('tasks.0.trade_id', null);
        // The name can be used again.
        $this->postJson('/api/trades', ['name' => 'Rohbau'])->assertCreated();
    }

    public function test_an_extra_working_day_is_worked_although_it_is_a_saturday_or_a_holiday(): void
    {
        // Wednesday 5 May; Thursday is Ascension Day. Five days end on Wednesday 12 May.
        $task = $this->task('Decke', ['duration_days' => 5]);
        $finish = fn () => $this->getJson("/api/schedules/{$this->schedule}")->json("computed.tasks.{$task}.early_finish");
        $this->assertSame('2027-05-12', $finish());

        // The holiday and the Saturday after it are worked: Wed, Thu, Fri, Sat, Mon.
        $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'Sonderschicht', 'start_date' => '2027-05-06', 'end_date' => '2027-05-06', 'kind' => 'work'])->assertCreated();
        $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'Samstag', 'start_date' => '2027-05-08', 'end_date' => '2027-05-08', 'kind' => 'work'])
            ->assertCreated()->assertJsonPath('closure.kind', 'work');
        $this->assertSame('2027-05-10', $finish());
        $this->getJson("/api/schedules/{$this->schedule}")->assertJsonPath('calendar.extraWorkingDates', ['2027-05-06', '2027-05-08']);

        // A break does not undo an extra working day inside it.
        $this->postJson("/api/projects/{$this->project}/closures", ['name' => 'Pause', 'start_date' => '2027-05-05', 'end_date' => '2027-05-07'])->assertCreated();
        $this->assertSame('2027-05-12', $finish());
    }
}
