<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Dependency;
use App\Models\Project;
use App\Models\Schedule;
use App\Models\Task;
use App\Models\Trade;
use App\Support\ScheduleCalculator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The projects as tiles: where each one stands, and its picture. The figures come from the
 * engine's result and from what was reported; nothing about dates is decided here.
 */
class ProjectOverviewController extends Controller
{
    use ScopesToOrganization;

    /** Content type => file extension of the pictures a tile takes. */
    public const IMAGE_MIMES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];

    public const IMAGE_MAX_KILOBYTES = 8192;

    /** Bars of the drawn mini plan, at most. */
    public const PREVIEW_BARS = 40;

    public function index(Request $request, ScheduleCalculator $calculator): JsonResponse
    {
        $membership = $this->membership($request);
        $projects = $this->visibleProjects($membership)->with('closures')->orderBy('name')->orderBy('id')->get();
        // A team's guest gets no figures: they would tell about tasks of others.
        $full = $projects->filter(fn (Project $project) => ! $this->rights($membership, $project->id)->ownOnly);

        // The live schedule of each project: the first that is not a variant.
        $schedules = Schedule::query()->where('organization_id', $membership->organization_id)
            ->whereIn('project_id', $projects->modelKeys())->whereNull('variant_of')
            ->orderBy('created_at')->orderBy('id')->get(['id', 'project_id'])
            ->unique('project_id')->keyBy('project_id')->toBase();
        $scheduleIds = $schedules->only($full->modelKeys())->pluck('id')->all();

        // Everything below is read once for all projects, never per project.
        $tasks = Task::query()->whereIn('schedule_id', $scheduleIds)->orderBy('position')->orderBy('id')
            ->get(['id', 'schedule_id', 'parent_id', 'kind', 'name', 'position', 'start_date', 'duration_days', 'is_contractual', 'trade_id', 'progress_percent', 'color'])
            ->groupBy('schedule_id');
        $dependencies = Dependency::query()->whereIn('schedule_id', $scheduleIds)->orderBy('id')->get()->groupBy('schedule_id');
        $tradeColors = $scheduleIds === [] ? collect() : Trade::query()->where('organization_id', $membership->organization_id)->pluck('color', 'id');
        // The newest report of each task; ids are UUID v7, so the highest is the newest.
        $latest = $scheduleIds === [] ? collect() : DB::table('status_reports')
            ->whereIn('id', DB::table('status_reports')->whereIn('schedule_id', $scheduleIds)->whereNull('deleted_at')->groupBy('task_id')->selectRaw('max(id)'))
            ->get(['task_id', 'state', 'reason'])->keyBy('task_id');
        $openTickets = $full->isEmpty() ? collect() : DB::table('tickets')->whereIn('project_id', $full->modelKeys())->whereNull('deleted_at')
            ->where('status', '!=', 'done')->groupBy('project_id')->selectRaw('project_id, count(*) as open')->pluck('open', 'project_id');

        return response()->json(['projects' => $projects->map(function (Project $project) use ($full, $schedules, $tasks, $dependencies, $tradeColors, $latest, $openTickets, $calculator) {
            $schedule = $schedules->get($project->id);
            $base = [
                'id' => $project->id,
                'name' => $project->name,
                'number' => $project->number,
                'start_date' => $project->start_date,
                'schedule_id' => $schedule?->id,
                'has_image' => $project->image_path !== null,
                'image_version' => $project->updated_at?->getTimestamp() ?? 0,
            ];
            if ($schedule === null || ! $full->contains('id', $project->id)) {
                return $base + ['finish' => null, 'tasks' => null, 'done' => null, 'progress_percent' => null, 'delayed' => null, 'open_tickets' => null,
                    'next_milestone' => null, 'deadline_overrun_days' => null, 'status' => null, 'preview' => []];
            }
            $schedule->setRelation('project', $project);
            $own = $tasks->get($schedule->id, collect());
            $result = $calculator->calculate($schedule, $own, $dependencies->get($schedule->id, collect()));

            return $base + $this->figures($own, $result, $latest, $tradeColors) + ['open_tickets' => (int) ($openTickets[$project->id] ?? 0)];
        })->values()]);
    }

    /**
     * @param  Collection<int, Task>  $tasks  the entries of one schedule, in their order
     * @param  array<string, mixed>  $result  the engine's result
     * @param  Collection<string, object>  $latest  task id => newest report
     * @param  Collection<string, int>  $tradeColors
     * @return array<string, mixed>
     */
    private function figures(Collection $tasks, array $result, Collection $latest, Collection $tradeColors): array
    {
        $computed = $result['ok'] ? collect($result['tasks'])->keyBy('id') : collect();
        $count = $done = $delayed = $overrun = $milestones = $reached = 0;
        $days = $doneDays = 0;
        $next = null;
        foreach ($tasks as $task) {
            $overrun = max($overrun, (int) ($computed[$task->id]['deadlineOverrunDays'] ?? 0));
            if ($task->kind === TaskKind::Milestone) {
                $milestones++;
                $date = $computed[$task->id]['earlyStart'] ?? null;
                if ($task->progress_percent >= 100) {
                    $reached++;
                } elseif ($date !== null && ($next === null || $date < $next['date'])) {
                    $next = ['name' => $task->name, 'date' => $date];
                }
            }
            if ($task->kind !== TaskKind::Task) {
                continue;
            }
            $count++;
            // Weighted by duration, as ProgressRollup does for a group.
            $weight = max(1, (int) $task->duration_days);
            $days += $weight;
            $doneDays += $weight * $task->progress_percent / 100;
            if ($task->progress_percent >= 100) {
                $done++;

                continue;
            }
            // As the client reads a stand: a report from before states existed names only a cause, that is a disruption.
            $report = $latest->get($task->id);
            $state = $report === null ? null : ($report->state ?? ($report->reason !== null ? 'disruption' : null));
            if ($state === 'delay' || $state === 'disruption') {
                $delayed++;
            }
        }

        return [
            'finish' => $result['ok'] ? $result['projectFinish'] : null,
            'tasks' => $count,
            'done' => $done,
            'progress_percent' => match (true) {
                $days > 0 => (int) round($doneDays / $days * 100),
                $milestones > 0 => (int) round($reached / $milestones * 100),
                default => 0,
            },
            'delayed' => $delayed,
            'next_milestone' => $next,
            'deadline_overrun_days' => $overrun,
            'status' => $overrun > 0 ? 'late' : ($delayed > 0 ? 'warn' : 'ok'),
            'preview' => $this->preview($tasks, $computed, $tradeColors),
        ];
    }

    /**
     * The plan in a few bars: the top entries and what is directly below them; a large plan only its top entries.
     *
     * @param  Collection<int, Task>  $tasks
     * @param  Collection<string, array<string, mixed>>  $computed
     * @param  Collection<string, int>  $tradeColors
     * @return list<array{start: string, finish: string, color: ?int, level: int}>
     */
    private function preview(Collection $tasks, Collection $computed, Collection $tradeColors): array
    {
        $children = $tasks->filter(fn (Task $task) => $task->kind !== TaskKind::Milestone)->groupBy(fn (Task $task) => $task->parent_id ?? '');
        $rows = [];
        foreach ($children->get('', []) as $top) {
            $rows[] = [$top, 0];
            foreach ($children->get($top->id, []) as $child) {
                $rows[] = [$child, 1];
            }
        }
        if (count($rows) > self::PREVIEW_BARS) {
            $rows = array_values(array_filter($rows, fn (array $row) => $row[1] === 0));
        }
        $bars = [];
        foreach ($rows as [$task, $level]) {
            $dates = $computed[$task->id] ?? null;
            if ($dates === null || $dates['earlyStart'] === null || $dates['earlyFinish'] === null) {
                continue;
            }
            $color = $task->kind === TaskKind::Group ? null : ($task->color ?? ($task->trade_id !== null ? $tradeColors[$task->trade_id] ?? null : null));
            $bars[] = ['start' => $dates['earlyStart'], 'finish' => $dates['earlyFinish'], 'color' => $color === null ? null : (int) $color, 'level' => $level];
            if (count($bars) === self::PREVIEW_BARS) {
                break;
            }
        }

        return $bars;
    }

    public function storeImage(Request $request, string $id): JsonResponse
    {
        $project = $this->findProject($this->requirePlanner($request), $id);
        $request->validate([
            // Checked by content, not by the name of the file.
            'image' => ['required', 'file', 'mimetypes:'.implode(',', array_keys(self::IMAGE_MIMES)), 'max:'.self::IMAGE_MAX_KILOBYTES],
        ]);
        $upload = $request->file('image');
        $old = $project->image_path;
        $path = $upload->storeAs("project-images/{$project->organization_id}", $project->id.'.'.self::IMAGE_MIMES[(string) $upload->getMimeType()], 'local');
        abort_if($path === false, 500, 'upload_failed');
        $project->forceFill(['image_path' => $path, 'updated_at' => now()])->save();
        if ($old !== null && $old !== $path) {
            Storage::disk('local')->delete($old);
        }

        return response()->json(['has_image' => true, 'image_version' => $project->updated_at->getTimestamp()]);
    }

    public function destroyImage(Request $request, string $id): JsonResponse
    {
        $project = $this->findProject($this->requirePlanner($request), $id);
        if ($project->image_path !== null) {
            $path = $project->image_path;
            $project->forceFill(['image_path' => null])->save();
            Storage::disk('local')->delete($path);
        }

        return response()->json(null, 204);
    }

    /** The picture itself. Readable by everyone who sees the project. */
    public function showImage(Request $request, string $id): StreamedResponse
    {
        $project = $this->findProject($this->membership($request), $id);
        abort_if($project->image_path === null || ! Storage::disk('local')->exists($project->image_path), 404);
        $mime = array_search(pathinfo($project->image_path, PATHINFO_EXTENSION), self::IMAGE_MIMES, true);

        return Storage::disk('local')->response($project->image_path, null, [
            'Content-Type' => $mime ?: 'application/octet-stream',
            // The address carries the version, so the browser may keep the picture.
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
