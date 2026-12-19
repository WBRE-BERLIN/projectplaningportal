<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Imports\ImportedSchedule;
use App\Imports\InvalidImportFile;
use App\Imports\MsProjectXmlImporter;
use App\Models\Project;
use App\Models\Schedule;
use App\Support\PlanWriter;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

/** Plans from other programs. Every import makes a new project; nothing existing is changed. */
class ImportController extends Controller
{
    use ScopesToOrganization;

    public const MAX_KILOBYTES = 20 * 1024;

    /** The first bytes of the binary container Microsoft Project saves .mpp files in. */
    private const OLE_MAGIC = "\xD0\xCF\x11\xE0";

    public function __construct(private ScheduleChanges $changes, private PlanWriter $writer) {}

    /** A new project with one schedule from Microsoft Project's XML format. */
    public function msProject(Request $request, MsProjectXmlImporter $importer): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $data = $request->validate([
            'file' => ['required', 'file', 'max:'.self::MAX_KILOBYTES],
            'name' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);
        /** @var UploadedFile $upload */
        $upload = $data['file'];
        $content = (string) file_get_contents($upload->getRealPath());
        // The binary format cannot be read here; the client explains how to save it as XML.
        abort_if(str_starts_with($content, self::OLE_MAGIC) || in_array(strtolower($upload->getClientOriginalExtension()), ['mpp', 'mpt'], true), 422, 'mpp_not_supported');

        try {
            $imported = $importer->import($content);
        } catch (InvalidImportFile) {
            abort(422, 'invalid_import_file');
        }
        unset($content);
        abort_if($imported->entries === [], 422, 'empty_import_file');

        $name = trim((string) ($data['name'] ?? '')) ?: ($imported->name ?? trim(pathinfo($upload->getClientOriginalName(), PATHINFO_FILENAME)));
        $project = DB::transaction(function () use ($membership, $request, $imported, $name) {
            // Like a project made by hand: the calendar starts with the defaults, a first schedule exists.
            $project = Project::create([
                'organization_id' => $membership->organization_id,
                'name' => mb_substr($name !== '' ? $name : __('planning.default_schedule'), 0, 255),
                'start_date' => $imported->startDate ?? now()->toDateString(),
                ...($imported->workingWeekdays === null ? [] : ['working_weekdays' => implode('', $imported->workingWeekdays)]),
            ]);
            $schedule = $project->schedules()->create(['organization_id' => $membership->organization_id, 'name' => __('planning.default_schedule')]);
            $this->changes->apply($schedule, $request->user(), fn (Schedule $schedule) => [
                'plan.imported',
                ['source' => 'msproject', ...$imported->counts()],
                $this->write($schedule, $imported),
            ]);

            return $project;
        });
        $project->load(['schedules', 'closures']);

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
            'warnings' => $imported->warnings,
        ], 201);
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
}
