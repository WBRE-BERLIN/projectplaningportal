<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\ReportPhoto;
use App\Models\StatusReport;
use App\Support\Notifier;
use App\Support\ProjectRights;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Status reports from the site: text, photos, progress and what holds the work up. */
class StatusReportController extends Controller
{
    use ScopesToOrganization;

    public const MAX_PHOTOS = 6;

    public function __construct(private ScheduleChanges $changes, private Notifier $notifier) {}

    /** Every report of a schedule, newest first. Open to everyone who may read the schedule. */
    public function index(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $readable = $this->readableTaskIds($rights, $schedule);
        $reports = StatusReport::query()->where('schedule_id', $schedule->id)->with(['user', 'photos'])
            ->when($readable !== null, fn ($query) => $query->whereIn('task_id', $readable))
            ->orderByDesc('created_at')->orderByDesc('id')->get();

        return response()->json(['reports' => $reports->map(fn (StatusReport $report) => $report->toApi())]);
    }

    /** Writes a report on a task. Open to everyone who may report progress on it. */
    public function store(Request $request, string $taskId): JsonResponse
    {
        $membership = $this->membership($request);
        [$task, $schedule] = $this->findTask($membership, $taskId);
        $rights = $this->rights($membership, $schedule->project_id);
        abort_unless($rights->sees($task), 404);
        abort_unless($rights->allows(ProjectRights::reportRight($task), $task), 403, 'progress_not_allowed');
        abort_if($task->kind === TaskKind::Group, 422, 'invalid_report');

        $data = $request->validate([
            'text' => ['nullable', 'string', 'max:5000'],
            'reason' => ['nullable', Rule::in(StatusReport::REASONS)],
            'state' => ['nullable', Rule::in(StatusReport::STATES)],
            'progress_percent' => ['nullable', 'integer', 'min:0', 'max:100'],
            'photos' => ['sometimes', 'array', 'max:'.self::MAX_PHOTOS],
            // Checked by content, not by file name. The client scales photos down before sending.
            'photos.*' => ['file', 'mimetypes:image/jpeg,image/png,image/webp', 'max:8192'],
            // Given by a device that wrote the report without a connection.
            'client_id' => ['nullable', 'uuid'],
        ]);
        // Sent again because the first answer got lost: the report is already there.
        if (isset($data['client_id'])) {
            $known = StatusReport::withTrashed()->where('organization_id', $schedule->organization_id)->where('client_id', $data['client_id'])->first();
            if ($known !== null) {
                abort_if($known->user_id !== $request->user()->id || $known->task_id !== $task->id, 422, 'invalid_report');

                return response()->json(['report' => $known->load(['user', 'photos'])->toApi(), 'task' => $task->toApi()]);
            }
        }
        $text = trim((string) ($data['text'] ?? ''));
        $progress = isset($data['progress_percent']) ? (int) $data['progress_percent'] : null;
        $files = $request->file('photos', []);
        $state = $data['state'] ?? null;
        // A company that reports its work done does not close it: that is a notice for the planners to check.
        if (! $rights->confirms() && $progress === 100) {
            $state = 'finished';
        }
        if ($state === 'finished') {
            $progress = 100;
        }
        abort_if($text === '' && ($data['reason'] ?? null) === null && $state === null && $progress === null && $files === [], 422, 'invalid_report');
        abort_if($progress !== null && $task->kind === TaskKind::Milestone && ! in_array($progress, [0, 100], true), 422, 'invalid_progress');

        $stored = [];
        try {
            [$report] = $this->changes->apply($schedule, $request->user(), function () use ($task, $schedule, $request, $data, $text, $progress, $state, $files, &$stored) {
                $report = StatusReport::create([
                    'organization_id' => $schedule->organization_id,
                    'project_id' => $schedule->project_id,
                    'schedule_id' => $schedule->id,
                    'task_id' => $task->id,
                    'user_id' => $request->user()->id,
                    'text' => $text === '' ? null : $text,
                    'reason' => $data['reason'] ?? null,
                    'state' => $state,
                    'progress_percent' => $progress,
                    'client_id' => $data['client_id'] ?? null,
                ]);
                foreach ($files as $file) {
                    $extension = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'][$file->getMimeType()];
                    $path = $file->storeAs("reports/{$schedule->organization_id}/{$report->id}", Str::uuid7().'.'.$extension, 'local');
                    $stored[] = $path;
                    $report->photos()->create([
                        'organization_id' => $schedule->organization_id,
                        'path' => $path,
                        'mime' => $file->getMimeType(),
                        'size' => $file->getSize(),
                    ]);
                }
                $from = $task->progress_percent;
                if ($progress !== null) {
                    $task->update(['progress_percent' => $progress]);
                }

                return ['report.created', [
                    'id' => $report->id, 'task_id' => $task->id, 'reason' => $report->reason,
                    'photos' => count($files), 'progress' => $progress === null ? null : ['from' => $from, 'to' => $progress],
                ], $report];
            }, false);
        } catch (\Throwable $e) {
            // The database rolled back; files already written must not stay behind.
            Storage::disk('local')->delete($stored);
            throw $e;
        }

        $this->notifier->notify($this->notifier->planners($schedule->organization_id), $schedule->project, 'report.created', [
            'actor_name' => $request->user()->name,
            'task_id' => $task->id,
            'task_name' => $task->name,
            'reason' => $report->reason,
        ], $request->user());

        return response()->json(['report' => $report->load(['user', 'photos'])->toApi(), 'task' => $task->toApi()], 201);
    }

    /** Takes a report back: its author, or someone who plans. The photos go with it. */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->membership($request);
        $report = StatusReport::query()->where('organization_id', $membership->organization_id)->with('photos')->findOrFail($id);
        [$schedule, $rights] = $this->scheduleFor($request, $report->schedule_id);
        $this->mayRead($rights, $schedule, $report->task_id);
        $plans = ProjectRights::plans($membership);
        abort_unless($plans || $report->user_id === $request->user()->id, 403, 'report_not_yours');

        $this->changes->apply($schedule, $request->user(), function () use ($report) {
            $report->delete();

            return ['report.deleted', ['id' => $report->id, 'task_id' => $report->task_id], null];
        }, false);
        Storage::disk('local')->delete($report->photos->pluck('path')->all());
        $report->photos()->delete();

        return response()->json(null, 204);
    }

    /** A photo of a report. Readable by everyone who may read the schedule it belongs to. */
    public function photo(Request $request, string $id): StreamedResponse
    {
        $membership = $this->membership($request);
        $photo = ReportPhoto::query()->where('organization_id', $membership->organization_id)->whereHas('report')->with('report')->findOrFail($id);
        [$schedule, $rights] = $this->scheduleFor($request, $photo->report->schedule_id);
        $this->mayRead($rights, $schedule, $photo->report->task_id);
        abort_unless(Storage::disk('local')->exists($photo->path), 404);

        return Storage::disk('local')->response($photo->path, null, [
            'Content-Type' => $photo->mime,
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
