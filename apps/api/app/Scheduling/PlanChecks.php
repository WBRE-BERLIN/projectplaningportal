<?php

namespace App\Scheduling;

use InvalidArgumentException;

/**
 * Plan check: looks at a calculated plan and names what a planner would want to know. It changes
 * nothing. Pure: no database, no framework.
 *
 * Mirrors packages/scheduling/src/checks.ts; both must return exactly `expected` for every case in
 * packages/scheduling/fixtures/checks. Input and output are the JSON shapes described there
 * (`CheckInput`, `Finding`).
 *
 *   deadline_missed      a contractual date cannot be kept; days = working days too late
 *   deadline_tight       a contractual date is kept with little room; days = working days of room
 *   finish_overdue       should be finished by today and is not; days = working days overdue
 *   start_overdue        should have started by today and nothing is reported; days = working days overdue
 *   waiting_missing      the next task follows without the usual waiting time; otherId = the next task
 *   work_during_waiting  work is planned in the same group while a waiting time runs; otherId = the waiting time
 *   area_overlap         two trades work in the same group at the same time without a link; days = days in common
 *   milestone_unlinked   a milestone that nothing leads to
 *   open_end             a task nothing follows
 *   open_start           a task without predecessor and without a date of its own
 */
final class PlanChecks
{
    /** Code => place in the order of the findings. */
    private const ORDER = [
        'deadline_missed' => 0,
        'deadline_tight' => 1,
        'finish_overdue' => 2,
        'start_overdue' => 3,
        'waiting_missing' => 4,
        'work_during_waiting' => 5,
        'area_overlap' => 6,
        'milestone_unlinked' => 7,
        'open_end' => 8,
        'open_start' => 9,
    ];

    private const SEVERITY = [
        'deadline_missed' => 'warning',
        'deadline_tight' => 'info',
        'finish_overdue' => 'warning',
        'start_overdue' => 'warning',
        'waiting_missing' => 'warning',
        'work_during_waiting' => 'warning',
        'area_overlap' => 'info',
        'milestone_unlinked' => 'info',
        'open_end' => 'info',
        'open_start' => 'info',
    ];

