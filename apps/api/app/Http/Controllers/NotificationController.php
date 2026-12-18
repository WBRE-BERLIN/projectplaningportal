<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\UserNotification;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** A member's own notifications within the session's organization. */
class NotificationController extends Controller
{
    use ScopesToOrganization;

    public function index(Request $request): JsonResponse
    {
        $items = $this->mine($request)->orderByDesc('created_at')->orderByDesc('id')->limit(30)->get();

        return response()->json([
            'unread' => $this->mine($request)->whereNull('read_at')->count(),
            'notifications' => $items->map(fn (UserNotification $n) => $n->toApi()),
        ]);
    }

    /** Marks one notification as read, or all of them. */
    public function read(Request $request): JsonResponse
    {
        $data = $request->validate(['id' => ['sometimes', 'uuid']]);
        $this->mine($request)->whereNull('read_at')
            ->when(isset($data['id']), fn ($query) => $query->whereKey($data['id']))->update(['read_at' => now()]);

        return response()->json(null, 204);
    }

    /** Whether the signed-in user wants notifications by e-mail too. Applies to all organizations. */
    public function settings(Request $request): JsonResponse
    {
        $data = $request->validate(['notify_by_email' => ['required', 'boolean']]);
        $request->user()->update($data);

        return response()->json($data);
    }

    /** @return Builder<UserNotification> */
    private function mine(Request $request): Builder
    {
        return UserNotification::query()->where('organization_id', $this->membership($request)->organization_id)
            ->where('user_id', $request->user()->id);
    }
}
