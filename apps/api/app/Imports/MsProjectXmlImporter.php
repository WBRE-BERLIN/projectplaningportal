<?php

namespace App\Imports;

use DOMDocument;
use DOMElement;

/**
 * Reads the XML that Microsoft Project writes with "Save as › XML format" (MSPDI) into the neutral
 * ImportedSchedule. Pure: text in, plan out; no database, no files, no network.
 *
 * What Takto has no place for is counted and comes back as a warning, never dropped quietly.
 */
class MsProjectXmlImporter
{
    /** PredecessorLink/Type as Microsoft Project numbers it. */
    private const LINK_TYPES = [0 => 'FF', 1 => 'FS', 2 => 'SF', 3 => 'SS'];

    /** DurationFormat and LagFormat values that count elapsed (calendar) time. */
    private const ELAPSED_FORMATS = [4, 6, 8, 10, 12, 36, 38, 40, 42, 44];

    /** LagFormat values that give the lag as a share of the predecessor's duration. */
    private const PERCENT_FORMATS = [19, 20, 51, 52];

    private const START_NO_EARLIER_THAN = 4;

    private const MINUTES_PER_CALENDAR_DAY = 1440;

    /** The order the warnings are returned in. */
    private const WARNINGS = [
        'durations_rounded', 'elapsed_durations', 'milestone_durations', 'promoted_to_group', 'names_shortened',
        'constraints_ignored', 'deadlines_ignored', 'manual_tasks', 'inactive_tasks', 'recurring_tasks', 'external_tasks',
        'links_to_groups', 'links_unknown', 'links_external', 'links_duplicate', 'lag_rounded', 'lag_percent', 'lag_elapsed',
        'resources_ignored', 'assignments_ignored', 'calendar_exceptions', 'task_calendars', 'notes_ignored',
        'custom_fields_ignored', 'baselines_ignored',
    ];

    /** @var array<string, int> */
    private array $counts = [];

    /** Working days per calendar day in the file's week. */
    private float $weekShare = 5 / 7;

    /** @var list<array{from: string, to: string, working: bool}> */
    private array $exceptions = [];

    /** @throws InvalidImportFile */
    public function import(string $xml): ImportedSchedule
    {
        $this->counts = [];
        $this->exceptions = [];
        $root = $this->parse($xml);
        $minutesPerDay = (int) ($this->text($root, 'MinutesPerDay') ?? 480);
        $weekdays = $this->workingWeekdays($root);
        // Calendar days run through the weekend: seven of them are one working week.
        $this->weekShare = count($weekdays ?? [1, 2, 3, 4, 5]) / 7;
        if ($minutesPerDay <= 0) {
            $minutesPerDay = 480;
        }

        [$entries, $pendingLinks, $starts] = $this->entries($root, $minutesPerDay);
        $links = $this->links($pendingLinks, $entries, $minutesPerDay);

        // A link gives its successor the date; without one the start of the file stands.
        $follows = array_flip(array_column($links, 'successor'));
        foreach ($entries as $ref => &$entry) {
            $entry['file_start'] = $entry['kind'] === 'group' ? null : ($starts[$ref] ?? null);
            if ($entry['kind'] !== 'group' && $entry['start_date'] === null && ! isset($follows[$ref])) {
                $entry['start_date'] = $starts[$ref] ?? null;
            }
        }
        unset($entry);

        $this->count('resources_ignored', count(array_filter(
            $this->list($root, 'Resources', 'Resource'),
            fn (DOMElement $resource) => (int) $this->text($resource, 'UID') !== 0 || trim((string) $this->text($resource, 'Name')) !== '',
        )));
        $this->count('assignments_ignored', count(array_filter(
            $this->list($root, 'Assignments', 'Assignment'),
            fn (DOMElement $assignment) => (int) $this->text($assignment, 'ResourceUID') > 0,
        )));

        $name = trim((string) ($this->text($root, 'Title') ?? ''));
        if ($name === '') {
            $name = trim((string) preg_replace('/\.(xml|mpp)$/i', '', (string) $this->text($root, 'Name')));
        }
        $start = $this->day($this->text($root, 'StartDate'));
        if ($start === null) {
            $known = array_filter([...array_values($starts), ...array_column($entries, 'start_date')]);
            $start = $known === [] ? null : min($known);
        }

        $warnings = [];
        foreach (self::WARNINGS as $code) {
            if (($this->counts[$code] ?? 0) > 0) {
                $warnings[] = ['code' => $code, 'detail' => $this->counts[$code]];
            }
        }

        return new ImportedSchedule($name === '' ? null : mb_substr($name, 0, 255), $start, $weekdays, array_values($entries), $links, $warnings, $this->exceptions);
    }

