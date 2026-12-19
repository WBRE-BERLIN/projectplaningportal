<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Imports\ImportedSchedule;
use App\Imports\InvalidImportFile;
use App\Imports\MsProjectMppImporter;
use App\Imports\MsProjectXmlImporter;
use App\Models\Dependency;
use App\Models\Project;
use App\Models\Schedule;
use App\Models\Task;
use App\Support\FollowUps;
use App\Support\PlanWriter;
use App\Support\ScheduleCalculator;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

/** Plans from other programs. Every import makes a new project; nothing existing is changed. */
class ImportController extends Controller
{
    use ScopesToOrganization;

    public const MAX_KILOBYTES = 96 * 1024;

    /** Days of the file's calendar are taken up to this long after its last entry starts. */
    private const CALENDAR_YEARS_AFTER = 3;

    private const MAX_CALENDAR_PERIODS = 300;

    /** The first bytes of the binary container Microsoft Project saves .mpp files in. */
    private const OLE_MAGIC = "\xD0\xCF\x11\xE0";

    public function __construct(private ScheduleChanges $changes, private PlanWriter $writer, private ScheduleCalculator $calculator) {}

    /** A new project with one schedule from Microsoft Project: its XML format or its own file (.mpp, Project 2010 and later). */
    public function msProject(Request $request, MsProjectXmlImporter $importer, MsProjectMppImporter $mpp): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $data = $request->validate([
            'file' => ['required', 'file', 'max:'.self::MAX_KILOBYTES],
            'name' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);
        /** @var UploadedFile $upload */
        $upload = $data['file'];
        // Large plans need room and time; a host that forbids this keeps its own limits.
        if (self::bytes((string) ini_get('memory_limit')) < 768 * 1024 * 1024 && ini_get('memory_limit') !== '-1') {
            @ini_set('memory_limit', '768M');
        }
        @set_time_limit(180);
        $content = (string) file_get_contents($upload->getRealPath());
        $binary = str_starts_with($content, self::OLE_MAGIC) || in_array(strtolower($upload->getClientOriginalExtension()), ['mpp', 'mpt'], true);

        try {
            $imported = $binary ? $mpp->import($content) : $importer->import($content);
        } catch (InvalidImportFile $e) {
            // What the client can explain: an older Project, a password, or a file that is not readable at all.
            abort(422, match (true) {
                ! $binary => 'invalid_import_file',
                in_array($e->getMessage(), ['mpp_old_format', 'mpp_password'], true) => $e->getMessage(),
                default => 'invalid_mpp_file',
            });
        }
        unset($content);
        abort_if($imported->entries === [], 422, 'empty_import_file');

        $name = trim((string) ($data['name'] ?? '')) ?: ($imported->name ?? trim(pathinfo($upload->getClientOriginalName(), PATHINFO_FILENAME)));
        $dates = [];
        $project = DB::transaction(function () use ($membership, $request, $imported, $name, &$dates) {
            // Like a project made by hand: the calendar starts with the defaults, a first schedule exists.
            $project = Project::create([
                'organization_id' => $membership->organization_id,
                'name' => mb_substr($name !== '' ? $name : __('planning.default_schedule'), 0, 255),
                // Not later than the first entry of the file: the plan must not be pushed as a whole.
                'start_date' => min(array_filter([$imported->startDate, ...array_column($imported->entries, 'file_start')]) ?: [now()->toDateString()]),
                ...($imported->workingWeekdays === null ? [] : ['working_weekdays' => implode('', $imported->workingWeekdays)]),
            ]);
            $dates = $this->keepCalendar($project, $imported);
            $schedule = $project->schedules()->create(['organization_id' => $membership->organization_id, 'name' => __('planning.default_schedule')]);
            $this->changes->apply($schedule, $request->user(), function (Schedule $schedule) use ($imported, &$dates) {
                $dates = [...$dates, ...$this->keepFileDates($schedule, $imported, $this->write($schedule, $imported))];

                return ['plan.imported', ['source' => 'msproject', ...$imported->counts()], null];
            });

            return $project;
        });
        $project->load(['schedules', 'closures']);
        // The new plan adds to what the organization's suggestions know. Never a reason for the import to fail.
        rescue(fn () => FollowUps::learn($membership->organization_id), report: true);

        return response()->json([
            'project' => [
                'id' => $project->id,
                'name' => $project->name,
                'number' => $project->number,
                'start_date' => $project->start_date,
                ...$project->calendarToApi(),
                'schedules' => $project->schedules->map(fn ($s) => ['id' => $s->id, 'name' => $s->name, 'variant_of' => $s->variant_of, 'description' => $s->description])->values(),
            ],
            'schedule_id' => $project->schedules->first()->id,
            'imported' => $imported->counts(),
            'warnings' => [...$imported->warnings, ...$dates],
        ], 201);
    }

