<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use ZipArchive;

class ExportTest extends TestCase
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
        $this->schedule = $this->postJson('/api/projects', ['name' => 'Wohnhaus Süd', 'number' => 'P-7', 'start_date' => '2027-03-01'])->json('schedules.0.id');
        $trade = $this->postJson('/api/trades', ['name' => 'Rohbau'])->json('trade.id');
        $group = $this->task(['kind' => 'group', 'name' => 'Erdgeschoss']);
        $a = $this->task(['kind' => 'task', 'name' => 'Bodenplatte', 'duration_days' => 5, 'trade_id' => $trade, 'parent_id' => $group]);
        $b = $this->task(['kind' => 'task', 'name' => 'Wände & Stützen <EG>', 'duration_days' => 3, 'parent_id' => $group]);
        $m = $this->task(['kind' => 'milestone', 'name' => 'Rohbau fertig', 'start_date' => '2027-03-09', 'is_contractual' => true]);
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $a, 'successor_id' => $b, 'lag_days' => 1])->assertCreated();
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $b, 'successor_id' => $m, 'type' => 'FF'])->assertCreated();
    }

    private function member(Role $role, ?Organization $org = null, bool $external = false): User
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

    /** @return list<list<string>> the cell texts of the first sheet, row by row */
    private function sheet(string $path): array
    {
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($path));
        $xml = simplexml_load_string((string) $zip->getFromName('xl/worksheets/sheet1.xml'));
        $rows = [];
        foreach ($xml->sheetData->row as $row) {
            // Empty cells are left out of the file, so the column comes from the cell reference (A … N).
            $cells = array_fill(0, 14, '');
            foreach ($row->c as $cell) {
                $cells[ord((string) $cell['r']) - ord('A')] = isset($cell->is) ? (string) $cell->is->t : (string) $cell->v;
            }
            $rows[] = $cells;
        }

        return $rows;
    }

    public function test_spreadsheet_lists_every_entry_with_calculated_values(): void
    {
        $response = $this->get("/api/schedules/{$this->schedule}/export.xlsx")->assertOk();
        $this->assertStringContainsString('Wohnhaus-Sued-Terminplan-', (string) $response->headers->get('Content-Disposition'));
        $this->assertStringEndsWith('.xlsx', (string) $response->headers->get('Content-Disposition'));

        $rows = $this->sheet($response->baseResponse->getFile()->getPathname());

        $this->assertSame('Bezeichnung', $rows[0][1]);
        $this->assertCount(5, $rows);
        $this->assertSame(['1', 'Erdgeschoss', 'Sammelvorgang'], array_slice($rows[1], 0, 3));
        $this->assertSame(['1.1', '    Bodenplatte', 'Vorgang', 'Rohbau'], array_slice($rows[2], 0, 4));
        // Bodenplatte Mon 1 – Fri 5, one day lag, walls Tue 9 – Thu 11; the milestone on the 9th is two days late.
        $this->assertSame('    Wände & Stützen <EG>', $rows[3][1]);
        $this->assertSame('1.1 EA +1 AT', $rows[3][10]);
        $this->assertSame('3', $rows[3][6]);
        $this->assertSame(['-2', '0', 'ja', '1.2 EE'], array_slice($rows[4], 7, 4));
        $this->assertSame('2', $rows[4][12]);
        // Dates are real dates: serial numbers of 2027-03-09 and 2027-03-11.
        $this->assertSame(['46455', '46457'], array_slice($rows[3], 4, 2));
        $this->assertSame('46455', $rows[4][11]);
        $this->assertSame(['Fortschritt (%)', '0'], [$rows[0][13], $rows[2][13]]);
    }

    public function test_pdf_is_rendered_in_both_formats(): void
    {
        foreach (['', '?format=a4', '?format=a3'] as $query) {
            $response = $this->get("/api/schedules/{$this->schedule}/export.pdf$query")->assertOk()->assertHeader('Content-Type', 'application/pdf');
            $this->assertStringStartsWith('%PDF-', $response->getContent());
            $this->assertGreaterThan(5000, strlen($response->getContent()));
        }
        $this->getJson("/api/schedules/{$this->schedule}/export.pdf?format=a0")->assertStatus(422);
    }

    public function test_pdf_continues_long_plans_on_further_pages(): void
    {
        for ($i = 0; $i < 60; $i++) {
            $this->task(['kind' => 'task', 'name' => "Vorgang $i", 'duration_days' => 2]);
        }

        $pdf = $this->get("/api/schedules/{$this->schedule}/export.pdf?format=a4")->assertOk()->getContent();

        $this->assertSame(3, preg_match_all('/\/Type\s*\/Page\b/', $pdf));
    }

    public function test_an_empty_schedule_can_be_exported(): void
    {
        $empty = $this->postJson('/api/projects', ['name' => 'Leer', 'start_date' => '2027-03-01'])->json('schedules.0.id');

        $this->get("/api/schedules/$empty/export.pdf")->assertOk();
        $rows = $this->sheet($this->get("/api/schedules/$empty/export.xlsx")->assertOk()->baseResponse->getFile()->getPathname());
        $this->assertCount(1, $rows);
    }

    public function test_readers_may_export_others_may_not(): void
    {
        $this->actingAs($this->member(Role::Viewer))->get("/api/schedules/{$this->schedule}/export.xlsx")->assertOk();
        $this->get("/api/schedules/{$this->schedule}/export.pdf")->assertOk();

        $this->actingAs($this->member(Role::Trade, external: true))->getJson("/api/schedules/{$this->schedule}/export.pdf")->assertNotFound();
        $this->actingAs($this->member(Role::Admin, Organization::create(['name' => 'Bau Zwei'])));
        $this->getJson("/api/schedules/{$this->schedule}/export.xlsx")->assertNotFound();
        $this->getJson("/api/schedules/{$this->schedule}/export.pdf")->assertNotFound();
    }

    public function test_export_colours_match_the_ui_kit(): void
    {
        $tokens = json_decode((string) file_get_contents(__DIR__.'/../../../../packages/ui/tokens.json'), true, flags: JSON_THROW_ON_ERROR);
        $light = [];
        foreach ($tokens['color']['tokens'] as $token) {
            $light[$token['name']] = $token['value']['light'];
        }

        foreach (config('takto.colors') as $name => $hex) {
            $expected = $light[$name];
            if (preg_match('/^\{(.+)\}$/', $expected, $reference)) {
                $expected = $light[$reference[1]];
            }
            $this->assertSame($expected, $hex, $name);
        }
        $this->assertCount(16, config('takto.colors'));
    }
}
