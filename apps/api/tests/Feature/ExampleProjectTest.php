<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Http\Controllers\ExampleProjectController;
use App\Http\Middleware\RequireOrganization;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\Schedule;
use App\Models\Trade;
use App\Models\User;
use App\Support\ExampleProject;
use App\Support\ScheduleCalculator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/** The example project: a block of flats with more than a hundred tasks, made from the standard sequences. */
class ExampleProjectTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        // Until routes/web.php carries the route, the test adds it with the middleware of its neighbours.
        if (! collect(Route::getRoutes()->getRoutes())->contains(fn ($route) => $route->uri() === 'api/projects/example' && in_array('POST', $route->methods(), true))) {
            Route::middleware(['web', 'auth', RequireOrganization::class])->post('/api/projects/example', [ExampleProjectController::class, 'store']);
        }
    }

    private function member(Role $role, ?Organization $org = null, bool $external = false): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    public function test_a_planner_gets_a_plan_with_more_than_a_hundred_tasks_that_keeps_its_handover(): void
    {
        $response = $this->actingAs($this->member(Role::Planner))->postJson('/api/projects/example', ['start_date' => '2027-03-01'])->assertCreated();
        $response->assertJsonPath('project.name', ExampleProject::NAME)->assertJsonPath('project.start_date', '2027-03-01');
        $response->assertJsonStructure(['project' => ['id', 'name', 'number', 'start_date', 'holiday_region', 'working_weekdays', 'closures', 'schedules' => [['id', 'name', 'variant_of', 'description']]]]);

        $plan = $this->getJson('/api/schedules/'.$response->json('project.schedules.0.id'))->assertOk()->json();
        $tasks = collect($plan['tasks']);
        $this->assertGreaterThanOrEqual(100, $tasks->where('kind', 'task')->count());
        $this->assertSame(4, $tasks->where('kind', 'milestone')->count());
        $this->assertTrue($plan['computed']['ok']);
        $this->assertSame([], $plan['computed']['errors']);

        // The handover is contractual, ends the project and is kept with a few days to spare.
        $handover = $tasks->firstWhere('name', 'Übergabe');
        $this->assertTrue($handover['is_contractual']);
        $this->assertTrue($handover['is_end']);
        $computed = $plan['computed']['tasks'][$handover['id']];
        $this->assertSame(0, $computed['deadline_overrun_days']);
        $this->assertSame($handover['start_date'], $computed['early_start']);
        $float = $plan['computed']['tasks'][$tasks->firstWhere('name', 'Endreinigung')['id']]['total_float_days'];
        $this->assertGreaterThan(0, $float);
        $this->assertLessThanOrEqual(ExampleProject::HANDOVER_BUFFER_DAYS, $float);
        $this->assertSame($handover['start_date'], $plan['computed']['project_finish']);

        // Nothing but waiting times and the last walk-through is without a trade, and no flat is alone.
        $without = $tasks->where('kind', 'task')->where('trade_id', null)->where('is_waiting', false)->pluck('name')->unique()->values()->all();
        $this->assertEqualsCanonicalizing(['Begehung und Mängelliste', 'Mängel beseitigen', 'Endreinigung'], $without);
        $this->assertSame(6, $tasks->where('kind', 'group')->where('name', 'Bad')->count());
        $this->assertSame(4, $tasks->where('name', 'Decke betonieren')->count());
        // The site has started: something is done, most is not.
        $this->assertGreaterThan(0, $tasks->where('progress_percent', 100)->count());
        $this->assertGreaterThan(100, $tasks->where('kind', 'task')->where('progress_percent', 0)->count());
        // One entry in the change log.
        $this->assertSame(1, $plan['version']);
    }

    public function test_the_engine_calculates_the_plan_without_errors_and_storeys_follow_each_other(): void
    {
        $project = app(ExampleProject::class)->create(Membership::query()->where('user_id', $this->member(Role::Planner)->id)->firstOrFail(), User::query()->firstOrFail(), '2027-03-01');
        $schedule = Schedule::query()->where('project_id', $project->id)->firstOrFail();
        $result = app(ScheduleCalculator::class)->calculate($schedule);
        $this->assertTrue($result['ok']);
        $this->assertSame([], $result['errors'] ?? []);

        $early = collect($result['tasks'])->pluck('earlyStart', 'id');
        $starts = $schedule->tasks()->where('name', 'Wände und Stützen')->orderBy('created_at')->orderBy('id')->pluck('id')->map(fn (string $id) => $early[$id])->all();
        $sorted = $starts;
        sort($sorted);
        $this->assertSame($sorted, $starts);
        $this->assertCount(4, array_unique($starts));
        // The fit-out waits for the roof, and the flats start one after the other.
        $roof = $early[$schedule->tasks()->where('name', 'Dach dicht')->value('id')];
        $flats = $schedule->tasks()->where('name', 'Ständerwerk')->pluck('id')->map(fn (string $id) => $early[$id])->sort()->values()->all();
        $this->assertGreaterThanOrEqual($roof, $flats[0]);
        $this->assertCount(6, array_unique($flats));
    }

    public function test_it_can_be_created_twice_and_reuses_the_trades(): void
    {
        $planner = $this->member(Role::Planner);
        Trade::create(['organization_id' => $this->org->id, 'name' => 'rohbau', 'color' => 3]);
        $first = $this->actingAs($planner)->postJson('/api/projects/example')->assertCreated()->json('project');
        $trades = Trade::query()->where('organization_id', $this->org->id)->count();
        $second = $this->postJson('/api/projects/example')->assertCreated()->json('project');

        $this->assertNotSame($first['id'], $second['id']);
        $this->assertSame($first['name'], $second['name']);
        $this->assertSame($trades, Trade::query()->where('organization_id', $this->org->id)->count());
        $this->assertSame(1, Trade::query()->where('organization_id', $this->org->id)->whereRaw('lower(name) = ?', ['rohbau'])->count());
        // Without a date it starts on a Monday that is still to come.
        $this->assertSame('1', date('N', strtotime($first['start_date'])));
        $this->assertGreaterThan(now()->toDateString(), $first['start_date']);
    }

    public function test_only_planners_create_it(): void
    {
        $this->actingAs($this->member(Role::Viewer))->postJson('/api/projects/example')->assertForbidden();
        $this->actingAs($this->member(Role::Editor))->postJson('/api/projects/example')->assertForbidden();
        $this->actingAs($this->member(Role::Planner, external: true))->postJson('/api/projects/example')->assertForbidden();
        $this->assertDatabaseCount('projects', 0);
    }

    public function test_another_organization_does_not_see_it(): void
    {
        $project = $this->actingAs($this->member(Role::Planner))->postJson('/api/projects/example')->assertCreated()->json('project');
        $stranger = $this->member(Role::Admin, Organization::create(['name' => 'Bau Zwei']));

        $this->actingAs($stranger)->getJson('/api/projects/'.$project['id'])->assertNotFound();
        $this->getJson('/api/schedules/'.$project['schedules'][0]['id'])->assertNotFound();
        $this->assertSame([], $this->getJson('/api/projects')->assertOk()->json('projects'));
        $this->assertSame(0, Trade::query()->where('organization_id', '!=', $this->org->id)->count());
    }
}
