<?php

namespace App\Support;

use App\Models\Membership;
use App\Models\Project;
use App\Models\Schedule;
use App\Models\Task;
use App\Models\Trade;
use App\Models\User;
use App\Scheduling\WorkCalendar;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * A project to try the plan with: a block of flats with three storeys above a basement, put
 * together from the standard sequences and the standard trades. Lengths are rules of thumb.
 * Nothing here calculates dates: the entries carry links, the engine places them.
 */
class ExampleProject
{
    public const NAME = 'Beispielprojekt Wohnhaus';

    /** Working days between the calculated end and the contractual handover: tight, but kept. */
    public const HANDOVER_BUFFER_DAYS = 5;

    private const STOREYS = ['KG', 'EG', '1. OG', '2. OG'];

    private const FLOORS_WITH_FLATS = ['EG', '1. OG', '2. OG'];

    /** Working days between the start of one flat and the next, so the trades move through the house. */
    private const FLAT_STAGGER_DAYS = 5;

    /** Usual crew sizes, for the capacity view. */
    private const WORKERS = [
        'Erdbau' => 3, 'Rohbau' => 6, 'Zimmerer' => 4, 'Dachdecker' => 4, 'Fenster' => 3, 'Fassade' => 5, 'Elektro' => 2, 'Sanitär' => 2,
        'Innenputz' => 3, 'Estrich' => 3, 'Trockenbau' => 3, 'Fliesen' => 2, 'Maler' => 2, 'Bodenbelag' => 2, 'Tischler' => 2, 'Außenanlagen' => 4,
    ];

    /** @var list<array<string, mixed>> */
    private array $rows = [];

    /** @var list<array<string, mixed>> */
    private array $links = [];

    /** @var Collection<string, Trade> by lower-case name */
    private Collection $trades;

    private string $organizationId;

    public function __construct(private ScheduleChanges $changes, private PlanWriter $writer, private ScheduleCalculator $calculator) {}

    /** @param  string|null  $startDate  YYYY-MM-DD; the next Monday if not given */
    public function create(Membership $membership, User $user, ?string $startDate = null): Project
    {
        $startDate ??= Carbon::now()->startOfDay()->next(Carbon::MONDAY)->toDateString();
        $this->organizationId = $membership->organization_id;

        return DB::transaction(function () use ($user, $startDate) {
            $project = Project::create(['organization_id' => $this->organizationId, 'name' => self::NAME, 'start_date' => $startDate]);
            $schedule = $project->schedules()->create(['organization_id' => $this->organizationId, 'name' => __('planning.default_schedule')]);
            $this->trades = Trade::query()->where('organization_id', $this->organizationId)->get()->keyBy(fn (Trade $trade) => mb_strtolower($trade->name));
            $this->rows = [];
            $this->links = [];
            $this->build($startDate);

            $this->changes->apply($schedule, $user, function (Schedule $schedule) {
                $ids = $this->writer->insert($schedule, $this->rows, $this->links);
                $this->fixHandover($schedule, $ids['handover']);

                return ['tasks.created', ['ids' => array_values($ids)], $ids];
            });

            return $project;
        });
    }