    /**
     * @param  array<string, mixed>  $input  ['today' => string, 'calendar' => array, 'tasks' => list, 'dependencies' => list, 'results' => list, 'tightDays' => ?int]
     * @return list<array{code: string, severity: string, taskId: string, otherId: ?string, days: ?int}> the findings, sorted by kind (in the order above) and then by the order of the tasks
     *
     * @throws InvalidArgumentException invalid_calendar for a calendar that cannot be used, invalid_date for a malformed today
     */
    public static function check(array $input): array
    {
        $today = WorkCalendar::parseDay($input['today'] ?? null);
        if ($today === null) {
            throw new InvalidArgumentException('invalid_date');
        }
        $tight = $input['tightDays'] ?? 5;
        $list = array_values($input['tasks'] ?? []);

        $results = [];
        foreach ($input['results'] ?? [] as $result) {
            $results[$result['id']] = $result;
        }
        $tasks = [];
        $position = [];
        foreach ($list as $index => $task) {
            $tasks[$task['id']] = $task;
            $position[$task['id']] = $index;
        }

        $successors = [];
        $predecessors = [];
        $linked = [];
        foreach ($input['dependencies'] ?? [] as $link) {
            $from = $link['predecessorId'];
            $to = $link['successorId'];
            if (! isset($tasks[$from]) || ! isset($tasks[$to])) {
                continue;
            }
            $successors[$from][] = $link;
            $predecessors[$to][] = $link;
            $linked[$from.'>'.$to] = true;
            $linked[$to.'>'.$from] = true;
        }

        // One calendar for all counting, from the earliest day in sight.
        $origin = $today;
        /** @var array<string, array{0: int, 1: int}> $dayOf id => [start, finish] */
        $dayOf = [];
        foreach ($list as $task) {
            $result = $results[$task['id']] ?? null;
            $start = WorkCalendar::parseDay($result['earlyStart'] ?? null);
            $finish = WorkCalendar::parseDay($result['earlyFinish'] ?? null);
            if ($start === null || $finish === null) {
                continue;
            }
            $dayOf[$task['id']] = [$start, $finish];
            $origin = min($origin, $start);
        }
        $work = new WorkCalendar($input['calendar'] ?? null, $origin);
        // Working days d with from < d <= to.
        $between = fn (int $from, int $to): int => $work->indexOnOrAfter($to + 1) - $work->indexOnOrAfter($from + 1);

        $found = [];
        $add = function (string $code, mixed $taskId, mixed $otherId = null, ?int $days = null) use (&$found): void {
            $found[] = ['code' => $code, 'severity' => self::SEVERITY[$code], 'taskId' => (string) $taskId, 'otherId' => $otherId === null ? null : (string) $otherId, 'days' => $days];
        };

        // Tasks and waiting times by group, for the checks that look at what happens side by side.
        $byGroup = [];

        foreach ($list as $task) {
            $id = $task['id'];
            $kind = $task['kind'];
            if ($kind === 'group') {
                continue;
            }
            $result = $results[$id] ?? null;
            $days = $dayOf[$id] ?? null;
            $progress = $task['progressPercent'] ?? 0;
            $waiting = ! empty($task['isWaiting']);
            $before = $predecessors[$id] ?? [];
            $after = $successors[$id] ?? [];

            $overrun = $result['deadlineOverrunDays'] ?? null;
            // What is finished is no longer anyone's worry.
            if ($overrun !== null && $progress < 100) {
                if ($overrun > 0) {
                    $add('deadline_missed', $id, null, (int) $overrun);
                } elseif ($days !== null) {
                    $due = WorkCalendar::parseDay($task['deadline'] ?? null);
                    $room = $due === null ? null : $between($days[1], $due);
                    if ($room !== null && $room <= $tight) {
                        $add('deadline_tight', $id, null, max(0, $room));
                    }
                }
            }

            // Nobody reports on a waiting time: it is over when its days are.
            if ($days !== null && $progress < 100 && ! $waiting) {
                // A milestone is due on its day; a task at the end of its last day.
                if ($days[1] < $today) {
                    $add('finish_overdue', $id, null, $between($days[1], $today));
                } elseif ($kind === 'task' && $progress == 0 && $days[0] < $today) {
                    $add('start_overdue', $id, null, $between($days[0], $today));
                }
            }

            if ($kind === 'task' && ! $waiting) {
                $usual = $task['waitingDaysAfter'] ?? 0;
                if ($usual > 0) {
                    $waits = false;
                    foreach ($after as $link) {
                        if (! empty($tasks[$link['successorId']]['isWaiting'])) {
                            $waits = true;
                            break;
                        }
                    }
                    if (! $waits) {
                        foreach ($after as $link) {
                            $next = $tasks[$link['successorId']];
                            if ($next['kind'] === 'group' || $link['type'] !== 'FS' || $link['lagDays'] >= $usual) {
                                continue;
                            }
                            $add('waiting_missing', $id, $next['id'], (int) $usual);
                        }
                    }
                }
            }

            if ($progress >= 100) {
                // Nothing to say about its links any more.
            } elseif ($kind === 'milestone') {
                if ($before === []) {
                    $add('milestone_unlinked', $id);
                }
            } else {
                if ($after === []) {
                    $add('open_end', $id);
                }
                if ($before === [] && self::blank($task['startNoEarlierThan'] ?? null)) {
                    $add('open_start', $id);
                }
            }

            if ($kind === 'task' && $days !== null) {
                $byGroup[$task['parentId'] ?? ''][] = $task;
            }
        }

        foreach ($byGroup as $group) {
            // By start, so that the inner loop can stop at the first task that begins too late.
            usort($group, fn (array $a, array $b) => $dayOf[$a['id']][0] <=> $dayOf[$b['id']][0] ?: $position[$a['id']] <=> $position[$b['id']]);
            $count = count($group);
            for ($i = 0; $i < $count; $i++) {
                $a = $group[$i];
                [, $aFinish] = $dayOf[$a['id']];
                $aWaiting = ! empty($a['isWaiting']);
                for ($j = $i + 1; $j < $count; $j++) {
                    $b = $group[$j];
                    [$bStart, $bFinish] = $dayOf[$b['id']];
                    if ($bStart > $aFinish) {
                        break;
                    }
                    if (isset($linked[$a['id'].'>'.$b['id']])) {
                        continue;
                    }
                    $bWaiting = ! empty($b['isWaiting']);
                    if ($aWaiting && $bWaiting) {
                        continue;
                    }
                    if ($aWaiting || $bWaiting) {
                        [$wait, $other] = $aWaiting ? [$a, $b] : [$b, $a];
                        if (($other['progressPercent'] ?? 0) >= 100) {
                            continue;
                        }
                        $add('work_during_waiting', $other['id'], $wait['id']);

                        continue;
                    }
                    $aTrade = $a['tradeId'] ?? null;
                    $bTrade = $b['tradeId'] ?? null;
                    if (self::blank($aTrade) || self::blank($bTrade) || $aTrade === $bTrade) {
                        continue;
                    }
                    if (($a['progressPercent'] ?? 0) >= 100 || ($b['progressPercent'] ?? 0) >= 100) {
                        continue;
                    }
                    [$first, $second] = $position[$a['id']] < $position[$b['id']] ? [$a, $b] : [$b, $a];
                    // The days both are at work: from the later start to the earlier finish.
                    $common = $between($bStart - 1, min($aFinish, $bFinish));
                    if ($common > 0) {
                        $add('area_overlap', $first['id'], $second['id'], $common);
                    }
                }
            }
        }

        // Stable for equal findings, like Array.prototype.sort in the TypeScript version.
        usort($found, fn (array $a, array $b) => self::ORDER[$a['code']] <=> self::ORDER[$b['code']]
            ?: $position[$a['taskId']] <=> $position[$b['taskId']]
            ?: ($a['otherId'] === null || $b['otherId'] === null ? 0 : $position[$a['otherId']] <=> $position[$b['otherId']]));

        return $found;
    }

    /** What TypeScript calls falsy for a text: not there or empty ("0" is a value). */
    private static function blank(mixed $value): bool
    {
        return $value === null || $value === '' || $value === false;
    }
}
