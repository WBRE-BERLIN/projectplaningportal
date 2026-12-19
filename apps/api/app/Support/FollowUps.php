<?php

namespace App\Support;

use App\Models\Organization;
use App\Models\TaskSuggestion;
use App\Models\Trade;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * What usually follows a task, from three sources, in this order: the organization's own
 * entries, what was learned from its plans, and the standard list. An own entry replaces a
 * learned or standard one for the same pair of names, or hides it.
 */
class FollowUps
{
    /** A pair has to be seen this often before it counts as learned. */
    public const MIN_USES = 2;

    /** Learned entries kept per name. */
    public const PER_NAME = 8;

    /**
     * Counts, in the organization's valid plans, which task follows which, and replaces the
     * learned entries with the result.
     *
     * @return int how many pairs were learned
     */
    public static function learn(string $organizationId): int
    {
        $tasks = [];
        $rows = DB::table('tasks')
            ->join('schedules', 'schedules.id', '=', 'tasks.schedule_id')
            ->where('tasks.organization_id', $organizationId)
            ->whereNull('tasks.deleted_at')->whereNull('schedules.deleted_at')->whereNull('schedules.variant_of')
            ->where('tasks.kind', 'task')
            ->select('tasks.id', 'tasks.name', 'tasks.duration_days', 'tasks.is_waiting', 'tasks.trade_id', 'schedules.project_id')
            ->cursor();
        foreach ($rows as $row) {
            $key = TaskNames::key($row->name);
            if (mb_strlen($key) >= 3) {
                $tasks[$row->id] = [$key, TaskNames::tidy($row->name), (int) $row->duration_days, (bool) $row->is_waiting, $row->trade_id, $row->project_id];
            }
        }

        /** @var array<string, array<string, array{uses: int, projects: array<string, true>, types: array<string, int>, lags: list<int>, days: list<int>, waiting: int, trades: array<string, int>, after: array<string, int>, names: array<string, int>}>> $pairs */
        $pairs = [];
        $links = DB::table('dependencies')
            ->join('schedules', 'schedules.id', '=', 'dependencies.schedule_id')
            ->where('dependencies.organization_id', $organizationId)
            ->whereNull('dependencies.deleted_at')->whereNull('schedules.deleted_at')->whereNull('schedules.variant_of')
            ->select('dependencies.predecessor_id', 'dependencies.successor_id', 'dependencies.type', 'dependencies.lag_days')
            ->cursor();
        foreach ($links as $link) {
            $before = $tasks[$link->predecessor_id] ?? null;
            $after = $tasks[$link->successor_id] ?? null;
            if ($before === null || $after === null || $before[0] === $after[0]) {
                continue;
            }
            $pair = &$pairs[$before[0]][$after[0]];
            $pair ??= ['uses' => 0, 'projects' => [], 'types' => [], 'lags' => [], 'days' => [], 'waiting' => 0, 'trades' => [], 'after' => [], 'names' => []];
            $pair['uses']++;
            $pair['projects'][$after[5]] = true;
            $pair['types'][$link->type] = ($pair['types'][$link->type] ?? 0) + 1;
            $pair['lags'][] = (int) $link->lag_days;
            $pair['days'][] = $after[2];
            $pair['waiting'] += $after[3] ? 1 : 0;
            if ($after[4] !== null) {
                $pair['trades'][$after[4]] = ($pair['trades'][$after[4]] ?? 0) + 1;
            }
            $pair['after'][$before[1]] = ($pair['after'][$before[1]] ?? 0) + 1;
            $pair['names'][$after[1]] = ($pair['names'][$after[1]] ?? 0) + 1;
            unset($pair);
        }
        unset($tasks);

        $trades = Trade::query()->where('organization_id', $organizationId)->pluck('id')->flip();
        $now = now();
        $insert = [];
        foreach ($pairs as $afterKey => $followers) {
            $followers = array_filter($followers, fn (array $pair) => $pair['uses'] >= self::MIN_USES);
            uasort($followers, fn (array $a, array $b) => [count($b['projects']), $b['uses']] <=> [count($a['projects']), $a['uses']]);
            foreach (array_slice($followers, 0, self::PER_NAME, true) as $nameKey => $pair) {
                $trade = self::most($pair['trades']);
                $type = self::most($pair['types']) ?? 'FS';
                $insert[] = [
                    'id' => (string) Str::uuid7(),
                    'organization_id' => $organizationId,
                    'source' => 'learned',
                    'after_name' => mb_substr((string) self::most($pair['after']), 0, 255),
                    'after_key' => (string) $afterKey,
                    'name' => mb_substr((string) self::most($pair['names']), 0, 255),
                    'name_key' => (string) $nameKey,
                    'trade_id' => $trade !== null && isset($trades[$trade]) ? $trade : null,
                    'link_type' => $type,
                    'lag_days' => max(-999, min(999, self::median($pair['lags']))),
                    'duration_days' => max(1, min(9999, self::median($pair['days']))),
                    'is_waiting' => $pair['uses'] < $pair['waiting'] * 2,
                    'hidden' => false,
                    'uses' => $pair['uses'],
                    'projects' => count($pair['projects']),
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
        }

        DB::transaction(function () use ($organizationId, $insert, $now) {
            TaskSuggestion::withTrashed()->where('organization_id', $organizationId)->where('source', 'learned')->forceDelete();
            foreach (array_chunk($insert, 200) as $chunk) {
                TaskSuggestion::query()->insert($chunk);
            }
            Organization::query()->whereKey($organizationId)->update(['suggestions_learned_at' => $now]);
        });

        return count($insert);
    }

    /**
     * Everything the organization would be offered, for the list: own entries (also hidden ones),
     * then learned, then standard ones that no own entry replaces.
     *
     * @return list<array<string, mixed>>
     */
    public static function all(string $organizationId): array
    {
        $rows = TaskSuggestion::query()->where('organization_id', $organizationId)->orderBy('after_name')->orderByDesc('projects')->orderByDesc('uses')->orderBy('name')->get();
        $own = [];
        $list = [];
        foreach ($rows->where('source', 'own') as $row) {
            $own[$row->after_key.'>'.$row->name_key] = true;
            $list[] = self::shape($row);
        }
        $taken = $own;
        foreach ($rows->where('source', 'learned') as $row) {
            $pair = $row->after_key.'>'.$row->name_key;
            if (! isset($own[$pair])) {
                $taken[$pair] = true;
                $list[] = self::shape($row);
            }
        }
        $tradeIds = self::tradeIds($organizationId);
        foreach (StandardFollowUps::all() as $standard) {
            if (! isset($taken[$standard['after_key'].'>'.$standard['name_key']])) {
                $list[] = self::standardShape($standard, $tradeIds);
            }
        }

        return $list;
    }

    /**
     * What to offer after a task with this name: at most `$limit` entries, best first.
     *
     * @return list<array<string, mixed>>
     */
    public static function after(string $organizationId, string $name, int $limit = 3): array
    {
        $key = TaskNames::key($name);
        if ($key === '') {
            return [];
        }
        [$found, $known] = self::forKey($organizationId, $key);
        if (! $known) {
            // A longer name can contain one that is known ("Zementestrich Estrich Wohnungen"): the longest wins.
            $keys = [...TaskSuggestion::query()->where('organization_id', $organizationId)->distinct()->pluck('after_key')->all(), ...array_column(StandardFollowUps::all(), 'after_key')];
            $words = ' '.$key.' ';
            $inside = array_filter($keys, fn (string $candidate) => str_contains($words, ' '.$candidate.' '));
            usort($inside, fn (string $a, string $b) => mb_strlen($b) <=> mb_strlen($a));
            if ($inside !== []) {
                [$found] = self::forKey($organizationId, $inside[0]);
            }
        }

        return array_slice($found, 0, max(1, $limit));
    }

    /**
     * @return array{0: list<array<string, mixed>>, 1: bool} the entries to offer, and whether anything is known for this key at all
     */
    private static function forKey(string $organizationId, string $key): array
    {
        $rows = TaskSuggestion::query()->where('organization_id', $organizationId)->where('after_key', $key)
            ->orderByDesc('projects')->orderByDesc('uses')->orderBy('name')->get();
        $found = [];
        $seen = [];
        foreach (['own', 'learned'] as $source) {
            foreach ($rows->where('source', $source) as $row) {
                if (isset($seen[$row->name_key])) {
                    continue;
                }
                $seen[$row->name_key] = true;
                if (! $row->hidden) {
                    $found[] = self::shape($row);
                }
            }
        }
        $standards = array_filter(StandardFollowUps::all(), fn (array $standard) => $standard['after_key'] === $key);
        $tradeIds = null;
        foreach ($standards as $standard) {
            if (! isset($seen[$standard['name_key']])) {
                $seen[$standard['name_key']] = true;
                $found[] = self::standardShape($standard, $tradeIds ??= self::tradeIds($organizationId));
            }
        }

        return [$found, $seen !== []];
    }

    /** @return array<string, mixed> */
    public static function shape(TaskSuggestion $row): array
    {
        return [
            'id' => $row->id,
            'source' => $row->source,
            'after_name' => $row->after_name,
            'name' => $row->name,
            'trade_id' => $row->trade_id,
            'link_type' => $row->link_type,
            'lag_days' => $row->lag_days,
            'duration_days' => $row->duration_days,
            'is_waiting' => $row->is_waiting,
            'hidden' => $row->hidden,
            'uses' => $row->uses,
            'projects' => $row->projects,
        ];
    }

    /**
     * @param  array<string, mixed>  $standard
     * @param  array<string, string>  $tradeIds  lower-case name => id
     * @return array<string, mixed>
     */
    private static function standardShape(array $standard, array $tradeIds): array
    {
        return [
            'id' => null,
            'source' => 'standard',
            'after_name' => $standard['after_name'],
            'name' => $standard['name'],
            'trade_id' => $standard['trade'] === null ? null : ($tradeIds[mb_strtolower($standard['trade'])] ?? null),
            'link_type' => $standard['link_type'],
            'lag_days' => $standard['lag_days'],
            'duration_days' => $standard['duration_days'],
            'is_waiting' => $standard['is_waiting'],
            'hidden' => false,
            'uses' => 0,
            'projects' => 0,
        ];
    }

    /** @return array<string, string> */
    private static function tradeIds(string $organizationId): array
    {
        return Trade::query()->where('organization_id', $organizationId)->get()->mapWithKeys(fn (Trade $trade) => [mb_strtolower($trade->name) => $trade->id])->all();
    }

    /** @param  array<int|string, int>  $counts */
    private static function most(array $counts): int|string|null
    {
        if ($counts === []) {
            return null;
        }
        arsort($counts);

        return array_key_first($counts);
    }

    /** @param  list<int>  $values */
    private static function median(array $values): int
    {
        if ($values === []) {
            return 0;
        }
        sort($values);

        return $values[intdiv(count($values), 2)];
    }
}
