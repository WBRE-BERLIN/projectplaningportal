<?php

namespace App\Imports;

/**
 * What every importer hands over: a plan in Takto's terms, independent of the file it came from,
 * and what could not be taken over. Refs are the importer's own and only connect entries and links.
 * `file_start` is the day the file itself shows for an entry, whatever led to it there.
 *
 * @phpstan-type Entry array{ref: string, parent: ?string, kind: 'group'|'task'|'milestone', name: string, start_date: ?string, duration_days: ?int, progress_percent: int, is_contractual: bool, file_start?: ?string}
 * @phpstan-type Link array{predecessor: string, successor: string, type: 'FS'|'SS'|'FF'|'SF', lag_days: int}
 * @phpstan-type Warning array{code: string, detail: int}
 */
final class ImportedSchedule
{
    /**
     * @param  ?string  $startDate  Y-m-d; null when the file names none
     * @param  ?list<int>  $workingWeekdays  ISO weekdays (1 = Monday); null when the file names none
     * @param  list<Entry>  $entries  parents before their children, in the order of the file
     * @param  list<Link>  $links
     * @param  list<Warning>  $warnings  detail: how many entries, links or records the warning is about
     * @param  list<array{from: string, to: string, working: bool}>  $calendarExceptions  days of the project calendar that differ from its week
     */
    public function __construct(
        public readonly ?string $name,
        public readonly ?string $startDate,
        public readonly ?array $workingWeekdays,
        public readonly array $entries,
        public readonly array $links,
        public readonly array $warnings,
        public readonly array $calendarExceptions = [],
    ) {}

    /** @return array{groups: int, tasks: int, milestones: int, links: int} */
    public function counts(): array
    {
        $kinds = array_count_values(array_column($this->entries, 'kind'));

        return [
            'groups' => $kinds['group'] ?? 0,
            'tasks' => $kinds['task'] ?? 0,
            'milestones' => $kinds['milestone'] ?? 0,
            'links' => count($this->links),
        ];
    }
}
