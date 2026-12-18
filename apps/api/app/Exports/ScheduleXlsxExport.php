<?php

namespace App\Exports;

use App\Support\ProgressRollup;
use DateTimeImmutable;
use DateTimeZone;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Options;
use OpenSpout\Writer\XLSX\Writer;

/** The schedule as a spreadsheet: one row per entry, dates as real dates. */
final class ScheduleXlsxExport
{
    /** Writes the file and returns its path; the caller deletes it. */
    public function write(ScheduleExportData $data, string $directory): string
    {
        if (! is_dir($directory)) {
            mkdir($directory, 0775, true);
        }
        $path = $directory.'/'.bin2hex(random_bytes(12)).'.xlsx';

        $options = new Options(tempFolder: $directory);
        // Widths in characters, in the order of the columns below.
        foreach ([8, 44, 16, 18, 12, 12, 11, 17, 17, 10, 22, 15, 12, 15] as $index => $width) {
            $options->setColumnWidth($width, $index + 1);
        }
        $writer = new Writer($options);
        $writer->openToFile($path);
        $writer->getCurrentSheet()->setName(__('planning.export.sheet'));

        $columns = __('planning.export.columns');
        $writer->addRow(Row::fromValuesWithStyle(array_values($columns), new Style(fontBold: true)));

        $dateStyle = new Style(format: 'dd.mm.yyyy');
        $bold = new Style(fontBold: true);
        $date = fn (?string $value) => $value === null
            ? Cell::fromValue('')
            : new Cell\DateTimeCell(new DateTimeImmutable($value, new DateTimeZone('UTC')), $dateStyle);

        $progress = ProgressRollup::of(collect($data->rows)->pluck('task'));
        foreach ($data->rows as $row) {
            $task = $row['task'];
            $dates = $row['dates'];
            $kind = $task->kind->value;
            $isGroup = $kind === 'group';
            $writer->addRow(new Row([
                Cell::fromValue($row['number']),
                Cell::fromValue(str_repeat('    ', $row['depth']).$task->name, $isGroup ? $bold : null),
                Cell::fromValue(__('planning.export.kinds.'.$kind)),
                Cell::fromValue($row['trade']?->name ?? ''),
                $date($dates['earlyStart'] ?? null),
                $date($dates['earlyFinish'] ?? null),
                Cell::fromValue($kind === 'task' ? $task->duration_days : ''),
                Cell::fromValue($dates['totalFloatDays'] ?? ''),
                Cell::fromValue($dates['freeFloatDays'] ?? ''),
                Cell::fromValue($dates === null ? '' : __($dates['critical'] ? 'planning.export.yes' : 'planning.export.no')),
                Cell::fromValue($row['predecessors']),
                $date($task->is_contractual ? $task->start_date : null),
                Cell::fromValue($dates['deadlineOverrunDays'] ?? ''),
                Cell::fromValue($progress[$task->id] ?? 0),
            ]));
        }
        $writer->close();

        return $path;
    }
}
