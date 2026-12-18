<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ScopesToOrganization;
use App\Models\Task;
use App\Models\Trade;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** The organization's list of trades (Gewerke). */
class TradeController extends Controller
{
    use ScopesToOrganization;

    public function index(Request $request): JsonResponse
    {
        $membership = $this->membership($request);

        return response()->json([
            'trades' => Trade::query()->where('organization_id', $membership->organization_id)
                ->orderBy('name')->orderBy('id')->get()->map(fn (Trade $trade) => $trade->toApi()),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $data = $this->validated($request, $membership->organization_id, required: true);
        // Without a choice, take the colour used least so far.
        $data['color'] ??= $this->leastUsedColor($membership->organization_id);

        $trade = Trade::create($data + ['organization_id' => $membership->organization_id]);

        return response()->json(['trade' => $trade->toApi()], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $trade = Trade::query()->where('organization_id', $membership->organization_id)->findOrFail($id);
        $trade->update($this->validated($request, $membership->organization_id, required: false, except: $trade->id));

        return response()->json(['trade' => $trade->toApi()]);
    }

    /** Deletes a trade; tasks that carried it are left without one. */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $this->requirePlanner($request);
        $trade = Trade::query()->where('organization_id', $membership->organization_id)->findOrFail($id);

        DB::transaction(function () use ($trade) {
            // The trade is only marked as deleted, so the foreign key does not clear this by itself.
            Task::query()->where('trade_id', $trade->id)->update(['trade_id' => null]);
            $trade->delete();
        });

        return response()->json(null, 204);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, string $organizationId, bool $required, ?string $except = null): array
    {
        $data = $request->validate([
            'name' => [$required ? 'required' : 'sometimes', 'string', 'max:100'],
            'color' => ['sometimes', 'integer', 'between:1,'.Trade::COLORS],
        ]);
        if (isset($data['name'])) {
            $data['name'] = trim($data['name']);
            $taken = Trade::query()->where('organization_id', $organizationId)->where('name', $data['name'])
                ->when($except, fn ($query) => $query->whereKeyNot($except))->exists();
            abort_if($taken, 422, 'trade_exists');
        }

        return $data;
    }

    private function leastUsedColor(string $organizationId): int
    {
        $used = Trade::query()->where('organization_id', $organizationId)->pluck('color')->countBy();
        $best = 1;
        for ($color = 1; $color <= Trade::COLORS; $color++) {
            if ($used->get($color, 0) < $used->get($best, 0)) {
                $best = $color;
            }
        }

        return $best;
    }
}
