<?php

namespace App\Scheduling;

use InvalidArgumentException;

/**
 * Calculates a schedule (critical path method). Pure: no database, no framework.
 *
 * This is the authoritative implementation; packages/scheduling/src/engine.ts mirrors it line by
 * line and both must return exactly `expected` for every fixture in packages/scheduling/fixtures.
 * Input and output are the JSON shapes described in packages/scheduling/src/types.ts.
 *
 * Time is counted in points: point p is the beginning of working day p and, at the same time, the
 * end of working day p-1. A task with duration d that starts at point s ends at point s+d.
 *
 *   FS: successor.start  >= predecessor.finish + lag      SS: successor.start  >= predecessor.start + lag
 *   FF: successor.finish >= predecessor.finish + lag      SF: successor.finish >= predecessor.start + lag
 *
 * A milestone is a single point. If predecessors push it beyond its own earliest start it marks
 * the end of a working day and is dated on that day; otherwise it marks the beginning of its day.
 */
final class Engine
{
    private const TYPES = ['FS' => true, 'SS' => true, 'FF' => true, 'SF' => true];

    private const KINDS = ['task' => true, 'group' => true, 'milestone' => true];

    private const MAX_DURATION = 100_000;

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function calculate(array $input): array
    {
        $errors = [];

        $originDay = WorkCalendar::parseDay($input['projectStart'] ?? null);
        if ($originDay === null) {
            return ['ok' => false, 'errors' => [['code' => 'invalid_project_start']]];
        }

        try {
            $calendar = new WorkCalendar($input['calendar'] ?? null, $originDay);
        } catch (InvalidArgumentException) {
            return ['ok' => false, 'errors' => [['code' => 'invalid_calendar']]];
        }

        /** @var array<string, array<string, mixed>> $byId */
        $byId = [];
        // Per node: duration, floor, limit, incoming, outgoing, es, ef, ls, lf.
        $nodes = [];
        foreach ($input['tasks'] ?? [] as $task) {
            $id = $task['id'] ?? null;
            $kind = $task['kind'] ?? null;
            $duration = $task['durationDays'] ?? null;
            $startText = $task['startNoEarlierThan'] ?? null;
            $start = $startText === null ? null : WorkCalendar::parseDay($startText);
            $durationOk = $kind !== 'task' || (is_int($duration) && $duration >= 1 && $duration <= self::MAX_DURATION);
            $startOk = $kind === 'group' || $startText === null || $start !== null;
            $deadlineText = $task['deadline'] ?? null;
            $deadline = $deadlineText === null ? null : WorkCalendar::parseDay($deadlineText);
            $deadlineOk = $kind === 'group' || $deadlineText === null || $deadline !== null;
            if (! is_string($id) || $id === '' || isset($byId[$id]) || ! is_string($kind) || ! isset(self::KINDS[$kind]) || ! $durationOk || ! $startOk || ! $deadlineOk) {
                $errors[] = ['code' => 'invalid_task', 'taskId' => is_scalar($id) ? (string) $id : ''];

                continue;
            }
            $byId[$id] = ['id' => $id, 'kind' => $kind, 'parentId' => $task['parentId'] ?? null];
            if ($kind !== 'group') {
                $nodes[$id] = [
                    'duration' => $kind === 'milestone' ? 0 : $duration,
                    'floor' => $start === null ? 0 : $calendar->indexOnOrAfter($start),
                    // The end of the last working day on or before the deadline.
                    'limit' => $deadline === null ? null : $calendar->indexOnOrBefore($deadline) + 1,
                    'incoming' => [],
                    'outgoing' => [],
                    'es' => 0, 'ef' => 0, 'ls' => 0, 'lf' => 0,
                ];
            }
        }

        // Parents must exist, be groups, and the structure must be a tree.
        foreach ($byId as $id => $task) {
            $seen = [$id => true];
            $parentId = $task['parentId'];
            $valid = true;
            while ($parentId !== null) {
                $parent = is_string($parentId) ? ($byId[$parentId] ?? null) : null;
                if ($parent === null || $parent['kind'] !== 'group' || isset($seen[$parentId])) {
                    $valid = false;
                    break;
                }
                $seen[$parentId] = true;
                $parentId = $parent['parentId'];
            }
            if (! $valid) {
                $errors[] = ['code' => 'invalid_task', 'taskId' => (string) $id];
            }
        }

        $dependencyIds = [];
        $pairs = [];
        foreach ($input['dependencies'] ?? [] as $dependency) {
            $id = $dependency['id'] ?? null;
            $from = $dependency['predecessorId'] ?? null;
            $to = $dependency['successorId'] ?? null;
            $type = $dependency['type'] ?? null;
            $lag = $dependency['lagDays'] ?? null;
            $pair = (is_string($from) ? $from : '')."\0".(is_string($to) ? $to : '');
            if (
                ! is_string($id) || isset($dependencyIds[$id])
                || ! is_string($from) || ! is_string($to) || ! isset($nodes[$from]) || ! isset($nodes[$to]) || $from === $to
                || isset($pairs[$pair])
                || ! is_string($type) || ! isset(self::TYPES[$type])
                || ! is_int($lag) || abs($lag) > self::MAX_DURATION
            ) {
                $errors[] = ['code' => 'invalid_dependency', 'dependencyId' => is_scalar($id) ? (string) $id : ''];

                continue;
            }
            $dependencyIds[$id] = true;
            $pairs[$pair] = true;
            // [other task, type, lag]
            $nodes[$from]['outgoing'][] = [$to, $type, $lag];
            $nodes[$to]['incoming'][] = [$from, $type, $lag];
        }

        if ($errors !== []) {
            return ['ok' => false, 'errors' => $errors];
        }

        // Topological order (Kahn). Whatever is left over lies on a cycle or behind one.
        $waiting = [];
        $order = [];
        foreach ($nodes as $id => $node) {
            $waiting[$id] = count($node['incoming']);
            if ($waiting[$id] === 0) {
                $order[] = $id;
            }
        }
        for ($next = 0; $next < count($order); $next++) {
            foreach ($nodes[$order[$next]]['outgoing'] as [$successorId]) {
                if (--$waiting[$successorId] === 0) {
                    $order[] = $successorId;
                }
            }
        }
        if (count($order) < count($nodes)) {
            $done = array_fill_keys($order, true);

            return ['ok' => false, 'errors' => [[
                'code' => 'cycle',
                'taskIds' => array_values(array_filter(array_map('strval', array_keys($nodes)), fn (string $id) => ! isset($done[$id]))),
            ]]];
        }

        // Forward pass: earliest points.
        $end = 0;
        foreach ($order as $id) {
            $duration = $nodes[$id]['duration'];
            $es = $nodes[$id]['floor'];
            foreach ($nodes[$id]['incoming'] as [$predecessorId, $type, $lag]) {
                $from = $type === 'FS' || $type === 'FF' ? $nodes[$predecessorId]['ef'] : $nodes[$predecessorId]['es'];
                $bound = $from + $lag - ($type === 'FF' || $type === 'SF' ? $duration : 0);
                if ($bound > $es) {
                    $es = $bound;
                }
            }
            $nodes[$id]['es'] = $es;
            $nodes[$id]['ef'] = $es + $duration;
            if ($es + $duration > $end) {
                $end = $es + $duration;
            }
        }

        // Backward pass: latest points that keep the project finish and every deadline.
        for ($i = count($order) - 1; $i >= 0; $i--) {
            $id = $order[$i];
            $duration = $nodes[$id]['duration'];
            $limit = $nodes[$id]['limit'];
            $lf = $limit !== null && $limit < $end ? $limit : $end;
            foreach ($nodes[$id]['outgoing'] as [$successorId, $type, $lag]) {
                $to = $type === 'FS' || $type === 'SS' ? $nodes[$successorId]['ls'] : $nodes[$successorId]['lf'];
                $bound = $to - $lag + ($type === 'SS' || $type === 'SF' ? $duration : 0);
                if ($bound < $lf) {
                    $lf = $bound;
                }
            }
            $nodes[$id]['lf'] = $lf;
            $nodes[$id]['ls'] = $lf - $duration;
        }

        $results = [];
        foreach ($nodes as $id => $node) {
            $free = $end - $node['ef'];
            foreach ($node['outgoing'] as [$successorId, $type, $lag]) {
                $to = $type === 'FS' || $type === 'SS' ? $nodes[$successorId]['es'] : $nodes[$successorId]['ef'];
                $from = $type === 'FS' || $type === 'FF' ? $node['ef'] : $node['es'];
                $slack = $to - $lag - $from;
                if ($slack < $free) {
                    $free = $slack;
                }
            }

            $milestone = $node['duration'] === 0;
            // A milestone pushed by predecessors is dated on the working day that ends at its point.
            $shift = $milestone && $node['es'] > $node['floor'] ? 1 : 0;
            $finishShift = $milestone ? $shift : 1;
            $total = $node['ls'] - $node['es'];
            $results[$id] = [
                'id' => (string) $id,
                'earlyStart' => $calendar->dateOf($node['es'] - $shift),
                'earlyFinish' => $calendar->dateOf($node['ef'] - $finishShift),
                // Late points can lie before the project start when a deadline cannot be kept; dates do not.
                'lateStart' => $calendar->dateOf(max(0, $node['ls'] - $shift)),
                'lateFinish' => $calendar->dateOf(max(0, $node['lf'] - $finishShift)),
                'totalFloatDays' => $total,
                'freeFloatDays' => max(0, min($free, $total)),
                'critical' => $total <= 0,
                'deadlineOverrunDays' => $node['limit'] === null ? null : max(0, $node['ef'] - $node['limit']),
            ];
        }

        // Groups span what lies below them. Children first: deepest entries are folded into their parents.
        $depths = [];
        foreach ($byId as $id => $task) {
            if ($task['kind'] === 'group') {
                $results[$id] = ['id' => (string) $id, 'earlyStart' => null, 'earlyFinish' => null, 'lateStart' => null, 'lateFinish' => null, 'totalFloatDays' => null, 'freeFloatDays' => null, 'critical' => false, 'deadlineOverrunDays' => null];
            }
            $depth = 0;
            for ($parentId = $task['parentId']; $parentId !== null; $parentId = $byId[$parentId]['parentId']) {
                $depth++;
            }
            $depths[$id] = $depth;
        }
        // Stable order for equal depths, like Array.prototype.sort in the TypeScript engine.
        $ids = array_keys($byId);
        usort($ids, fn ($a, $b) => $depths[$b] <=> $depths[$a]);
        foreach ($ids as $id) {
            $parentId = $byId[$id]['parentId'];
            $child = $results[$id];
            if ($parentId === null || $child['earlyStart'] === null || $child['earlyFinish'] === null) {
                continue;
            }
            $group = &$results[$parentId];
            if ($group['earlyStart'] === null || $child['earlyStart'] < $group['earlyStart']) {
                $group['earlyStart'] = $child['earlyStart'];
            }
            if ($group['earlyFinish'] === null || $child['earlyFinish'] > $group['earlyFinish']) {
                $group['earlyFinish'] = $child['earlyFinish'];
            }
            if ($child['totalFloatDays'] !== null && ($group['totalFloatDays'] === null || $child['totalFloatDays'] < $group['totalFloatDays'])) {
                $group['totalFloatDays'] = $child['totalFloatDays'];
            }
            if ($child['critical']) {
                $group['critical'] = true;
            }
            unset($group);
        }

        $projectFinish = null;
        foreach ($nodes as $id => $node) {
            $finish = $results[$id]['earlyFinish'];
            if ($projectFinish === null || $finish > $projectFinish) {
                $projectFinish = $finish;
            }
        }

        $tasks = [];
        foreach ($input['tasks'] as $task) {
            $tasks[] = $results[$task['id']];
        }

        return ['ok' => true, 'projectFinish' => $projectFinish, 'tasks' => $tasks];
    }
}