    /**
     * The days of the file's calendar that differ from its week become the project's non-working
     * periods and extra working days. Only what lies near the plan is taken: files carry holiday
     * lists that begin many years earlier.
     *
     * @return list<array{code: string, detail: int}>
     */
    private function keepCalendar(Project $project, ImportedSchedule $imported): array
    {
        if ($imported->calendarExceptions === []) {
            return [];
        }
        $starts = array_filter(array_column($imported->entries, 'file_start'));
        $from = $project->start_date;
        $until = gmdate('Y-m-d', strtotime(($starts === [] ? $from : max($starts)).' UTC') + self::CALENDAR_YEARS_AFTER * 365 * 86400);

        // Day by day, so that overlapping entries of the file end up as one period. Work wins.
        $days = [];
        foreach ([false, true] as $working) {
            foreach ($imported->calendarExceptions as $exception) {
                if ($exception['working'] !== $working || $exception['to'] < $from || $exception['from'] > $until) {
                    continue;
                }
                $last = strtotime(min($exception['to'], $until).' UTC');
                for ($day = strtotime(max($exception['from'], $from).' UTC'); $day <= $last; $day += 86400) {
                    $days[gmdate('Y-m-d', $day)] = $working;
                }
            }
        }
        ksort($days);
        $weekdays = array_flip($project->workingWeekdays());
        $periods = [];
        $open = null;
        foreach ($days as $date => $working) {
            $worked = isset($weekdays[(int) gmdate('N', strtotime($date.' UTC'))]);
            // A free day on a weekend, or a working day in the week, changes nothing.
            if ($working === $worked) {
                // A weekend inside a break keeps the break in one piece.
                continue;
            }
            $kind = $working ? 'work' : 'pause';
            if ($open !== null && $periods[$open]['kind'] === $kind && self::adjoins($periods[$open]['end_date'], $date, $weekdays, $kind)) {
                $periods[$open]['end_date'] = $date;
            } else {
                $periods[] = ['kind' => $kind, 'start_date' => $date, 'end_date' => $date];
                $open = count($periods) - 1;
            }
        }
        $kept = array_slice($periods, 0, self::MAX_CALENDAR_PERIODS);
        foreach ($kept as $period) {
            $project->closures()->create($period + [
                'organization_id' => $project->organization_id,
                'name' => __($period['kind'] === 'work' ? 'planning.import.extra_working_day' : 'planning.import.non_working'),
            ]);
        }
        $project->unsetRelation('closures');

        $counts = array_count_values(array_column($kept, 'kind'));

        return array_values(array_filter([
            ['code' => 'calendar_free', 'detail' => $counts['pause'] ?? 0],
            ['code' => 'calendar_work', 'detail' => $counts['work'] ?? 0],
            ['code' => 'calendar_left_out', 'detail' => count($periods) - count($kept)],
        ], fn (array $warning) => $warning['detail'] > 0));
    }

