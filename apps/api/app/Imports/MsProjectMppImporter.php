<?php

namespace App\Imports;

use App\Imports\Mpp\MppReader;
use DOMDocument;

/**
 * Microsoft Project's own file (.mpp, Project 2010 and later) into Takto's neutral format.
 * What the file says is put into the same terms the XML importer reads, so both formats are
 * taken over by the same rules and name the same warnings.
 */
class MsProjectMppImporter
{
    /** Units of a link's lag that are a share of the predecessor's duration. */
    private const PERCENT_UNITS = [19, 20];

    private const ELAPSED_UNITS = [4, 6, 8, 10, 12, 20];

    public function __construct(private MsProjectXmlImporter $xml) {}

    /** @throws InvalidImportFile */
    public function import(string $bytes): ImportedSchedule
    {
        $reader = new MppReader($bytes);

        $document = new DOMDocument('1.0', 'UTF-8');
        $project = $document->appendChild($document->createElement('Project'));
        $add = function (\DOMNode $to, string $name, string|int|null $value) use ($document): void {
            if ($value !== null) {
                $to->appendChild($document->createElement($name))->appendChild($document->createTextNode((string) $value));
            }
        };
        $add($project, 'StartDate', $reader->startDate === null ? null : $reader->startDate.'T00:00:00');
        $add($project, 'MinutesPerDay', $reader->minutesPerDay);
        if ($reader->calendar !== null) {
            // The project's calendar, in the words of the XML format: its week and the days that differ.
            $add($project, 'CalendarUID', 1);
            $calendar = $project->appendChild($document->createElement('Calendars'))->appendChild($document->createElement('Calendar'));
            $add($calendar, 'UID', 1);
            $week = $calendar->appendChild($document->createElement('WeekDays'));
            foreach ($reader->calendar['weekdays'] as $index => $working) {
                $day = $week->appendChild($document->createElement('WeekDay'));
                // Microsoft Project counts from Sunday = 1.
                $add($day, 'DayType', $index === 6 ? 1 : $index + 2);
                $add($day, 'DayWorking', (int) $working);
            }
            $exceptions = $calendar->appendChild($document->createElement('Exceptions'));
            foreach ($reader->calendar['exceptions'] as $exception) {
                $node = $exceptions->appendChild($document->createElement('Exception'));
                $period = $node->appendChild($document->createElement('TimePeriod'));
                $add($period, 'FromDate', $exception['from'].'T00:00:00');
                $add($period, 'ToDate', $exception['to'].'T23:59:00');
                $add($node, 'DayWorking', (int) $exception['working']);
            }
        }
        $tasks = $project->appendChild($document->createElement('Tasks'));

        $predecessors = [];
        foreach ($reader->links as $link) {
            $predecessors[$link['successor']][] = $link;
        }
        foreach ($reader->tasks as $task) {
            $node = $tasks->appendChild($document->createElement('Task'));
            $add($node, 'UID', $task['uid']);
            $add($node, 'ID', $task['id']);
            $add($node, 'Name', $task['name']);
            $add($node, 'OutlineLevel', $task['level']);
            $add($node, 'Summary', (int) $task['summary']);
            $add($node, 'Milestone', (int) $task['milestone']);
            $add($node, 'Active', (int) $task['active']);
            $add($node, 'Manual', (int) $task['manual']);
            $add($node, 'Recurring', (int) $task['recurring']);
            $add($node, 'ExternalTask', (int) $task['external']);
            $add($node, 'Start', $task['start'] === null ? null : $task['start'].'T00:00:00');
            $add($node, 'Duration', 'PT0H'.sprintf('%.4F', max(0.0, (float) ($task['minutes'] ?? 0))).'M0S');
            $add($node, 'DurationFormat', $task['elapsed'] ? 8 : 7);
            $add($node, 'PercentComplete', $task['percent']);
            $add($node, 'ConstraintType', $task['constraint']);
            $add($node, 'ConstraintDate', $task['constraint_date'] === null ? null : $task['constraint_date'].'T00:00:00');
            $add($node, 'Deadline', $task['deadline'] === null ? null : $task['deadline'].'T00:00:00');
            $add($node, 'CalendarUID', $task['calendar'] ?? -1);
            $add($node, 'Notes', $task['notes'] ? '…' : null);
            foreach ($predecessors[$task['uid']] ?? [] as $link) {
                $child = $node->appendChild($document->createElement('PredecessorLink'));
                $add($child, 'PredecessorUID', $link['predecessor']);
                $add($child, 'Type', $link['type']);
                $add($child, 'LinkLag', $link['lag_tenths']);
                $add($child, 'LagFormat', in_array($link['lag_units'], self::PERCENT_UNITS, true) ? 19 : (in_array($link['lag_units'], self::ELAPSED_UNITS, true) ? 8 : 7));
            }
        }

        $read = $this->xml->import((string) $document->saveXML());

        // Said every time: these parts of the file are not read at all, so they cannot be counted.
        return new ImportedSchedule($read->name, $read->startDate, $read->workingWeekdays, $read->entries, $read->links, [...$read->warnings, ['code' => 'mpp_not_read', 'detail' => 1]], $read->calendarExceptions);
    }
}