    /** The whole plan as rows and links for PlanWriter. */
    private function build(string $startDate): void
    {
        $this->milestone('start', null, 'Baubeginn', ['start_date' => $startDate, 'extra' => ['progress_percent' => 100]]);

        // Site set-up and earthworks. The first entries are under way, so the plan shows progress.
        $this->group('site', null, 'Baustelleneinrichtung und Erdbau');
        $this->chain('site', [
            ['site.setup', 'Baustelle einrichten', 'Rohbau', 3, ['Bauzaun und Zufahrt', 'Container und Baustrom', 'Kran aufstellen'], 100],
            ['site.topsoil', 'Oberboden abtragen', 'Erdbau', 2, [], 100],
            ['site.pit', 'Baugrube ausheben', 'Erdbau', 6, ['Aushub', 'Böschung sichern', 'Planum herstellen'], 50],
            ['site.drains', 'Grundleitungen verlegen', 'Sanitär', 3, [], 0],
            ['site.slab', 'Bodenplatte', 'Rohbau', 6, ['Sauberkeitsschicht', 'Dämmung und Folie', 'Bewehren', 'Betonieren'], 0],
            ['site.cure', 'Aushärtezeit Bodenplatte', null, 3, [], 0],
        ], after: 'start');

        // Shell: one storey after the other.
        $this->group('shell', null, 'Rohbau');
        $before = 'site.cure';
        foreach (self::STOREYS as $index => $storey) {
            $this->group("shell.$index", 'shell', $storey);
            $before = $this->sequence('Rohbau Regelgeschoss', "shell.$index", $before);
        }
        $this->milestone('shell.done', 'shell', 'Rohbau fertig');
        $this->link($before, 'shell.done');

        $this->group('roof', null, 'Dach');
        $roof = $this->sequence('Steildach', 'roof', 'shell.done');
        $this->milestone('roof.tight', 'roof', 'Dach dicht');
        $this->link($roof, 'roof.tight');

        // Windows go in while the roof is built; the scaffold comes once they are in.
        $this->group('facade', null, 'Fassade');
        $this->chain('facade', [['facade.windows', 'Fenster und Außentüren', 'Fenster', 8, ['Aufmaß prüfen', 'Einbauen', 'Anschlüsse abdichten'], 0]], after: 'shell.done');
        $facade = $this->sequence('Fassade mit Wärmedämmung', 'facade', 'facade.windows');
        $this->link('roof.tight', $this->first('Fassade mit Wärmedämmung', 'facade'));

        // Fit-out: flat after flat, storey after storey, each a few days behind the one before.
        $this->group('fit', null, 'Ausbau');
        $ends = [];
        $flatBefore = null;
        foreach (self::FLOORS_WITH_FLATS as $floorIndex => $floor) {
            $this->group("fit.$floorIndex", 'fit', $floor);
            foreach ([1, 2] as $number) {
                $flat = "fit.$floorIndex.$number";
                $this->group($flat, "fit.$floorIndex", "Wohnung $number");
                $this->group("$flat.rooms", $flat, 'Zimmer und Flur');
                $this->group("$flat.bath", $flat, 'Bad');
                $ends[] = $this->sequence('Innenausbau Wohnung', "$flat.rooms", 'roof.tight');
                $first = $this->first('Innenausbau Wohnung', "$flat.rooms");
                $this->link('facade.windows', $first);
                if ($flatBefore !== null) {
                    $this->link($flatBefore, $first, 'SS', self::FLAT_STAGGER_DAYS);
                }
                $flatBefore = $first;
                // The bath starts once the stud walls of the flat stand.
                $ends[] = $this->sequence('Bad', "$flat.bath", $first);
            }
        }

        $this->group('outside', null, 'Außenanlagen');
        $this->chain('outside', [
            ['outside.supply', 'Hausanschlüsse', 'Erdbau', 5, ['Wasser und Abwasser', 'Strom', 'Telekommunikation'], 0],
            ['outside.ground', 'Gelände modellieren', 'Außenanlagen', 4, [], 0],
            ['outside.paths', 'Wege und Stellplätze', 'Außenanlagen', 8, ['Unterbau', 'Einfassungen', 'Pflaster verlegen'], 0],
            ['outside.plants', 'Pflanzarbeiten', 'Außenanlagen', 4, [], 0],
        ], after: $facade);

        $this->group('finish', null, 'Fertigstellung');
        $this->chain('finish', [
            ['finish.inspection', 'Begehung und Mängelliste', null, 2, ['Wohnungen', 'Treppenhaus und Keller', 'Außenanlagen'], 0],
            ['finish.defects', 'Mängel beseitigen', null, 5, [], 0],
            ['finish.clean', 'Endreinigung', null, 2, [], 0],
        ], after: 'outside.plants');
        foreach ($ends as $end) {
            $this->link($end, 'finish.inspection');
        }
        $this->milestone('handover', null, 'Übergabe', ['is_contractual' => true, 'extra' => ['is_end' => true], 'steps' => [
            ['text' => 'Abnahmeprotokoll unterschrieben', 'done' => false],
            ['text' => 'Schlüssel übergeben', 'done' => false],
            ['text' => 'Unterlagen und Pläne übergeben', 'done' => false],
        ]]);
        $this->link('finish.clean', 'handover');
    }