    /**
     * Whether a period that ends on `$end` simply goes on with `$date`: the next day, or the next
     * working day for a break (so that a weekend does not split it).
     *
     * @param  array<int, int>  $weekdays  ISO weekdays that are worked, as keys
     */
    private static function adjoins(string $end, string $date, array $weekdays, string $kind): bool
    {
        $day = strtotime($end.' UTC') + 86400;
        $target = strtotime($date.' UTC');
        while ($kind === 'pause' && $day < $target && ! isset($weekdays[(int) gmdate('N', $day)])) {
            $day += 86400;
        }

        return $day === $target;
    }

    /**
     * The file's own dates stand: where Takto would start an entry earlier than the file shows it
     * (a manually planned task, a link on a summary task, a holiday Takto's calendar does not have),
     * the day of the file becomes its earliest start. Links still push it later.
     *
     * @param  array<string, string>  $ids  ref => id
     * @return list<array{code: string, detail: int}> what was kept, and what Takto still has later than the file
     */
    private function keepFileDates(Schedule $schedule, ImportedSchedule $imported, array $ids): array
    {
        $wanted = [];
        $begun = [];
        foreach ($imported->entries as $entry) {
            if (($entry['file_start'] ?? null) !== null && isset($ids[$entry['ref']])) {
                $wanted[$ids[$entry['ref']]] = $entry['file_start'];
                $begun[$ids[$entry['ref']]] = $entry['progress_percent'] > 0;
            }
        }
        $starts = fn (): array => array_column($this->calculator->calculate($schedule)['tasks'] ?? [], 'earlyStart', 'id');
        $kept = [];
        $freed = 0;
        // Freeing one entry can let the next one run early, so this is repeated until nothing moves.
        for ($round = 0; $round < 8; $round++) {
            $early = [];
            $loose = [];
            foreach ($starts() as $id => $start) {
                if (! isset($wanted[$id]) || $start === null || $start === $wanted[$id]) {
                    continue;
                }
                if ($start < $wanted[$id]) {
                    $early[] = $id;
                } elseif ($begun[$id]) {
                    // Work that has begun happened when the file says, whatever its predecessors do.
                    $loose[] = $id;
                }
            }
            if ($early === [] && $loose === []) {
                break;
            }
            foreach (array_chunk($loose, 500) as $chunk) {
                $freed += Dependency::query()->where('schedule_id', $schedule->id)->whereIn('successor_id', $chunk)->delete();
            }
            foreach ([...$early, ...$loose] as $id) {
                Task::query()->whereKey($id)->update(['start_date' => $wanted[$id]]);
                $kept[$id] = true;
            }
        }
        $kept = count($kept);
        $later = 0;
        foreach ($starts() as $id => $start) {
            $later += isset($wanted[$id]) && $start !== null && $start > $wanted[$id] ? 1 : 0;
        }

        return array_values(array_filter([
            $freed > 0 ? ['code' => 'links_of_begun_work', 'detail' => $freed] : null,
            $kept > 0 ? ['code' => 'dates_kept', 'detail' => $kept] : null,
            $later > 0 ? ['code' => 'dates_later', 'detail' => $later] : null,
        ]));
    }

    /** @return array<string, string> ref => id */
    private function write(Schedule $schedule, ImportedSchedule $imported): array
    {
        $rows = array_map(fn (array $entry) => [
            'ref' => $entry['ref'],
            'parent' => $entry['parent'],
            'kind' => $entry['kind'],
            'name' => $entry['name'],
            'start_date' => $entry['start_date'],
            'duration_days' => $entry['duration_days'],
            'is_contractual' => $entry['is_contractual'],
            'extra' => ['progress_percent' => $entry['progress_percent']],
        ], $imported->entries);

        // Checks parents and link ends and rejects a plan that cannot be calculated (422 dependency_cycle).
        return $this->writer->insert($schedule, $rows, $imported->links);
    }

    private static function bytes(string $limit): int
    {
        $number = (int) $limit;

        return match (strtolower(substr(trim($limit), -1))) {
            'g' => $number * 1024 ** 3,
            'm' => $number * 1024 ** 2,
            'k' => $number * 1024,
            default => $number,
        };
    }
}
