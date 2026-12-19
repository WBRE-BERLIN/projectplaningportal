<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\Schedule;
use App\Models\User;
use App\Support\ScheduleCalculator;
use Closure;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\LargePlan;
use Tests\TestCase;

/**
 * A plan with 1,200 tasks and about 1,500 links: how long the server takes and how many
 * statements it sends. The limits are generous (a slow CI machine must pass); the measured
 * values are printed. A count of statements that grows with the plan would show here.
 */
class LargePlanTest extends TestCase
{
    use RefreshDatabase;

    private User $planner;

    private Schedule $schedule;

    /** @var array{tasks: int, groups: int, milestones: int, links: int, first_task: string} */
    private array $plan;

    protected function setUp(): void
    {
        parent::setUp();
        $org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = User::factory()->create();
        Membership::create(['organization_id' => $org->id, 'user_id' => $this->planner->id, 'role' => Role::Planner, 'is_external' => false]);
        $response = $this->actingAs($this->planner)->postJson('/api/projects', ['name' => 'Quartier', 'start_date' => '2027-03-01'])->assertCreated();
        $this->schedule = Schedule::query()->findOrFail($response->json('schedules.0.id'));
        $this->plan = LargePlan::seed($this->schedule);
    }

    /**
     * @template T
     *
     * @param  Closure(): T  $run
     * @return array{0: T, 1: float, 2: int} result, milliseconds, statements
     */
    private function measure(string $what, Closure $run): array
    {
        $queries = 0;
        DB::listen(function () use (&$queries, &$counting) {
            $queries += $counting ? 1 : 0;
        });
        $counting = true;
        $start = hrtime(true);
        $result = $run();
        $ms = (hrtime(true) - $start) / 1e6;
        $counting = false;
        fwrite(STDERR, sprintf("\n[large plan] %-34s %7.1f ms  %3d statements", $what, $ms, $queries));

        return [$result, $ms, $queries];
    }

    public function test_the_plan_is_as_large_as_meant(): void
    {
        $this->assertSame(1200, $this->plan['tasks']);
        $this->assertGreaterThanOrEqual(1400, $this->plan['links']);
        $this->assertSame($this->plan['tasks'] + $this->plan['groups'] + $this->plan['milestones'], $this->schedule->tasks()->count());
    }

    public function test_the_engine_calculates_it_quickly(): void
    {
        $calculator = app(ScheduleCalculator::class);
        $tasks = $this->schedule->tasks()->orderBy('position')->orderBy('id')->get();
        $dependencies = $this->schedule->dependencies()->orderBy('id')->get();
        $this->schedule->project->calendar();
        // The engine with everything loaded: no statement may be sent.
        [$result, $ms, $queries] = $this->measure('engine alone (rows loaded)', fn () => $calculator->calculate($this->schedule, $tasks, $dependencies));
        $this->assertSame(0, $queries);
        $this->assertTrue($result['ok']);
        $this->assertCount($tasks->count(), $result['tasks']);
        $this->assertLessThan(1000, $ms);

        [$result, $ms, $queries] = $this->measure('calculator (load + engine)', fn () => $calculator->calculate($this->schedule->fresh()));
        $this->assertTrue($result['ok']);
        $this->assertLessThan(2000, $ms);
        $this->assertLessThanOrEqual(6, $queries);
    }

    public function test_the_whole_plan_is_read_with_few_statements(): void
    {
        [$response, $ms, $queries] = $this->measure('GET /api/schedules/{id}', fn () => $this->getJson('/api/schedules/'.$this->schedule->id));
        $response->assertOk();
        fwrite(STDERR, sprintf('  %d kB', strlen($response->getContent()) / 1024));
        $this->assertCount($this->plan['tasks'] + $this->plan['groups'] + $this->plan['milestones'], $response->json('tasks'));
        $this->assertTrue($response->json('computed.ok'));
        $this->assertLessThan(3000, $ms);
        $this->assertLessThanOrEqual(25, $queries);
    }

    public function test_one_change_does_not_cost_a_statement_per_task(): void
    {
        $this->getJson('/api/schedules/'.$this->schedule->id)->assertOk();
        $id = $this->plan['first_task'];

        [$response, $ms, $queries] = $this->measure('PATCH /api/tasks/{id} (first)', fn () => $this->patchJson("/api/tasks/$id", ['duration_days' => 9], ['X-Takto-Base-Version' => '0']));
        $response->assertOk()->assertJsonPath('task.duration_days', 9)->assertJsonPath('version', 1);
        $this->assertLessThan(5000, $ms);
        $this->assertLessThanOrEqual(60, $queries);

        // The first change of a quarter of an hour also keeps the state before it; the second does not.
        [$response, $ms, $queries] = $this->measure('PATCH /api/tasks/{id} (second)', fn () => $this->patchJson("/api/tasks/$id", ['name' => 'Wände, geändert'], ['X-Takto-Base-Version' => '1']));
        $response->assertOk()->assertJsonPath('version', 2);
        $this->assertLessThan(3000, $ms);
        $this->assertLessThanOrEqual(40, $queries);

        [$response, $ms, $queries] = $this->measure('PATCH /api/tasks/{id}/progress', fn () => $this->patchJson("/api/tasks/$id/progress", ['progress_percent' => 50]));
        $response->assertOk();
        $this->assertLessThan(3000, $ms);
        $this->assertLessThanOrEqual(40, $queries);
    }

    public function test_asking_what_changed_is_cheap(): void
    {
        $this->patchJson('/api/tasks/'.$this->plan['first_task'], ['duration_days' => 4])->assertOk();

        [$response, $ms, $queries] = $this->measure('GET …/live?since=0', fn () => $this->getJson('/api/schedules/'.$this->schedule->id.'/live?since=0'));
        $response->assertOk()->assertJsonPath('version', 1)->assertJsonCount(1, 'changes');
        $this->assertLessThan(500, $ms);
        $this->assertLessThanOrEqual(15, $queries);
    }
}
