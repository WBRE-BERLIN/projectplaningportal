<?php

namespace App\Http\Controllers;

use App\Enums\Role;
use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Membership;
use App\Models\Project;
use App\Models\Task;
use App\Models\Ticket;
use App\Models\Trade;
use App\Models\User;
use App\Support\Notifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Tickets of a project. Who edits tasks writes and changes tickets. An external member with the
 * role "trade" sees the tickets of the trade of their share (all, if the share names none) and
 * may set their status. Everyone else who sees the project reads.
 */
class TicketController extends Controller
{
    use ScopesToOrganization;

    public function __construct(private Notifier $notifier) {}

    public function index(Request $request, string $projectId): JsonResponse
    {
        $membership = $this->membership($request);
        $project = $this->findProject($membership, $projectId);
        $onlyTrade = $this->projectAccess($membership, $project->id)?->trade_id;
        $tickets = Ticket::query()->where('project_id', $project->id)
            ->when($onlyTrade !== null, fn ($query) => $query->where('trade_id', $onlyTrade))
            ->orderBy('created_at')->orderBy('id')->get();

        return response()->json([
            'tickets' => $tickets->map(fn (Ticket $ticket) => $ticket->toApi()),
            'access' => ['can_edit' => $membership->role->canEditTasks(), 'can_set_status' => $this->maySetStatus($membership)],
        ]);
    }

    public function store(Request $request, string $projectId): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $project = $this->findProject($membership, $projectId);
        $data = $request->validate(['kind' => ['required', Rule::in(Ticket::KINDS)], 'title' => ['required', 'string', 'max:255'], ...$this->rules()]);
        $this->checkReferences($project, $data);

        $ticket = Ticket::create($data + [
            'organization_id' => $project->organization_id,
            'project_id' => $project->id,
            'status' => 'open',
            'created_by' => $request->user()->id,
        ]);
        $this->announce($project, $ticket, $request->user());

        return response()->json(['ticket' => $ticket->toApi()], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $membership = $this->membership($request);
        $ticket = Ticket::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $project = $this->findProject($membership, $ticket->project_id);
        $onlyTrade = $this->projectAccess($membership, $project->id)?->trade_id;
        abort_if($onlyTrade !== null && $ticket->trade_id !== $onlyTrade, 404);

        $status = ['status' => ['sometimes', Rule::in(Ticket::STATUSES)]];
        if ($membership->role->canEditTasks()) {
            $data = $request->validate(['kind' => ['sometimes', Rule::in(Ticket::KINDS)], 'title' => ['sometimes', 'string', 'max:255'], ...$this->rules(), ...$status]);
            $this->checkReferences($project, $data);
        } else {
            abort_unless($this->maySetStatus($membership), 403, 'editor_required');
            $data = $request->validate($status);
        }

        $wasDone = $ticket->status === 'done';
        $oldTrade = $ticket->trade_id;
        $ticket->fill($data);
        if ($ticket->isDirty('status')) {
            $ticket->done_at = $ticket->status === 'done' ? now() : null;
        }
        $ticket->save();

        if ($ticket->trade_id !== $oldTrade) {
            $this->announce($project, $ticket, $request->user());
        }
        if (! $wasDone && $ticket->status === 'done' && $ticket->created_by !== null) {
            $this->notifier->notify(User::query()->whereKey($ticket->created_by)->get(), $project, 'ticket.done', [
                'actor_name' => $request->user()->name,
                'ticket_id' => $ticket->id,
                'ticket_title' => $ticket->title,
            ], $request->user());
        }

        return response()->json(['ticket' => $ticket->toApi()]);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->requireEditor($request);
        $ticket = Ticket::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $this->findProject($membership, $ticket->project_id);
        $ticket->delete();

        return response()->json(null, 204);
    }

    private function maySetStatus(Membership $membership): bool
    {
        return $membership->role->canEditTasks() || ($membership->is_external && $membership->role === Role::Trade);
    }

    /** @return array<string, array<int, mixed>> */
    private function rules(): array
    {
        return [
            'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'trade_id' => ['sometimes', 'nullable', 'uuid'],
            'task_id' => ['sometimes', 'nullable', 'uuid'],
            'due_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        ];
    }

    /** @param  array<string, mixed>  $data */
    private function checkReferences(Project $project, array $data): void
    {
        if (($data['trade_id'] ?? null) !== null) {
            abort_unless(Trade::query()->where('organization_id', $project->organization_id)->whereKey($data['trade_id'])->exists(), 422, 'invalid_trade');
        }
        if (($data['task_id'] ?? null) !== null) {
            $inProject = Task::query()->whereKey($data['task_id'])->whereIn('schedule_id', $project->schedules()->pluck('id'))->exists();
            abort_unless($inProject, 422, 'invalid_task');
        }
    }

    private function announce(Project $project, Ticket $ticket, User $actor): void
    {
        $this->notifier->notify($this->notifier->tradeMembers($project, $ticket->trade_id), $project, 'ticket.assigned', [
            'ticket_id' => $ticket->id,
            'ticket_title' => $ticket->title,
        ], $actor);
    }
}
