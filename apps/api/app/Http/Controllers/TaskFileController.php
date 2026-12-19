<?php

namespace App\Http\Controllers;

use App\Enums\TaskKind;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\TaskFile;
use App\Support\ProjectRights;
use App\Support\ScheduleChanges;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Files on the entries of a plan: whoever reads the plan reads them, whoever edits entries attaches and removes them. */
class TaskFileController extends Controller
{
    use ScopesToOrganization;

    public function __construct(private ScheduleChanges $changes) {}

    /** Every file of a schedule, oldest first. */
    public function index(Request $request, string $scheduleId): JsonResponse
    {
        [$schedule, $rights] = $this->scheduleFor($request, $scheduleId);
        $readable = $this->readableTaskIds($rights, $schedule);
        $files = TaskFile::query()->where('schedule_id', $schedule->id)->whereHas('task')->with('user')
            ->when($readable !== null, fn ($query) => $query->whereIn('task_id', $readable))->orderBy('created_at')->orderBy('id')->get();

        return response()->json(['files' => $files->map(fn (TaskFile $file) => $file->toApi())]);
    }

    public function store(Request $request, string $taskId): JsonResponse
    {
        [$task, $schedule] = $this->taskFor($request, $taskId, 'files.add');
        abort_if($task->kind === TaskKind::Group, 422, 'invalid_file');
        $request->validate([
            // Checked by content, not by the name of the file.
            'file' => ['required', 'file', 'mimetypes:'.implode(',', array_keys(TaskFile::MIMES)), 'max:'.TaskFile::MAX_KILOBYTES],
        ]);
        abort_if(TaskFile::query()->where('task_id', $task->id)->count() >= TaskFile::MAX_PER_TASK, 422, 'too_many_files');
        $upload = $request->file('file');
        $mime = (string) $upload->getMimeType();
        $name = Str::limit(trim(basename(str_replace('\\', '/', (string) $upload->getClientOriginalName()))) ?: 'Datei', 250, '');

        $path = null;
        try {
            [$file] = $this->changes->apply($schedule, $request->user(), function () use ($task, $schedule, $request, $upload, $mime, $name, &$path) {
                $path = $upload->storeAs("task-files/{$schedule->organization_id}/{$task->id}", Str::uuid7().'.'.TaskFile::MIMES[$mime], 'local');
                $file = TaskFile::create([
                    'organization_id' => $schedule->organization_id,
                    'schedule_id' => $schedule->id,
                    'task_id' => $task->id,
                    'user_id' => $request->user()->id,
                    'name' => $name,
                    'path' => $path,
                    'mime' => $mime,
                    'size' => $upload->getSize(),
                ]);

                return ['file.added', ['id' => $file->id, 'task_id' => $task->id, 'name' => $name], $file];
            }, false);
        } catch (\Throwable $e) {
            // The database rolled back; a file already written must not stay behind.
            if ($path !== null) {
                Storage::disk('local')->delete($path);
            }
            throw $e;
        }

        return response()->json(['file' => $file->load('user')->toApi()], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->membership($request);
        $file = TaskFile::query()->where('organization_id', $membership->organization_id)->whereHas('task')->with('task')->findOrFail($id);
        [$schedule, $rights] = $this->scheduleFor($request, $file->schedule_id);
        abort_unless($rights->sees($file->task), 404);
        // Removing takes the right to add; somebody who only reports removes what they added themselves.
        $rights->require('files.add', $file->task);
        abort_unless($rights->allows(ProjectRights::editRight($file->task->kind), $file->task) || $file->user_id === $request->user()->id, 403, 'not_allowed');

        $this->changes->apply($schedule, $request->user(), function () use ($file) {
            $file->delete();

            return ['file.removed', ['id' => $file->id, 'task_id' => $file->task_id, 'name' => $file->name], null];
        }, false);
        Storage::disk('local')->delete($file->path);

        return response()->json(null, 204);
    }

    /** The file itself. Readable by everyone who may read the schedule it belongs to. */
    public function show(Request $request, string $id): StreamedResponse
    {
        $membership = $this->membership($request);
        $file = TaskFile::query()->where('organization_id', $membership->organization_id)->whereHas('task')->findOrFail($id);
        [$schedule, $rights] = $this->scheduleFor($request, $file->schedule_id);
        $this->mayRead($rights, $schedule, $file->task_id);
        abort_unless(Storage::disk('local')->exists($file->path), 404);

        return Storage::disk('local')->response($file->path, $file->name, [
            'Content-Type' => $file->mime,
            'Cache-Control' => 'private, max-age=3600',
            'X-Content-Type-Options' => 'nosniff',
        ], in_array($file->mime, TaskFile::INLINE, true) ? 'inline' : 'attachment');
    }
}
