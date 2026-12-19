<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Http\Controllers\ProjectOverviewController;
use App\Http\Middleware\RequireOrganization;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\RouteCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Phase 3: the projects as tiles with figures, a drawn preview and a picture. */
class ProjectOverviewTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        Mail::fake();
        $this->addRoutes();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
        $this->actingAs($this->planner);
    }

    /**
     * Until routes/web.php carries the routes, the test adds them with the middleware of the planning
     * routes. They go in front: `/projects/overview` has to be found before `/projects/{id}`.
     */
    private function addRoutes(): void
    {
        $known = Route::getRoutes();
        if (collect($known->getRoutes())->contains(fn ($route) => $route->uri() === 'api/projects/overview')) {
            return;
        }
        Route::setRoutes(new RouteCollection);
        Route::middleware(['web', 'auth', RequireOrganization::class])->prefix('api')->group(function () {
            Route::get('/projects/overview', [ProjectOverviewController::class, 'index']);
            Route::get('/projects/{id}/image', [ProjectOverviewController::class, 'showImage']);
            Route::post('/projects/{id}/image', [ProjectOverviewController::class, 'storeImage']);
            Route::delete('/projects/{id}/image', [ProjectOverviewController::class, 'destroyImage']);
        });
        foreach ($known->getRoutes() as $route) {
            Route::getRoutes()->add($route);
        }
    }

    private function member(Role $role, bool $external = false, ?Organization $org = null): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    /** @return array{0: string, 1: string} project and schedule */
    private function project(string $name): array
    {
        $created = $this->postJson('/api/projects', ['name' => $name, 'number' => 'P-1', 'start_date' => '2027-03-01'])->assertCreated();

        return [$created->json('id'), $created->json('schedules.0.id')];
    }

    /** @param  array<string, mixed>  $data */
    private function task(string $schedule, array $data): string
    {
        return $this->postJson("/api/schedules/$schedule/tasks", $data)->assertCreated()->json('task.id');
    }

    private function link(string $schedule, string $from, string $to): void
    {
        $this->postJson("/api/schedules/$schedule/dependencies", ['predecessor_id' => $from, 'successor_id' => $to, 'type' => 'FS'])->assertCreated();
    }

    /**
     * Rohbau 01.–05.03. (done), Dach 08.–12.03. (delayed), Richtfest after Rohbau,
     * Abnahme after Dach with the contractual date 10.03.
     *
     * @return array{project: string, schedule: string, rohbau: string, dach: string, trade: string}
     */
    private function smallPlan(string $name = 'Wohnhaus Nord'): array
    {
        $trade = DB::table('trades')->where('organization_id', $this->org->id)->where('name', 'Dach')->value('id')
            ?? $this->postJson('/api/trades', ['name' => 'Dach', 'color' => 2])->assertCreated()->json('trade.id');
        [$project, $schedule] = $this->project($name);
        $area = $this->task($schedule, ['kind' => 'group', 'name' => 'Haus']);
        $rohbau = $this->task($schedule, ['kind' => 'task', 'name' => 'Rohbau', 'parent_id' => $area, 'duration_days' => 5]);
        $dach = $this->task($schedule, ['kind' => 'task', 'name' => 'Dach', 'parent_id' => $area, 'duration_days' => 5, 'trade_id' => $trade]);
        $richtfest = $this->task($schedule, ['kind' => 'milestone', 'name' => 'Richtfest']);
        $abnahme = $this->task($schedule, ['kind' => 'milestone', 'name' => 'Abnahme', 'is_contractual' => true, 'start_date' => '2027-03-10']);
        $this->link($schedule, $rohbau, $dach);
        $this->link($schedule, $rohbau, $richtfest);
        $this->link($schedule, $dach, $abnahme);

        return ['project' => $project, 'schedule' => $schedule, 'rohbau' => $rohbau, 'dach' => $dach, 'trade' => $trade];
    }

    /** @return array<string, mixed> */
    private function tile(string $project): array
    {
        return collect($this->getJson('/api/projects/overview')->assertOk()->json('projects'))->firstWhere('id', $project);
    }

    public function test_a_tile_carries_the_figures_of_the_live_plan(): void
    {
        $plan = $this->smallPlan();
        $this->patchJson("/api/tasks/{$plan['rohbau']}/progress", ['progress_percent' => 100])->assertOk();
        $this->postJson("/api/tasks/{$plan['dach']}/reports", ['state' => 'on_track', 'text' => 'läuft'])->assertCreated();
        $this->postJson("/api/tasks/{$plan['dach']}/reports", ['state' => 'delay', 'reason' => 'weather'])->assertCreated();
        // A report on a finished task does not count as a delay.
        $this->postJson("/api/tasks/{$plan['rohbau']}/reports", ['state' => 'disruption', 'reason' => 'material', 'progress_percent' => 100])->assertCreated();
        $this->postJson("/api/projects/{$plan['project']}/tickets", ['kind' => 'defect', 'title' => 'Riss'])->assertCreated();
        $done = $this->postJson("/api/projects/{$plan['project']}/tickets", ['kind' => 'task', 'title' => 'Baustrom'])->assertCreated()->json('ticket.id');
        $this->patchJson("/api/tickets/$done", ['status' => 'done'])->assertOk();
        // A variant is not the live plan.
        DB::table('schedules')->insert(['id' => (string) Str::uuid7(), 'organization_id' => $this->org->id, 'project_id' => $plan['project'], 'name' => 'Variante', 'variant_of' => $plan['schedule'], 'created_at' => now()->subDay(), 'updated_at' => now()]);

        $tile = $this->tile($plan['project']);

        $this->assertSame('Wohnhaus Nord', $tile['name']);
        $this->assertSame('P-1', $tile['number']);
        $this->assertSame('2027-03-01', $tile['start_date']);
        $this->assertSame($plan['schedule'], $tile['schedule_id']);
        $this->assertFalse($tile['has_image']);
        $this->assertSame('2027-03-12', $tile['finish']);
        $this->assertSame(2, $tile['tasks']);
        $this->assertSame(1, $tile['done']);
        $this->assertSame(50, $tile['progress_percent']);
        $this->assertSame(1, $tile['delayed']);
        $this->assertSame(1, $tile['open_tickets']);
        $this->assertSame('Richtfest', $tile['next_milestone']['name']);
        $this->assertSame(2, $tile['deadline_overrun_days']);
        $this->assertSame('late', $tile['status']);
        $this->assertSame([
            ['start' => '2027-03-01', 'finish' => '2027-03-12', 'color' => null, 'level' => 0],
            ['start' => '2027-03-01', 'finish' => '2027-03-05', 'color' => null, 'level' => 1],
            ['start' => '2027-03-08', 'finish' => '2027-03-12', 'color' => 2, 'level' => 1],
        ], $tile['preview']);
    }

    public function test_the_status_follows_reports_and_contractual_dates(): void
    {
        [$project, $schedule] = $this->project('Halle');
        $task = $this->task($schedule, ['kind' => 'task', 'name' => 'Stahlbau', 'duration_days' => 3]);
        $this->assertSame('ok', $this->tile($project)['status']);
        $this->assertSame(0, $this->tile($project)['deadline_overrun_days']);
        $this->assertNull($this->tile($project)['next_milestone']);

        $this->postJson("/api/tasks/$task/reports", ['state' => 'disruption', 'reason' => 'staff'])->assertCreated();
        $this->assertSame('warn', $this->tile($project)['status']);

        $this->postJson("/api/tasks/$task/reports", ['state' => 'on_track'])->assertCreated();
        $this->assertSame('ok', $this->tile($project)['status']);
    }

    public function test_a_large_plan_is_drawn_with_its_top_entries_only(): void
    {
        [$project, $schedule] = $this->project('Quartier');
        foreach (range(1, 3) as $n) {
            $this->postJson("/api/schedules/$schedule/tasks/bulk", ['tasks' => [
                ['ref' => 'g', 'parent' => null, 'kind' => 'group', 'name' => "Haus $n"],
                ...array_map(fn (int $i) => ['ref' => "t$i", 'parent' => 'g', 'kind' => 'task', 'name' => "Vorgang $i", 'duration_days' => 2], range(1, 15)),
            ]])->assertCreated();
        }

        $tile = $this->tile($project);

        $this->assertSame(45, $tile['tasks']);
        $this->assertCount(3, $tile['preview']);
        $this->assertSame([0], array_values(array_unique(array_column($tile['preview'], 'level'))));
    }

    public function test_a_picture_is_stored_privately_served_and_removed(): void
    {
        [$project] = $this->project('Wohnhaus');
        $this->getJson("/api/projects/$project/image")->assertNotFound();

        $this->post("/api/projects/$project/image", ['image' => UploadedFile::fake()->image('haus.png', 640, 360)], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('has_image', true);
        $path = "project-images/{$this->org->id}/$project.png";
        Storage::disk('local')->assertExists($path);
        $this->assertSame($path, Project::query()->find($project)->image_path);
        $this->assertTrue($this->tile($project)['has_image']);

        $served = $this->get("/api/projects/$project/image")->assertOk();
        $this->assertSame('image/png', $served->headers->get('Content-Type'));
        $this->assertStringContainsString('private', (string) $served->headers->get('Cache-Control'));
        // Readers of the project see it too.
        $this->actingAs($this->member(Role::Viewer))->get("/api/projects/$project/image")->assertOk();

        // Another format replaces the file.
        $this->actingAs($this->planner)->post("/api/projects/$project/image", ['image' => UploadedFile::fake()->image('haus.jpg')], ['Accept' => 'application/json'])->assertOk();
        Storage::disk('local')->assertMissing($path);
        Storage::disk('local')->assertExists("project-images/{$this->org->id}/$project.jpg");

        $this->deleteJson("/api/projects/$project/image")->assertNoContent();
        Storage::disk('local')->assertMissing("project-images/{$this->org->id}/$project.jpg");
        $this->assertFalse($this->tile($project)['has_image']);
        $this->getJson("/api/projects/$project/image")->assertNotFound();
        $this->deleteJson("/api/projects/$project/image")->assertNoContent();
    }

    public function test_what_is_not_a_picture_is_refused(): void
    {
        [$project] = $this->project('Wohnhaus');
        $send = fn (UploadedFile $file) => $this->post("/api/projects/$project/image", ['image' => $file], ['Accept' => 'application/json']);

        $send(UploadedFile::fake()->create('plan.pdf', 20, 'application/pdf'))->assertStatus(422);
        // The name says picture, the content does not.
        $disguised = tempnam(sys_get_temp_dir(), 'tile');
        file_put_contents($disguised, '<?php echo 1;');
        $send(new UploadedFile($disguised, 'haus.png', 'image/png', null, true))->assertStatus(422);
        unlink($disguised);
        $send(UploadedFile::fake()->image('gross.png')->size(ProjectOverviewController::IMAGE_MAX_KILOBYTES + 1))->assertStatus(422);
        $this->postJson("/api/projects/$project/image", [])->assertStatus(422);

        $this->assertNull(Project::query()->find($project)->image_path);
        $this->assertSame([], Storage::disk('local')->allFiles('project-images'));
    }

    public function test_only_planners_change_the_picture(): void
    {
        [$project] = $this->project('Wohnhaus');
        foreach ([$this->member(Role::Viewer), $this->member(Role::Editor)] as $user) {
            $this->actingAs($user)->post("/api/projects/$project/image", ['image' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])
                ->assertForbidden()->assertJsonPath('message', 'planner_required');
            $this->deleteJson("/api/projects/$project/image")->assertForbidden();
        }
    }

    public function test_another_organization_finds_nothing(): void
    {
        [$project] = $this->project('Wohnhaus');
        $this->post("/api/projects/$project/image", ['image' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])->assertOk();
        $other = Organization::create(['name' => 'Bau Zwei']);

        $this->actingAs($this->member(Role::Admin, false, $other));

        $this->assertSame([], $this->getJson('/api/projects/overview')->assertOk()->json('projects'));
        $this->getJson("/api/projects/$project/image")->assertNotFound();
        $this->post("/api/projects/$project/image", ['image' => UploadedFile::fake()->image('b.png')], ['Accept' => 'application/json'])->assertNotFound();
        $this->deleteJson("/api/projects/$project/image")->assertNotFound();
    }

    public function test_guests_get_their_projects_and_a_team_gets_no_figures(): void
    {
        $plan = $this->smallPlan();
        $this->smallPlan('Nicht freigegeben');
        $this->postJson("/api/tasks/{$plan['dach']}/reports", ['state' => 'delay', 'reason' => 'weather'])->assertCreated();
        $place = ['organization_id' => $this->org->id, 'project_id' => $plan['project']];

        $manager = $this->member(Role::Viewer, true);
        DB::table('project_participants')->insert($place + ['id' => (string) Str::uuid7(), 'membership_id' => Membership::query()->where('user_id', $manager->id)->value('id'), 'level' => 'viewer', 'created_at' => now(), 'updated_at' => now()]);
        $roofer = $this->member(Role::Trade, true);
        $team = (string) Str::uuid7();
        DB::table('project_teams')->insert($place + ['id' => $team, 'name' => 'Dach', 'level' => 'basic', 'whole_plan' => true, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('project_team_members')->insert($place + ['id' => (string) Str::uuid7(), 'team_id' => $team, 'membership_id' => Membership::query()->where('user_id', $roofer->id)->value('id')]);

        $seen = $this->actingAs($manager)->getJson('/api/projects/overview')->assertOk()->json('projects');
        $this->assertCount(1, $seen);
        $this->assertSame(2, $seen[0]['tasks']);
        $this->assertSame('late', $seen[0]['status']);

        $seen = $this->actingAs($roofer)->getJson('/api/projects/overview')->assertOk()->json('projects');
        $this->assertCount(1, $seen);
        $this->assertSame($plan['project'], $seen[0]['id']);
        $this->assertSame($plan['schedule'], $seen[0]['schedule_id']);
        foreach (['finish', 'tasks', 'done', 'progress_percent', 'delayed', 'open_tickets', 'next_milestone', 'deadline_overrun_days', 'status'] as $key) {
            $this->assertNull($seen[0][$key], $key);
        }
        $this->assertSame([], $seen[0]['preview']);

        $this->actingAs($this->member(Role::Trade, true))->getJson('/api/projects/overview')->assertOk()->assertJsonPath('projects', []);
    }

    public function test_the_number_of_queries_does_not_grow_with_the_projects(): void
    {
        $count = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->getJson('/api/projects/overview')->assertOk();
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };
        $plan = $this->smallPlan('Projekt 1');
        $this->postJson("/api/tasks/{$plan['dach']}/reports", ['state' => 'delay', 'reason' => 'weather'])->assertCreated();
        $one = $count();

        foreach (range(2, 5) as $n) {
            $plan = $this->smallPlan("Projekt $n");
            $this->postJson("/api/tasks/{$plan['dach']}/reports", ['state' => 'delay', 'reason' => 'weather'])->assertCreated();
            $this->postJson("/api/projects/{$plan['project']}/tickets", ['kind' => 'task', 'title' => 'x'])->assertCreated();
        }

        $this->assertCount(5, $this->getJson('/api/projects/overview')->json('projects'));
        $this->assertSame($one, $count());
    }
}
