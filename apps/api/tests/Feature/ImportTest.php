<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Http\Controllers\ImportController;
use App\Http\Middleware\RequireOrganization;
use App\Imports\InvalidImportFile;
use App\Imports\MsProjectXmlImporter;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\Project;
use App\Models\Schedule;
use App\Models\User;
use App\Support\ScheduleCalculator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** A plan from Microsoft Project's XML format becomes a new project. */
class ImportTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/api/projects/import/msproject';

    private Organization $org;

    private User $planner;

    protected function setUp(): void
    {
        parent::setUp();
        // Registered here as well so the test does not depend on the order of routes/web.php.
        Route::middleware(['web', 'auth', RequireOrganization::class])->post(self::URL, [ImportController::class, 'msProject']);
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
    }

    private function member(Role $role, bool $external = false): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => $this->org->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    private function fixture(): string
    {
        return (string) file_get_contents(base_path('tests/Fixtures/msproject/small.xml'));
    }

    /** @param  array<string, mixed>  $more */
    private function send(string $content, string $filename = 'plan.xml', array $more = []): TestResponse
    {
        return $this->post(self::URL, ['file' => UploadedFile::fake()->createWithContent($filename, $content), ...$more], ['Accept' => 'application/json']);
    }

    /** @param  list<array{code: string, detail: int}>  $warnings */
    private function byCode(array $warnings): array
    {
        return array_column($warnings, 'detail', 'code');
    }

    public function test_the_importer_reads_tree_durations_links_and_dates(): void
    {
        $plan = (new MsProjectXmlImporter)->import($this->fixture());
        $entries = array_column($plan->entries, null, 'name');

        $this->assertSame('Kita Sonnenweg', $plan->name);
        $this->assertSame('2027-03-01', $plan->startDate);
        $this->assertSame([1, 2, 3, 4, 5, 6], $plan->workingWeekdays);
        $this->assertSame(['groups' => 4, 'tasks' => 8, 'milestones' => 1, 'links' => 7], $plan->counts());

        // The project summary task (UID 0) is not an entry; two levels of summary tasks are groups.
        $this->assertArrayNotHasKey('Kita Sonnenweg', $entries);
        $this->assertSame(['group', null], [$entries['Rohbau']['kind'], $entries['Rohbau']['parent']]);
        $this->assertSame(['group', $entries['Rohbau']['ref']], [$entries['Erdgeschoss']['kind'], $entries['Erdgeschoss']['parent']]);
        $this->assertSame($entries['Erdgeschoss']['ref'], $entries['Bodenplatte']['parent']);
        $this->assertSame($entries['Obergeschoss']['ref'], $entries['Dachstuhl']['parent']);
        $this->assertSame($entries['Ausbau']['ref'], $entries['Estrich']['parent']);
        $this->assertNull($entries['Übergabe an den Bauherrn']['parent']);

        // 40 h are five days, 36 h are rounded up, 16 h are two.
        $this->assertSame(5, $entries['Bodenplatte']['duration_days']);
        $this->assertSame(5, $entries['Decke über EG']['duration_days']);
        $this->assertSame(2, $entries['Gerüst abbauen']['duration_days']);
        $this->assertNull($entries['Rohbau']['duration_days']);
        $this->assertSame(100, $entries['Bodenplatte']['progress_percent']);
        $this->assertSame(50, $entries['Wände EG']['progress_percent']);

        // The start of the file stands where no link gives the date; "start no earlier than" always does.
        $this->assertSame('2027-03-01', $entries['Bodenplatte']['start_date']);
        $this->assertNull($entries['Wände EG']['start_date']);
        $this->assertSame('2027-04-12', $entries['Fenster']['start_date']);
        $this->assertSame('2027-04-19', $entries['Estrich']['start_date']);

        // A milestone with a deadline is a contractual milestone on that day.
        $handover = $entries['Übergabe an den Bauherrn'];
        $this->assertSame(['milestone', 0, true, '2027-05-28'], [$handover['kind'], $handover['duration_days'], $handover['is_contractual'], $handover['start_date']]);

        $links = [];
        foreach ($plan->links as $link) {
            $links[$link['predecessor'].'>'.$link['successor']] = [$link['type'], $link['lag_days']];
        }
        $this->assertSame([
            'u3>u4' => ['FS', 2],
            'u4>u5' => ['FS', 0],
            'u4>u7' => ['SS', 0],
            'u7>u8' => ['FF', 0],
            'u10>u11' => ['SF', 0],
            // A lag in percent is not taken over.
            'u10>u12' => ['FS', 0],
            'u12>u13' => ['FS', -1],
        ], $links);
    }

    public function test_the_importer_names_everything_it_could_not_take_over(): void
    {
        $plan = (new MsProjectXmlImporter)->import($this->fixture());

        $this->assertSame([
            'durations_rounded' => 1,
            'constraints_ignored' => 1,
            'links_to_groups' => 1,
            'lag_percent' => 1,
            'resources_ignored' => 1,
            'assignments_ignored' => 1,
            'notes_ignored' => 1,
        ], $this->byCode($plan->warnings));
    }

    public function test_inactive_manual_and_odd_entries_are_counted(): void
    {
        $task = fn (int $uid, int $level, string $more) => "<Task><UID>$uid</UID><ID>$uid</ID><Name>T$uid</Name><OutlineLevel>$level</OutlineLevel>$more<Duration>PT8H0M0S</Duration></Task>";
        $link = fn (int $from, string $more = '') => "<PredecessorLink><PredecessorUID>$from</PredecessorUID><Type>1</Type>$more</PredecessorLink>";
        $plan = (new MsProjectXmlImporter)->import('<Project><MinutesPerDay>600</MinutesPerDay><Tasks>'
            .$task(1, 1, '<Active>0</Active>')
            .$task(2, 1, '<Manual>1</Manual><Start>2027-06-07T08:00:00</Start><Deadline>2027-07-01T17:00:00</Deadline>')
            // Below an entry the file does not call a summary task.
            .$task(3, 2, '<Recurring>1</Recurring><CalendarUID>3</CalendarUID><ExtendedAttribute><FieldID>1</FieldID><Value>x</Value></ExtendedAttribute>')
            .$task(4, 1, '<Duration>PT48H0M0S</Duration><DurationFormat>8</DurationFormat>'.$link(1).$link(3, '<LinkLag>3000</LinkLag><LagFormat>7</LagFormat>').$link(3).$link(99).$link(5, '<CrossProject>1</CrossProject>'))
            .$task(5, 1, '<Milestone>1</Milestone><Baseline><Number>0</Number></Baseline>'.$link(4, '<LinkLag>28800</LinkLag><LagFormat>8</LagFormat>'))
            .'<Task><UID>6</UID><IsNull>1</IsNull></Task>'
            .'</Tasks></Project>');
        $entries = array_column($plan->entries, null, 'ref');

        $this->assertSame(['u2', 'u3', 'u4', 'u5'], array_keys($entries));
        $this->assertSame('group', $entries['u2']['kind']);
        $this->assertSame('u2', $entries['u3']['parent']);
        // 8 h in a ten-hour day is still one day. Two calendar days are 1.4 working days of a five-day week: two as a length, one as a lag.
        $this->assertSame(1, $entries['u3']['duration_days']);
        $this->assertSame(2, $entries['u4']['duration_days']);
        $this->assertSame('milestone', $entries['u5']['kind']);
        $this->assertSame([
            ['predecessor' => 'u3', 'successor' => 'u4', 'type' => 'FS', 'lag_days' => 1],
            ['predecessor' => 'u4', 'successor' => 'u5', 'type' => 'FS', 'lag_days' => 1],
        ], $plan->links);
        $this->assertNull($plan->workingWeekdays);
        $this->assertSame('2027-06-07', $plan->startDate);
        $this->assertSame([
            'durations_rounded' => 2,
            'elapsed_durations' => 1,
            'milestone_durations' => 1,
            'promoted_to_group' => 1,
            'deadlines_ignored' => 1,
            'manual_tasks' => 1,
            'inactive_tasks' => 1,
            'recurring_tasks' => 1,
            'links_unknown' => 2,
            'links_external' => 1,
            'links_duplicate' => 1,
            'lag_rounded' => 1,
            'lag_elapsed' => 1,
            'task_calendars' => 1,
            'custom_fields_ignored' => 1,
            'baselines_ignored' => 1,
        ], $this->byCode($plan->warnings));
    }

    public function test_the_importer_refuses_document_types_and_other_xml(): void
    {
        $secret = base_path('composer.json');
        $files = [
            'entity' => '<?xml version="1.0"?><!DOCTYPE Project [<!ENTITY x SYSTEM "file://'.$secret.'">]><Project><Title>&x;</Title><Tasks/></Project>',
            'remote' => '<?xml version="1.0"?><!DOCTYPE Project SYSTEM "http://example.invalid/evil.dtd"><Project><Tasks/></Project>',
            'broken' => '<Project><Tasks>',
            'other' => '<html><body>Hallo</body></html>',
            'empty' => '',
        ];
        foreach ($files as $case => $xml) {
            try {
                (new MsProjectXmlImporter)->import($xml);
                $this->fail("Accepted: $case");
            } catch (InvalidImportFile) {
                $this->addToAssertionCount(1);
            }
        }
    }

    public function test_an_upload_becomes_a_new_project_with_its_plan(): void
    {
        $response = $this->actingAs($this->planner)->send($this->fixture())->assertCreated()
            ->assertJsonPath('project.name', 'Kita Sonnenweg')
            ->assertJsonPath('project.start_date', '2027-03-01')
            ->assertJsonPath('project.working_weekdays', [1, 2, 3, 4, 5, 6])
            ->assertJsonPath('imported', ['groups' => 4, 'tasks' => 8, 'milestones' => 1, 'links' => 7])
            ->assertJsonPath('warnings.0', ['code' => 'durations_rounded', 'detail' => 1]);
        $this->assertSame($response->json('project.schedules.0.id'), $response->json('schedule_id'));

        $schedule = Schedule::query()->with('project')->findOrFail($response->json('schedule_id'));
        $tasks = $schedule->tasks()->get()->keyBy('name');
        $this->assertCount(13, $tasks);
        $this->assertSame(7, $schedule->dependencies()->count());
        $this->assertSame($tasks['Erdgeschoss']->id, $tasks['Wände EG']->parent_id);
        $this->assertSame($tasks['Rohbau']->id, $tasks['Erdgeschoss']->parent_id);
        $this->assertSame([0, 1, 2], [$tasks['Bodenplatte']->position, $tasks['Wände EG']->position, $tasks['Decke über EG']->position]);
        $this->assertSame(100, $tasks['Bodenplatte']->progress_percent);
        $this->assertTrue($tasks['Übergabe an den Bauherrn']->is_contractual);
        $this->assertSame(1, $schedule->events()->where('type', 'plan.imported')->count());

        $calculator = app(ScheduleCalculator::class);
        $computed = (array) $calculator->present($calculator->calculate($schedule))['tasks'];
        // Bodenplatte Mon 1 to Fri 5 March (Saturdays are worked), two days of lag: Takto would start
        // the walls on the 9th. The file shows the 10th, and the file's dates stand.
        $this->assertSame('2027-03-01', $computed[$tasks['Bodenplatte']->id]['early_start']);
        $this->assertSame('2027-03-10', $computed[$tasks['Wände EG']->id]['early_start']);
        $this->assertSame('2027-03-10', $tasks['Wände EG']->start_date);
        $this->assertContains('dates_kept', array_column($response->json('warnings'), 'code'));
        $this->assertSame('2027-05-28', $computed[$tasks['Übergabe an den Bauherrn']->id]['early_start']);

        $this->actingAs($this->planner)->send($this->fixture(), 'plan.xml', ['name' => 'Kita, zweiter Versuch'])->assertCreated()->assertJsonPath('project.name', 'Kita, zweiter Versuch');
        $this->assertSame(2, Project::query()->where('organization_id', $this->org->id)->count());
    }

    public function test_the_calendar_of_the_file_becomes_the_calendar_of_the_project(): void
    {
        $plan = (new MsProjectXmlImporter)->import($this->fixture());
        $this->assertSame([['from' => '2027-04-05', 'to' => '2027-04-09', 'working' => false]], $plan->calendarExceptions);

        // More days: a worked Sunday, a holiday inside the break, three more free days after it (the Sunday changes nothing),
        // a rule that repeats (not read), and a day long before the plan.
        $more = '<Exception><TimePeriod><FromDate>2027-03-14T00:00:00</FromDate><ToDate>2027-03-14T23:59:00</ToDate></TimePeriod><DayWorking>1</DayWorking></Exception>'
            .'<Exception><TimePeriod><FromDate>2027-04-07T00:00:00</FromDate><ToDate>2027-04-07T23:59:00</ToDate></TimePeriod><DayWorking>0</DayWorking></Exception>'
            .'<Exception><TimePeriod><FromDate>2027-04-10T00:00:00</FromDate><ToDate>2027-04-12T23:59:00</ToDate></TimePeriod><DayWorking>0</DayWorking></Exception>'
            .'<Exception><Type>2</Type><TimePeriod><FromDate>2027-01-01T00:00:00</FromDate><ToDate>2030-01-01T23:59:00</ToDate></TimePeriod><DayWorking>0</DayWorking></Exception>'
            .'<Exception><TimePeriod><FromDate>2019-12-24T00:00:00</FromDate><ToDate>2019-12-24T23:59:00</ToDate></TimePeriod><DayWorking>0</DayWorking></Exception>';
        $response = $this->actingAs($this->planner)->send(str_replace('</Exceptions>', $more.'</Exceptions>', $this->fixture()))->assertCreated();
        $warnings = $this->byCode($response->json('warnings'));
        $this->assertSame([1, 1, 1], [$warnings['calendar_free'], $warnings['calendar_work'], $warnings['calendar_exceptions']]);

        $closures = Project::query()->findOrFail($response->json('project.id'))->closures()->orderBy('start_date')->get()
            ->map(fn ($closure) => [$closure->kind, $closure->start_date, $closure->end_date])->all();
        // One break: what overlaps or follows directly is joined, also across the free Sunday.
        $this->assertSame([['work', '2027-03-14', '2027-03-14'], ['pause', '2027-04-05', '2027-04-12']], $closures);
    }

    public function test_broken_files_are_refused(): void
    {
        $this->actingAs($this->planner);
        $this->send("\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1".str_repeat("\0", 64), 'plan.xml')->assertStatus(422)->assertJsonPath('message', 'invalid_mpp_file');
        $this->send($this->fixture(), 'Plan.MPP')->assertStatus(422)->assertJsonPath('message', 'invalid_mpp_file');
        $this->send('<Project><Tasks>')->assertStatus(422)->assertJsonPath('message', 'invalid_import_file');
        $this->send('<?xml version="1.0"?><!DOCTYPE Project [<!ENTITY x SYSTEM "file:///etc/passwd">]><Project><Title>&x;</Title><Tasks/></Project>')
            ->assertStatus(422)->assertJsonPath('message', 'invalid_import_file');
        $this->send('<Project><Tasks/></Project>')->assertStatus(422)->assertJsonPath('message', 'empty_import_file');
        $this->post(self::URL, [], ['Accept' => 'application/json'])->assertStatus(422)->assertJsonValidationErrors('file');

        $this->assertSame(0, Project::query()->count());
    }

    public function test_a_plan_that_runs_in_a_circle_is_refused_and_leaves_nothing_behind(): void
    {
        $task = fn (int $uid, int $before) => "<Task><UID>$uid</UID><Name>T$uid</Name><OutlineLevel>1</OutlineLevel><Duration>PT8H0M0S</Duration><PredecessorLink><PredecessorUID>$before</PredecessorUID><Type>1</Type></PredecessorLink></Task>";

        $this->actingAs($this->planner)->send('<Project><Tasks>'.$task(1, 2).$task(2, 1).'</Tasks></Project>')
            ->assertStatus(422)->assertJsonPath('message', 'dependency_cycle');
        $this->assertSame(0, Project::query()->count());
    }

    public function test_only_planners_of_the_organization_import(): void
    {
        $this->actingAs($this->member(Role::Viewer))->send($this->fixture())->assertStatus(403)->assertJsonPath('message', 'planner_required');
        $this->actingAs($this->member(Role::Editor))->send($this->fixture())->assertStatus(403);
        $this->actingAs($this->member(Role::Planner, external: true))->send($this->fixture())->assertStatus(403);
        $this->assertSame(0, Project::query()->count());
    }

    public function test_a_plan_with_two_thousand_tasks_is_imported_in_seconds(): void
    {
        $xml = '<Project><StartDate>2027-03-01T08:00:00</StartDate><Tasks>';
        for ($i = 1; $i <= 2000; $i++) {
            // A summary task every 20 entries, each task follows the one before in its group.
            $first = $i % 20 === 1;
            $xml .= "<Task><UID>$i</UID><Name>Vorgang $i</Name><OutlineLevel>".($first ? 1 : 2).'</OutlineLevel><Summary>'.($first ? 1 : 0).'</Summary><Duration>PT16H0M0S</Duration>'
                .(! $first && $i % 20 !== 2 ? '<PredecessorLink><PredecessorUID>'.($i - 1).'</PredecessorUID><Type>1</Type></PredecessorLink>' : '').'</Task>';
        }
        $started = microtime(true);
        $this->actingAs($this->planner)->send($xml.'</Tasks></Project>')->assertCreated()
            ->assertJsonPath('imported', ['groups' => 100, 'tasks' => 1900, 'milestones' => 0, 'links' => 1800]);

        $this->assertLessThan(15, microtime(true) - $started);
    }
}
