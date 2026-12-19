<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\TaskSuggestion;
use App\Models\User;
use App\Support\FollowUps;
use App\Support\StandardFollowUps;
use App\Support\TaskNames;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SuggestionTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
        $this->actingAs($this->planner);
    }

    private function member(Role $role, ?Organization $org = null, bool $external = false): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    /** A project whose plan is a chain of the given names; a name that starts with ~ is a waiting time. */
    private function plan(string $project, array $names, int $days = 3): string
    {
        $schedule = $this->postJson('/api/projects', ['name' => $project, 'start_date' => '2027-03-01'])->assertCreated()->json('schedules.0.id');
        $before = null;
        foreach ($names as $name) {
            $waiting = str_starts_with($name, '~');
            $id = $this->postJson("/api/schedules/{$schedule}/tasks", ['kind' => 'task', 'name' => ltrim($name, '~'), 'duration_days' => $days, 'is_waiting' => $waiting])->assertCreated()->json('task.id');
            if ($before !== null) {
                $this->postJson("/api/schedules/{$schedule}/dependencies", ['predecessor_id' => $before, 'successor_id' => $id, 'type' => 'FS', 'lag_days' => 0])->assertCreated();
            }
            $before = $id;
        }

        return $schedule;
    }

    /** @return list<string> */
    private function next(string $name): array
    {
        return array_column($this->getJson('/api/suggestions/next?name='.urlencode($name))->assertOk()->json('suggestions'), 'name');
    }

    public function test_names_are_compared_without_place_number_and_brackets(): void
    {
        $this->assertSame('estrich', TaskNames::key('Estrich 2. OG (Haus A)'));
        $this->assertSame('estrich', TaskNames::key('  ESTRICH EG'));
        $this->assertSame('wände stützen unterzüge', TaskNames::key('Wände/Stützen/Unterzüge 3.OG'));
        $this->assertSame('einbringen estrich', TaskNames::key('Einbringen Estrich - BT 3'));
        $this->assertSame('', TaskNames::key('12.03. (EG)'));
        // Every standard entry has names that survive.
        foreach (StandardFollowUps::all() as $entry) {
            $this->assertNotSame('', $entry['after_key'], $entry['after_name']);
            $this->assertNotSame('', $entry['name_key'], $entry['name']);
            $this->assertNotSame($entry['after_key'], $entry['name_key'], $entry['name']);
        }
    }

    public function test_the_standard_list_answers_out_of_the_box(): void
    {
        $this->assertSame(['Trockenzeit Estrich'], $this->next('Estrich 1. OG'));
        // A longer name that contains a standard one.
        $this->assertSame(['Trockenzeit Estrich'], $this->next('Zementestrich Estrich Wohnungen'));
        $this->assertSame([], $this->next('Ganz etwas anderes'));
        $first = $this->getJson('/api/suggestions/next?name=Estrich')->json('suggestions.0');
        $this->assertSame(['standard', true, 20, 'FS', null], [$first['source'], $first['is_waiting'], $first['duration_days'], $first['link_type'], $first['id']]);

        // The standard trade is found by its name once the organization has it.
        $this->postJson('/api/trades/standard')->assertSuccessful();
        $boden = $this->getJson('/api/suggestions/next?name=Trockenzeit Estrich')->json('suggestions.0');
        $this->assertSame('Bodenbelag', $boden['name']);
        $this->assertNotNull($boden['trade_id']);
    }

    public function test_the_plans_of_the_organization_teach_what_follows(): void
    {
        $this->plan('Haus 1', ['Estrich EG', 'Belegreife messen', 'Parkett EG'], 4);
        $this->plan('Haus 2', ['Estrich 1. OG', 'Belegreife messen', 'Parkett 1. OG'], 6);
        // Seen once only: not learned.
        $this->plan('Haus 3', ['Estrich', 'Sonderfall']);

        $this->postJson('/api/suggestions/learn')->assertOk()->assertJsonPath('learned', 2);
        $learned = TaskSuggestion::query()->where('source', 'learned')->orderBy('after_key')->get();
        $this->assertSame([['belegreife messen', 'parkett', 2, 2], ['estrich', 'belegreife messen', 2, 2]], $learned->map(fn ($row) => [$row->after_key, $row->name_key, $row->uses, $row->projects])->all());
        $this->assertSame(6, $learned[1]->duration_days);
        $this->assertNotNull($this->org->refresh()->suggestions_learned_at);

        // Learned comes before standard.
        $this->assertSame(['Belegreife messen', 'Trockenzeit Estrich'], $this->next('Estrich DG'));
        // Learning again replaces, it does not add.
        $this->postJson('/api/suggestions/learn')->assertOk();
        $this->assertSame(2, TaskSuggestion::query()->where('source', 'learned')->count());

        $list = $this->getJson('/api/suggestions')->assertOk()->json('suggestions');
        $this->assertSame('learned', $list[0]['source']);
        $this->assertGreaterThan(40, count($list));
    }

    public function test_own_entries_come_first_and_can_hide_others(): void
    {
        $own = $this->postJson('/api/suggestions', ['after_name' => 'Estrich', 'name' => 'Feuchte messen', 'duration_days' => 1])->assertCreated()->json('suggestion');
        $this->assertSame(['own', 'Feuchte messen', 'FS', 0, false], [$own['source'], $own['name'], $own['link_type'], $own['lag_days'], $own['hidden']]);
        $this->assertSame(['Feuchte messen', 'Trockenzeit Estrich'], $this->next('Estrich EG'));

        // The same pair again changes the entry instead of adding one.
        $this->postJson('/api/suggestions', ['after_name' => 'Estrich (alle)', 'name' => 'Feuchte messen', 'duration_days' => 2])->assertCreated()->assertJsonPath('suggestion.id', $own['id']);
        $this->assertSame(1, TaskSuggestion::query()->count());

        // Hide the standard one.
        $hidden = $this->postJson('/api/suggestions', ['after_name' => 'Estrich', 'name' => 'Trockenzeit Estrich', 'hidden' => true])->assertCreated()->json('suggestion.id');
        $this->assertSame(['Feuchte messen'], $this->next('Estrich EG'));
        $this->assertSame(['Feuchte messen'], $this->next('Fließestrich Estrich'));
        $standardStill = array_filter($this->getJson('/api/suggestions')->json('suggestions'), fn ($row) => $row['source'] === 'standard' && $row['after_name'] === 'Estrich');
        $this->assertSame([], $standardStill);

        $this->putJson("/api/suggestions/{$own['id']}", ['after_name' => 'Estrich', 'name' => 'Feuchte messen', 'duration_days' => 3, 'is_waiting' => true, 'link_type' => 'SS', 'lag_days' => 2])
            ->assertOk()->assertJsonPath('suggestion.duration_days', 3)->assertJsonPath('suggestion.is_waiting', true)->assertJsonPath('suggestion.link_type', 'SS');
        $this->deleteJson("/api/suggestions/{$hidden}")->assertOk();
        $this->assertSame(['Feuchte messen', 'Trockenzeit Estrich'], $this->next('Estrich'));

        $this->postJson('/api/suggestions', ['after_name' => '(EG)', 'name' => 'X'])->assertStatus(422);
        $this->postJson('/api/suggestions', ['after_name' => 'Estrich', 'name' => 'Y', 'trade_id' => '01900000-0000-7000-8000-000000000000'])->assertStatus(422);
    }

    public function test_suggestions_belong_to_one_organization_and_to_its_members(): void
    {
        $id = $this->postJson('/api/suggestions', ['after_name' => 'Estrich', 'name' => 'Feuchte messen'])->assertCreated()->json('suggestion.id');

        $other = Organization::create(['name' => 'Bau Zwei']);
        $this->actingAs($this->member(Role::Planner, $other));
        $this->assertSame(['Trockenzeit Estrich'], $this->next('Estrich'));
        $this->putJson("/api/suggestions/{$id}", ['after_name' => 'Estrich', 'name' => 'Anders'])->assertNotFound();
        $this->deleteJson("/api/suggestions/{$id}")->assertNotFound();
        FollowUps::learn($other->id);
        $this->assertSame(1, TaskSuggestion::query()->where('organization_id', $this->org->id)->count());

        // Readers and guests get none; editors read, planners write.
        $this->actingAs($this->member(Role::Viewer));
        $this->getJson('/api/suggestions/next?name=Estrich')->assertForbidden();
        $this->actingAs($this->member(Role::Planner, external: true));
        $this->getJson('/api/suggestions')->assertForbidden();
        $this->actingAs($this->member(Role::Editor));
        $this->getJson('/api/suggestions/next?name=Estrich')->assertOk();
        $this->postJson('/api/suggestions', ['after_name' => 'Estrich', 'name' => 'Neu'])->assertForbidden();
        $this->postJson('/api/suggestions/learn')->assertForbidden();
    }
}