    /** No document type, so no entities; libxml never goes to the network. */
    private function parse(string $xml): DOMElement
    {
        // Microsoft Project writes UTF-8; other tools may write UTF-16 with a byte order mark.
        if (str_starts_with($xml, "\xFF\xFE") || str_starts_with($xml, "\xFE\xFF")) {
            $xml = (string) mb_convert_encoding($xml, 'UTF-8', 'UTF-16');
            $xml = (string) preg_replace('/^(\xEF\xBB\xBF)?(<\?xml[^>]*?)encoding=(["\'])[^"\']*\3/i', '$2encoding="UTF-8"', $xml, 1);
        }
        if (trim($xml) === '' || stripos($xml, '<!DOCTYPE') !== false || stripos($xml, '<!ENTITY') !== false) {
            throw new InvalidImportFile('doctype');
        }
        $document = new DOMDocument;
        $before = libxml_use_internal_errors(true);
        try {
            $loaded = $document->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT | LIBXML_NOWARNING | LIBXML_NOERROR);
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($before);
        }
        $root = $document->documentElement;
        if (! $loaded || $document->doctype !== null || $root === null || $root->localName !== 'Project' || $this->child($root, 'Tasks') === null) {
            throw new InvalidImportFile('not_mspdi');
        }

        return $root;
    }

    /**
     * @return array{0: array<string, array<string, mixed>>, 1: list<array<string, mixed>>, 2: array<string, ?string>}
     *                                                                                                                 entries by ref, the links as the file names them, the start of every entry in the file
     */
    private function entries(DOMElement $root, int $minutesPerDay): array
    {
        $entries = [];
        $links = [];
        $starts = [];
        /** @var list<array{0: int, 1: string}> $open level and ref of the entries the next one may belong to */
        $open = [];
        foreach ($this->list($root, 'Tasks', 'Task') as $task) {
            $fields = $this->fields($task);
            $uid = $fields['UID'] ?? null;
            // UID 0 is the project itself; an empty row has nothing to take over.
            if ($uid === null || (int) $uid === 0 || ($fields['IsNull'] ?? '0') === '1' || isset($entries['u'.$uid])) {
                continue;
            }
            $level = max(1, (int) ($fields['OutlineLevel'] ?? 1));
            while ($open !== [] && end($open)[0] >= $level) {
                array_pop($open);
            }
            if (($fields['Active'] ?? '1') === '0') {
                $this->count('inactive_tasks');

                continue;
            }
            if (($fields['ExternalTask'] ?? '0') === '1') {
                $this->count('external_tasks');

                continue;
            }
            $ref = 'u'.$uid;
            $parent = $open === [] ? null : end($open)[1];
            if ($parent !== null && $entries[$parent]['kind'] !== 'group') {
                // Has entries below it although the file does not call it a summary task.
                $entries[$parent] = [...$entries[$parent], 'kind' => 'group', 'start_date' => null, 'duration_days' => null, 'progress_percent' => 0, 'is_contractual' => false];
                $this->count('promoted_to_group');
            }

            $summary = ($fields['Summary'] ?? '0') === '1';
            $minutes = $this->minutes($fields['Duration'] ?? null);
            $format = (int) ($fields['DurationFormat'] ?? 7);
            $milestone = ! $summary && (($fields['Milestone'] ?? '0') === '1' || $minutes <= 0);
            $kind = $summary ? 'group' : ($milestone ? 'milestone' : 'task');
            $progress = max(0, min(100, (int) round((float) ($fields['PercentComplete'] ?? 0))));

            $duration = null;
            if ($kind === 'task') {
                $elapsed = in_array($format, self::ELAPSED_FORMATS, true);
                $days = $elapsed ? $minutes / self::MINUTES_PER_CALENDAR_DAY * $this->weekShare : $minutes / $minutesPerDay;
                $duration = max(1, (int) ceil($days - 1e-9));
                $this->count('durations_rounded', ! $elapsed && abs($days - $duration) > 1e-9 ? 1 : 0);
                $this->count('elapsed_durations', $elapsed ? 1 : 0);
            } elseif ($kind === 'milestone') {
                $this->count('milestone_durations', $minutes > 0 ? 1 : 0);
            }

            $name = trim((string) ($fields['Name'] ?? ''));
            if ($name === '') {
                $name = '#'.($fields['ID'] ?? $uid);
            }
            if (mb_strlen($name) > 255) {
                $name = mb_substr($name, 0, 255);
                $this->count('names_shortened');
            }

            $constraint = (int) ($fields['ConstraintType'] ?? 0);
            $earliest = null;
            if ($constraint === self::START_NO_EARLIER_THAN && $kind !== 'group') {
                $earliest = $this->day($fields['ConstraintDate'] ?? null);
            } elseif ($constraint !== 0) {
                $this->count('constraints_ignored');
            }
            $deadline = $this->day($fields['Deadline'] ?? null);
            // A contractual milestone in Takto is a milestone fixed on its date; other entries have no deadline.
            $contractual = $kind === 'milestone' && $deadline !== null;
            $this->count('deadlines_ignored', $deadline !== null && ! $contractual ? 1 : 0);

            $this->count('manual_tasks', ($fields['Manual'] ?? '0') === '1' ? 1 : 0);
            $this->count('recurring_tasks', ($fields['Recurring'] ?? '0') === '1' ? 1 : 0);
            $this->count('notes_ignored', trim((string) ($fields['Notes'] ?? '')) !== '' ? 1 : 0);
            $this->count('task_calendars', (int) ($fields['CalendarUID'] ?? -1) >= 0 ? 1 : 0);
            $this->count('custom_fields_ignored', $fields['#ExtendedAttribute'] ?? 0);
            $this->count('baselines_ignored', isset($fields['#Baseline']) ? 1 : 0);

            $entries[$ref] = [
                'ref' => $ref,
                'parent' => $parent,
                'kind' => $kind,
                'name' => $name,
                'start_date' => $contractual ? $deadline : $earliest,
                'duration_days' => $kind === 'group' ? null : ($kind === 'milestone' ? 0 : $duration),
                // A milestone is reached or not; a group shows what its entries add up to.
                'progress_percent' => match ($kind) {
                    'group' => 0, 'milestone' => $progress === 100 ? 100 : 0, default => $progress
                },
                'is_contractual' => $contractual,
            ];
            $starts[$ref] = $this->day($fields['Start'] ?? null);
            $open[] = [$level, $ref];

            foreach ($this->children($task, 'PredecessorLink') as $link) {
                $links[] = ['successor' => $ref, ...$this->fields($link)];
            }
        }

        return [$entries, $links, $starts];
    }

    /**
     * @param  list<array<string, mixed>>  $pending
     * @param  array<string, array<string, mixed>>  $entries
     * @return list<array{predecessor: string, successor: string, type: string, lag_days: int}>
     */
    private function links(array $pending, array $entries, int $minutesPerDay): array
    {
        $links = [];
        foreach ($pending as $link) {
            $from = 'u'.($link['PredecessorUID'] ?? '');
            $to = $link['successor'];
            $type = self::LINK_TYPES[(int) ($link['Type'] ?? 1)] ?? null;
            if (($link['CrossProject'] ?? '0') === '1') {
                $this->count('links_external');

                continue;
            }
            if ($type === null || ! isset($entries[$from]) || $from === $to) {
                $this->count('links_unknown');

                continue;
            }
            // Takto links tasks and milestones only.
            if ($entries[$from]['kind'] === 'group' || $entries[$to]['kind'] === 'group') {
                $this->count('links_to_groups');

                continue;
            }
            if (isset($links[$from.'>'.$to])) {
                $this->count('links_duplicate');

                continue;
            }

            $format = (int) ($link['LagFormat'] ?? 7);
            $raw = (float) ($link['LinkLag'] ?? 0);
            $lag = 0;
            if (in_array($format, self::PERCENT_FORMATS, true)) {
                $this->count('lag_percent', $raw != 0.0 ? 1 : 0);
            } else {
                // LinkLag counts tenths of a minute.
                $elapsed = in_array($format, self::ELAPSED_FORMATS, true);
                $days = $elapsed ? $raw / 10 / self::MINUTES_PER_CALENDAR_DAY * $this->weekShare : $raw / 10 / $minutesPerDay;
                $lag = (int) round($days);
                $this->count('lag_rounded', ! $elapsed && abs($days - $lag) > 1e-9 ? 1 : 0);
                $this->count('lag_elapsed', $elapsed && $raw != 0.0 ? 1 : 0);
            }
            $links[$from.'>'.$to] = ['predecessor' => $from, 'successor' => $to, 'type' => $type, 'lag_days' => $lag];
        }

        return array_values($links);
    }

    /**
     * The working weekdays of the project's calendar. Its exceptions are kept as days with or without
     * work; what cannot be read that way (a rule that repeats) is counted.
     *
     * @return ?list<int> ISO weekdays, 1 = Monday
     */
    /** One exception of the calendar: a day or a run of days. */
    private function exception(DOMElement $node, bool $plain): void
    {
        $period = $this->child($node, 'TimePeriod');
        $from = $period === null ? null : $this->day($this->text($period, 'FromDate'));
        $to = $period === null ? null : $this->day($this->text($period, 'ToDate'));
        if ($from === null || $to === null || $to < $from || (! $plain && $from !== $to)) {
            $this->count('calendar_exceptions');

            return;
        }
        $this->exceptions[] = ['from' => $from, 'to' => $to, 'working' => $this->text($node, 'DayWorking') === '1'];
    }

    private function workingWeekdays(DOMElement $root): ?array
    {
        $wanted = $this->text($root, 'CalendarUID');
        foreach ($this->list($root, 'Calendars', 'Calendar') as $calendar) {
            if ($wanted === null || $this->text($calendar, 'UID') !== $wanted) {
                continue;
            }
            foreach ($this->list($calendar, 'Exceptions', 'Exception') as $exception) {
                // Type 1 is a plain run of days; the others repeat by a rule.
                $this->exception($exception, (int) ($this->text($exception, 'Type') ?? 1) === 1);
            }
            $days = [];
            foreach ($this->list($calendar, 'WeekDays', 'WeekDay') as $day) {
                $type = (int) $this->text($day, 'DayType');
                if ($type === 0) {
                    // Older files keep exceptions as week days without a day.
                    $this->exception($day, true);
                } elseif ($type >= 1 && $type <= 7 && $this->text($day, 'DayWorking') === '1') {
                    // Microsoft Project counts from Sunday = 1.
                    $days[] = $type === 1 ? 7 : $type - 1;
                }
            }
            sort($days);

            return $days === [] ? null : array_values(array_unique($days));
        }

        return null;
    }

    /** `PT8H30M0S` in minutes. */
    private function minutes(?string $duration): float
    {
        if ($duration === null || ! preg_match('/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/', trim($duration), $m)) {
            return 0.0;
        }

        return (float) ($m[1] ?? 0) * self::MINUTES_PER_CALENDAR_DAY + (float) ($m[2] ?? 0) * 60 + (float) ($m[3] ?? 0) + (float) ($m[4] ?? 0) / 60;
    }

    /** The day of `2027-03-01T08:00:00`. */
    private function day(?string $value): ?string
    {
        if ($value === null || ! preg_match('/^(\d{4})-(\d{2})-(\d{2})/', trim($value), $m) || ! checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
            return null;
        }

        return $m[0];
    }

    private function count(string $code, int $by = 1): void
    {
        $this->counts[$code] = ($this->counts[$code] ?? 0) + $by;
    }

    /**
     * The simple fields of a record by name, in one pass; `#Name` counts the nested records of that name.
     *
     * @return array<string, mixed>
     */
    private function fields(DOMElement $element): array
    {
        $fields = [];
        for ($node = $element->firstChild; $node !== null; $node = $node->nextSibling) {
            if (! $node instanceof DOMElement) {
                continue;
            }
            if ($node->firstElementChild === null) {
                $fields[$node->localName] ??= $node->textContent;
            } else {
                $fields['#'.$node->localName] = ($fields['#'.$node->localName] ?? 0) + 1;
            }
        }

        return $fields;
    }

    /** @return list<DOMElement> */
    private function children(DOMElement $element, string $name): array
    {
        $found = [];
        for ($node = $element->firstChild; $node !== null; $node = $node->nextSibling) {
            if ($node instanceof DOMElement && $node->localName === $name) {
                $found[] = $node;
            }
        }

        return $found;
    }

    private function child(DOMElement $element, string $name): ?DOMElement
    {
        return $this->children($element, $name)[0] ?? null;
    }

    /** @return list<DOMElement> the records in a list element such as Tasks/Task */
    private function list(DOMElement $element, string $list, string $record): array
    {
        $holder = $this->child($element, $list);

        return $holder === null ? [] : $this->children($holder, $record);
    }

    private function text(DOMElement $element, string $name): ?string
    {
        $child = $this->child($element, $name);

        return $child === null ? null : trim($child->textContent);
    }
}