    /**
     * Gives the handover its contractual date: a few working days after the end the engine
     * calculates for everything before it.
     */
    private function fixHandover(Schedule $schedule, string $handoverId): void
    {
        $result = $this->calculator->calculate($schedule);
        $early = collect($result['tasks'])->firstWhere('id', $handoverId)['earlyStart'];
        $day = WorkCalendar::parseDay($early);
        $calendar = new WorkCalendar($schedule->project->calendar(), $day);
        Task::query()->whereKey($handoverId)->update(['start_date' => $calendar->dateOf($calendar->indexOnOrAfter($day) + self::HANDOVER_BUFFER_DAYS)]);
    }

    private function group(string $ref, ?string $parent, string $name): void
    {
        $this->rows[] = ['ref' => $ref, 'parent' => $parent, 'kind' => 'group', 'name' => $name];
    }

    /** @param  array<string, mixed>  $more */
    private function milestone(string $ref, ?string $parent, string $name, array $more = []): void
    {
        $this->rows[] = ['ref' => $ref, 'parent' => $parent, 'kind' => 'milestone', 'name' => $name, ...$more];
    }

    private function link(string $from, string $to, string $type = 'FS', int $lag = 0): void
    {
        $this->links[] = ['predecessor' => $from, 'successor' => $to, 'type' => $type, 'lag_days' => $lag];
    }

    /**
     * Tasks one after the other; a task without a trade whose name speaks of a time is a waiting time.
     *
     * @param  list<array{0: string, 1: string, 2: ?string, 3: int, 4: list<string>, 5: int}>  $tasks  ref, name, trade, days, steps, progress
     */
    private function chain(string $parent, array $tasks, string $after): void
    {
        foreach ($tasks as [$ref, $name, $trade, $days, $steps, $progress]) {
            $this->task($ref, $parent, $name, $trade, $days, $steps, str_contains($name, 'zeit'), $progress);
            $this->link($after, $ref);
            $after = $ref;
        }
    }

    /**
     * Places a standard sequence in a group, as SequenceController::standard reads the list:
     * a package follows the main package before it, `parallel` starts with the one before.
     *
     * @return string ref of the last main package
     */
    private function sequence(string $name, string $parent, string $after): string
    {
        $main = null;
        foreach ($this->items($name) as $index => $pack) {
            $ref = "$parent#$index";
            $this->task($ref, $parent, $pack[0], $pack[1], $pack[2], $pack['steps'] ?? [], $pack['wait'] ?? false, 0);
            if (($pack['parallel'] ?? false) && $index > 0) {
                $this->link("$parent#".($index - 1), $ref, 'SS');

                continue;
            }
            $this->link($main === null ? $after : "$parent#$main", $ref);
            $main = $index;
        }

        return "$parent#$main";
    }

    /** Ref of the first package of a sequence placed in the group. */
    private function first(string $name, string $parent): string
    {
        return "$parent#".array_key_first($this->items($name));
    }

    /** @return list<array<int|string, mixed>> */
    private function items(string $name): array
    {
        return collect(StandardSequences::LIST)->firstWhere('name', $name)['items'];
    }

    /** @param  list<string>  $steps */
    private function task(string $ref, string $parent, string $name, ?string $trade, int $days, array $steps, bool $waiting, int $progress): void
    {
        $this->rows[] = [
            'ref' => $ref,
            'parent' => $parent,
            'kind' => 'task',
            'name' => $name,
            'start_date' => null,
            'duration_days' => $days,
            'trade_id' => $waiting || $trade === null ? null : $this->trade($trade),
            'is_waiting' => $waiting,
            'workers' => $waiting || $trade === null ? null : (self::WORKERS[$trade] ?? null),
            // Steps count as done as far as the task is: all of a finished one, the first half of one under way.
            'steps' => array_map(fn (string $text, int $at) => ['text' => $text, 'done' => $progress > 0 && ($at + 1) * 100 <= $progress * count($steps)], $steps, array_keys($steps)),
            'extra' => ['progress_percent' => $progress],
        ];
    }

    /** The organization's trade of that name; a missing one is created from the standard list. */
    private function trade(string $name): string
    {
        $key = mb_strtolower($name);
        if (! $this->trades->has($key)) {
            $from = collect(StandardTrades::LIST)->firstWhere('name', $name);
            $this->trades->put($key, Trade::create([
                'organization_id' => $this->organizationId,
                'name' => $name,
                'color' => $from['color'] ?? 1,
                'waiting_name' => $from['waiting'][0] ?? null,
                'waiting_days' => $from['waiting'][1] ?? null,
            ]));
        }

        return $this->trades->get($key)->id;
    }
}
