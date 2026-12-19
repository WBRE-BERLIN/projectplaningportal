<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\ScheduleEvent;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Working in the same schedule at the same time, without a WebSocket: clients ask every few
 * seconds what changed since the version they know and who else has the schedule open.
 */
class LiveController extends Controller
{
    use ScopesToOrganization;

    /** Seconds after which a member who stopped asking no longer counts as present. */
    public const PRESENT_FOR = 20;

    public function show(Request $request, string $scheduleId): JsonResponse
    {
        $membership = $this->membership($request);
        $schedule = $this->findSchedule($membership, $scheduleId);
        $since = (int) ($request->validate(['since' => ['sometimes', 'integer', 'min:0']])['since'] ?? $schedule->version);
        $me = $request->user()->id;
        // A team that is not shown the whole plan does not learn who else works in it.
        $whole = $this->rights($membership, $schedule->project_id)->wholePlan;

        DB::table('schedule_presence')->updateOrInsert(
            ['schedule_id' => $schedule->id, 'user_id' => $me],
            ['organization_id' => $schedule->organization_id, 'seen_at' => now()],
        );

        $present = DB::table('schedule_presence')->where('schedule_id', $schedule->id)->where('user_id', '!=', $me)
            ->where('seen_at', '>=', now()->subSeconds(self::PRESENT_FOR))->pluck('user_id');
        // The newest changes by others since the client's version; enough to say who changed something.
        $events = ScheduleEvent::query()->where('schedule_id', $schedule->id)->where('version', '>', $since)
            ->orderByDesc('version')->limit(20)->get();
        $names = User::query()->whereIn('id', $present->merge($events->pluck('user_id'))->filter()->unique())->pluck('name', 'id');

        return response()->json([
            'version' => $schedule->version,
            'viewers' => ($whole ? $present : collect())->map(fn (string $id) => ['id' => $id, 'name' => $names[$id] ?? ''])->values(),
            'changes' => $events->reverse()->values()->map(fn (ScheduleEvent $event) => [
                'version' => $event->version,
                'type' => $event->type,
                'by_me' => $event->user_id === $me,
                'user_name' => $event->user_id === null || ! $whole ? null : ($names[$event->user_id] ?? null),
            ]),
        ]);
    }
}
