<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Imports\InvalidImportFile;
use App\Imports\Mpp\CompoundFile;
use App\Imports\Mpp\MppReader;
use App\Imports\MsProjectMppImporter;
use App\Imports\MsProjectXmlImporter;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\Project;
use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

/**
 * Microsoft Project's own file format (.mpp). The fixture is a real plan of 101 tasks with every
 * text removed (names are "Vorgang <number>"); what is expected of it was read with MPXJ.
 */
class MppImportTest extends TestCase
{
    use RefreshDatabase;

    private function bytes(): string
    {
        return (string) file_get_contents(base_path('tests/Fixtures/msproject/plan.mpp'));
    }

    public function test_the_reader_finds_every_task_and_link_as_the_reference_does(): void
    {
        $expected = json_decode((string) file_get_contents(base_path('tests/Fixtures/msproject/plan.mpp.expected.json')), true);
        $reader = new MppReader($this->bytes());

        $this->assertSame($expected['start'], $reader->startDate);
        $this->assertSame(480, $reader->minutesPerDay);
        $this->assertCount(count($expected['tasks']), $reader->tasks);
        foreach ($expected['tasks'] as $i => $task) {
            $read = $reader->tasks[$i];
            $this->assertEqualsWithDelta($task['minutes'], $read['minutes'], 0.6, "duration of {$task['uid']}");
            unset($task['minutes']);
            $this->assertEquals($task, array_intersect_key($read, $task), "task {$task['uid']}");
        }
        $links = array_map(fn (array $l) => ['predecessor' => $l['predecessor'], 'successor' => $l['successor'], 'type' => $l['type'], 'lag_minutes' => round($l['lag_tenths'] / 10, 1)], $reader->links);
        $sort = fn (array $a, array $b) => [$a['successor'], $a['predecessor']] <=> [$b['successor'], $b['predecessor']];
        usort($links, $sort);
        usort($expected['links'], $sort);
        $this->assertEquals($expected['links'], $links);
    }

    public function test_the_importer_gives_the_plan_in_taktos_terms_and_says_what_it_does_not_read(): void
    {
        $imported = (new MsProjectMppImporter(new MsProjectXmlImporter))->import($this->bytes());

        $this->assertSame(['groups' => 10, 'tasks' => 82, 'milestones' => 9, 'links' => 83], $imported->counts());
        $this->assertSame('2024-07-04', $imported->startDate);
        $this->assertContains(['code' => 'mpp_not_read', 'detail' => 1], $imported->warnings);
        // Parents come before their children and every link connects two entries.
        $refs = [];
        foreach ($imported->entries as $entry) {
            $this->assertTrue($entry['parent'] === null || isset($refs[$entry['parent']]));
            $refs[$entry['ref']] = true;
        }
        foreach ($imported->links as $link) {
            $this->assertTrue(isset($refs[$link['predecessor']], $refs[$link['successor']]));
        }
    }

    public function test_an_uploaded_mpp_file_becomes_a_project(): void
    {
        $org = Organization::create(['name' => 'Bau Eins']);
        $planner = User::factory()->create();
        Membership::create(['organization_id' => $org->id, 'user_id' => $planner->id, 'role' => Role::Planner, 'is_external' => false]);

        $answer = $this->actingAs($planner)->post('/api/projects/import/msproject', ['file' => UploadedFile::fake()->createWithContent('Neubau.mpp', $this->bytes())], ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonPath('project.name', 'Neubau')->assertJsonPath('imported.tasks', 82)->assertJsonPath('imported.links', 83);

        $this->assertSame(101, Task::query()->where('schedule_id', $answer->json('schedule_id'))->count());
        $this->getJson('/api/schedules/'.$answer->json('schedule_id'))->assertOk()->assertJsonPath('computed.ok', true);
    }

    public function test_other_and_older_files_are_refused_with_a_reason(): void
    {
        $org = Organization::create(['name' => 'Bau Eins']);
        $planner = User::factory()->create();
        Membership::create(['organization_id' => $org->id, 'user_id' => $planner->id, 'role' => Role::Planner, 'is_external' => false]);
        $send = fn (string $bytes) => $this->actingAs($planner)->post('/api/projects/import/msproject', ['file' => UploadedFile::fake()->createWithContent('plan.mpp', $bytes)], ['Accept' => 'application/json']);

        // A file of Project 2007 or older says so in its format name.
        $send(str_replace('MSProject.MPP14', 'MSProject.MPP12', $this->bytes()))->assertStatus(422)->assertJsonPath('message', 'mpp_old_format');
        // Another kind of compound file, and no compound file at all.
        $send(str_replace('MSProject.MPP14', 'Word.Document.8', $this->bytes()))->assertStatus(422)->assertJsonPath('message', 'invalid_mpp_file');
        $send('not a project file')->assertStatus(422)->assertJsonPath('message', 'invalid_mpp_file');
        $send(substr($this->bytes(), 0, 3000))->assertStatus(422)->assertJsonPath('message', 'invalid_mpp_file');
        $this->assertSame(0, Project::query()->count());
    }

    /** A damaged or hostile file must end in InvalidImportFile or in a plan, never in an error or a loop. */
    public function test_damaged_files_never_break_the_reader(): void
    {
        $bytes = $this->bytes();
        $length = strlen($bytes);
        mt_srand(20261219);
        $started = microtime(true);
        for ($round = 0; $round < 400; $round++) {
            $copy = $bytes;
            if ($round % 4 === 0) {
                $copy = substr($copy, 0, mt_rand(0, $length));
            }
            for ($i = 0, $n = mt_rand(1, 40); $i < $n; $i++) {
                // Mostly in the first sectors and the tables, where the structure lives.
                $at = mt_rand(0, 3) === 0 ? mt_rand(0, max(0, strlen($copy) - 1)) : mt_rand(0, min(strlen($copy), 4096) - 1);
                if ($at < strlen($copy)) {
                    $copy[$at] = chr(mt_rand(0, 255));
                }
            }
            try {
                $reader = new MppReader($copy);
                $this->assertIsArray($reader->tasks);
            } catch (InvalidImportFile) {
                $this->addToAssertionCount(1);
            }
        }
        $this->assertLessThan(60, microtime(true) - $started);
    }

    public function test_the_container_reader_lists_and_reads_streams(): void
    {
        $file = new CompoundFile($this->bytes());

        $this->assertTrue($file->has('   114/TBkndTask/FixedData'));
        $this->assertFalse($file->has('   114/TBkndTask'));
        $this->assertContains('TBkndTask', $file->children('   114'));
        $this->assertStringContainsString('MSProject.MPP14', $file->stream("\x01CompObj"));
        $this->expectException(InvalidImportFile::class);
        $file->stream('nothing/here');
    }
}
