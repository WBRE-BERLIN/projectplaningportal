<?php

namespace App\Exports;

use App\Scheduling\WorkCalendar;
use TCPDF;

/**
 * The schedule as a Gantt chart on landscape pages. The whole time span is fitted to the page
 * width; rows continue on further pages. Dates come from the engine, nothing is calculated here.
 */
final class ScheduleGanttPdf
{
    public const FORMATS = ['a3' => 'A3', 'a4' => 'A4'];

    private const MARGIN = 10.0;

    private const ROW = 6.0;

    private const HEAD = 9.0;

    private const TITLE = 12.0;

    private const FOOT = 8.0;

    private TCPDF $pdf;

    /** @var array<string, array{0: int, 1: int, 2: int}> */
    private array $colors = [];

    private float $listWidth;

    private float $chartLeft;

    private float $chartWidth;

    private int $firstDay;

    private int $days;

    private float $dayWidth;

    /** Renders the document and returns its bytes. */
    public function render(ScheduleExportData $data, string $format = 'a3'): string
    {
        foreach (config('takto.colors') as $name => $hex) {
            $this->colors[$name] = array_map('hexdec', str_split(ltrim($hex, '#'), 2));
        }
        $this->colors['white'] = [255, 255, 255];

        $this->pdf = new TCPDF('L', 'mm', self::FORMATS[$format] ?? 'A3', true, 'UTF-8');
        $this->pdf->SetCreator('Takto');
        $this->pdf->SetTitle($data->schedule->project->name.' – '.$data->schedule->name);
        $this->pdf->setPrintHeader(false);
        $this->pdf->setPrintFooter(false);
        $this->pdf->SetMargins(self::MARGIN, self::MARGIN, self::MARGIN);
        $this->pdf->SetAutoPageBreak(false);
        $this->pdf->SetLineWidth(0.1);

        $pageWidth = $format === 'a4' ? 297.0 : 420.0;
        $pageHeight = $format === 'a4' ? 210.0 : 297.0;
        $this->listWidth = $format === 'a4' ? 82.0 : 104.0;
        $this->chartLeft = self::MARGIN + $this->listWidth;
        $this->chartWidth = $pageWidth - self::MARGIN - $this->chartLeft;
        $this->timeline($data);

        $top = self::MARGIN + self::TITLE + self::HEAD;
        $perPage = max(1, (int) floor(($pageHeight - self::MARGIN - self::FOOT - $top) / self::ROW));
        $pages = max(1, (int) ceil(count($data->rows) / $perPage));
        $calendar = new WorkCalendar($data->calendar, $this->firstDay);

        for ($page = 0; $page < $pages; $page++) {
            $this->pdf->AddPage();
            $rows = array_slice($data->rows, $page * $perPage, $perPage);
            $height = count($rows) * self::ROW;
            $this->title($data, $page + 1, $pages, $pageWidth);
            $this->shade($calendar, $top, $height);
            $this->scale($top - self::HEAD);
            $boxes = $this->rows($rows, $top);
            $this->links($data, $boxes);
            $this->frame($top, $height);
            if ($page === $pages - 1) {
                $this->legend($data, $pageHeight - self::MARGIN - 4);
            }
        }

        return $this->pdf->Output('', 'S');
    }

    /** From the Monday of the first week to the Sunday after the last date. */
    private function timeline(ScheduleExportData $data): void
    {
        $first = (int) WorkCalendar::parseDay($data->schedule->project->start_date);
        $last = $first + 27;
        foreach ($data->rows as $row) {
            foreach (['earlyStart', 'earlyFinish'] as $key) {
                $day = WorkCalendar::parseDay($row['dates'][$key] ?? null);
                if ($day !== null) {
                    $first = min($first, $day);
                    $last = max($last, $day);
                }
            }
        }
        $this->firstDay = $first - (WorkCalendar::weekday($first) - 1);
        $last += 7 - WorkCalendar::weekday($last);
        $this->days = $last - $this->firstDay + 1;
        $this->dayWidth = $this->chartWidth / $this->days;
    }

    private function x(int $day): float
    {
        return $this->chartLeft + ($day - $this->firstDay) * $this->dayWidth;
    }

    private function color(string $name, string $target = 'fill'): void
    {
        [$r, $g, $b] = $this->colors[$name];
        match ($target) {
            'fill' => $this->pdf->SetFillColor($r, $g, $b),
            'draw' => $this->pdf->SetDrawColor($r, $g, $b),
            default => $this->pdf->SetTextColor($r, $g, $b),
        };
    }

    /** Text in one line, cut with an ellipsis if it does not fit. */
    private function text(float $x, float $y, float $width, string $text, string $align = 'L', string $style = '', float $size = 7, string $color = 'ink'): void
    {
        $this->pdf->SetFont('dejavusans', $style, $size);
        $this->color($color, 'text');
        if ($this->pdf->GetStringWidth($text) > $width - 1) {
            while ($text !== '' && $this->pdf->GetStringWidth($text.'…') > $width - 1) {
                $text = mb_substr($text, 0, -1);
            }
            $text = $text === '' ? '' : rtrim($text).'…';
        }
        $this->pdf->SetXY($x, $y);
        $this->pdf->Cell($width, self::ROW, $text, 0, 0, $align, false, '', 0, false, 'T', 'M');
    }

    private function date(?string $iso): string
    {
        return $iso === null ? '' : substr($iso, 8, 2).'.'.substr($iso, 5, 2).'.'.substr($iso, 2, 2);
    }

    private function title(ScheduleExportData $data, int $page, int $pages, float $pageWidth): void
    {
        $project = $data->schedule->project;
        $name = ($project->number ? $project->number.' · ' : '').$project->name.' – '.$data->schedule->name;
        $this->text(self::MARGIN, self::MARGIN, $pageWidth - 2 * self::MARGIN - 110, $name, 'L', 'B', 11);
        $info = ($data->projectFinish ? __('planning.export.finish').': '.$this->date($data->projectFinish).'   ' : '')
            .__('planning.export.as_of').': '.now()->format('d.m.Y').'   '.__('planning.export.page').' '.$page.'/'.$pages;
        $this->text($pageWidth - self::MARGIN - 110, self::MARGIN, 110, $info, 'R', '', 7, 'ink-muted');
    }

    /** Days without work, as far as a day is wide enough to be seen. */
    private function shade(WorkCalendar $calendar, float $top, float $height): void
    {
        if ($this->dayWidth < 0.25 || $height <= 0) {
            return;
        }
        $worked = array_flip($calendar->workingWeekdays());
        for ($day = $this->firstDay; $day < $this->firstDay + $this->days; $day++) {
            if ($calendar->isWorkingDay($day)) {
                continue;
            }
            $this->color(isset($worked[WorkCalendar::weekday($day)]) ? 'warn-soft' : 'surface-sunken');
            $this->pdf->Rect($this->x($day), $top, $this->dayWidth, $height, 'F');
        }
    }

    /** Months on top; below them calendar weeks or days, whichever still fits. */
    private function scale(float $y): void
    {
        $this->color('surface-sunken');
        $this->pdf->Rect(self::MARGIN, $y, $this->listWidth + $this->chartWidth, self::HEAD, 'F');
        $columns = __('planning.export.columns');
        $this->text(self::MARGIN + 1, $y + 1.5, 12, $columns['number'], 'L', 'B', 6, 'ink-muted');
        $this->text(self::MARGIN + 13, $y + 1.5, $this->listWidth - 45, $columns['name'], 'L', 'B', 6, 'ink-muted');
        $this->text($this->chartLeft - 32, $y + 1.5, 16, $columns['start'], 'L', 'B', 6, 'ink-muted');
        $this->text($this->chartLeft - 16, $y + 1.5, 16, $columns['finish'], 'L', 'B', 6, 'ink-muted');

        $months = __('planning.export.months');
        $this->color('line', 'draw');
        $monthStart = $this->firstDay;
        for ($day = $this->firstDay; $day <= $this->firstDay + $this->days; $day++) {
            $end = $day === $this->firstDay + $this->days;
            if ($end || ($day > $this->firstDay && gmdate('j', $day * 86400) === '1')) {
                $width = $this->x($day) - $this->x($monthStart);
                $label = $months[(int) gmdate('n', $monthStart * 86400) - 1].' '.gmdate($width > 14 ? 'Y' : 'y', $monthStart * 86400);
                if ($width > 7) {
                    $this->text($this->x($monthStart), $y - 0.8, $width, $label, 'L', 'B', 6, 'ink-muted');
                }
                $this->pdf->Line($this->x($monthStart), $y, $this->x($monthStart), $y + self::HEAD / 2);
                $monthStart = $day;
            }
        }
        $weekWidth = 7 * $this->dayWidth;
        for ($day = $this->firstDay; $day < $this->firstDay + $this->days; $day++) {
            if ($this->dayWidth >= 3.2) {
                $this->text($this->x($day), $y + 3.6, $this->dayWidth, gmdate('j', $day * 86400), 'C', '', 5, 'ink-muted');
            } elseif ($weekWidth >= 5 && WorkCalendar::weekday($day) === 1) {
                $week = (int) gmdate('W', $day * 86400);
                $this->text($this->x($day), $y + 3.6, $weekWidth, ($weekWidth >= 9 ? __('planning.export.week').' ' : '').$week, 'L', '', 5, 'ink-muted');
                $this->pdf->Line($this->x($day), $y + self::HEAD / 2, $this->x($day), $y + self::HEAD);
            }
        }
    }

    /**
     * The list on the left and the bars. Returns where each bar sits, for the links.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, array{0: float, 1: float, 2: float}> task id => [left, right, middle y]
     */
    private function rows(array $rows, float $top): array
    {
        $boxes = [];
        foreach ($rows as $index => $row) {
            $task = $row['task'];
            $dates = $row['dates'];
            $kind = $task->kind->value;
            $y = $top + $index * self::ROW;
            $middle = $y + self::ROW / 2;

            $this->color('line', 'draw');
            $this->pdf->Line(self::MARGIN, $y + self::ROW, $this->chartLeft + $this->chartWidth, $y + self::ROW);
            $indent = min($row['depth'], 6) * 2.5;
            $this->text(self::MARGIN + 1, $y, 12, $row['number'], 'L', '', 6, 'ink-muted');
            $this->text(self::MARGIN + 13 + $indent, $y, $this->listWidth - 45 - $indent, $task->name, 'L', $kind === 'group' ? 'B' : '');
            $this->text($this->chartLeft - 32, $y, 16, $this->date($dates['earlyStart'] ?? null), 'L', '', 6);
            $this->text($this->chartLeft - 16, $y, 16, $kind === 'milestone' ? '' : $this->date($dates['earlyFinish'] ?? null), 'L', '', 6);

            $start = WorkCalendar::parseDay($dates['earlyStart'] ?? null);
            $finish = WorkCalendar::parseDay($dates['earlyFinish'] ?? null);
            if ($start === null || $finish === null) {
                continue;
            }
            $color = $row['trade'] ? 'trade-'.$row['trade']->color : 'ink-muted';
            if ($row['trade']) {
                $this->color($color);
                $this->pdf->Rect(self::MARGIN + 11, $y + 1.2, 0.9, self::ROW - 2.4, 'F');
            }

            if ($kind === 'milestone') {
                // Pushed by a predecessor, a milestone marks the end of its day; with its own date, the beginning.
                $pushed = $task->start_date !== $dates['earlyStart'] && $row['predecessors'] !== '';
                $x = $this->x($start + ($pushed ? 1 : 0));
                $r = 1.9;
                $overrun = (int) ($dates['deadlineOverrunDays'] ?? 0);
                $late = $overrun > 0;
                $contractDay = $late ? WorkCalendar::parseDay($task->start_date) : null;
                if ($contractDay !== null && $contractDay >= $this->firstDay) {
                    // From the contractual date to where the milestone lands.
                    $this->color('critical', 'draw');
                    $this->pdf->SetLineWidth(0.3);
                    $this->pdf->Line($this->x($contractDay), $y + 0.8, $this->x($contractDay), $y + self::ROW - 0.8);
                    $this->pdf->Line($this->x($contractDay), $middle, $x, $middle);
                    $this->pdf->SetLineWidth(0.1);
                }
                $this->color($row['trade'] ? $color : 'accent');
                $this->color($late || $task->is_contractual ? ($late ? 'critical' : 'ink') : 'white', 'draw');
                $this->pdf->SetLineWidth($task->is_contractual ? 0.4 : 0.1);
                $this->pdf->Polygon([$x, $middle - $r, $x + $r, $middle, $x, $middle + $r, $x - $r, $middle], 'DF');
                $this->pdf->SetLineWidth(0.1);
                $room = $this->chartLeft + $this->chartWidth - ($x + $r + 1);
                if ($room > 8) {
                    $label = $task->name.($late ? ' · '.__('planning.export.late', ['days' => $overrun]) : '');
                    $this->text($x + $r + 0.5, $y, $room, $label, 'L', 'B', 5.5, $late ? 'critical' : 'ink');
                }
                $boxes[$task->id] = [$x - $r, $x + $r, $middle];

                continue;
            }

            $left = $this->x($start);
            $right = max($this->x($finish + 1), $left + 0.6);
            if ($kind === 'group') {
                $this->color('ink');
                $this->pdf->Rect($left, $middle - 0.9, $right - $left, 1.1, 'F');
                $this->pdf->Polygon([$left, $middle - 0.9, $left + 1.2, $middle - 0.9, $left, $middle + 1.2], 'F');
                $this->pdf->Polygon([$right, $middle - 0.9, $right - 1.2, $middle - 0.9, $right, $middle + 1.2], 'F');

                continue;
            }
            $this->color($color);
            $this->color(($dates['critical'] ?? false) ? 'critical' : $color, 'draw');
            $this->pdf->SetLineWidth(($dates['critical'] ?? false) ? 0.45 : 0.1);
            $this->pdf->Rect($left, $y + 1.3, $right - $left, self::ROW - 2.6, 'DF');
            $this->pdf->SetLineWidth(0.1);
            if ($right - $left > 12) {
                $this->text($left + 0.3, $y, $right - $left - 0.6, $task->name, 'L', '', 5.5, 'white');
            }
            $boxes[$task->id] = [$left, $right, $middle];
        }

        return $boxes;
    }

    /**
     * Right-angled connectors between bars that are on this page.
     *
     * @param  array<string, array{0: float, 1: float, 2: float}>  $boxes
     */
    private function links(ScheduleExportData $data, array $boxes): void
    {
        $this->color('ink-muted', 'draw');
        $this->color('ink-muted');
        $stub = 1.2;
        foreach ($data->dependencies as $dependency) {
            $from = $boxes[$dependency->predecessor_id] ?? null;
            $to = $boxes[$dependency->successor_id] ?? null;
            if ($from === null || $to === null) {
                continue;
            }
            $leavesRight = in_array($dependency->type, ['FS', 'FF'], true);
            $entersLeft = in_array($dependency->type, ['FS', 'SS'], true);
            $sx = $leavesRight ? $from[1] : $from[0];
            $ex = $entersLeft ? $to[0] : $to[1];
            $exit = $sx + ($leavesRight ? $stub : -$stub);
            $entry = $ex + ($entersLeft ? -$stub : $stub);
            [$y1, $y2] = [$from[2], $to[2]];

            if ($leavesRight === ! $entersLeft) {
                $x = $leavesRight ? max($exit, $entry) : min($exit, $entry);
                $points = [$sx, $y1, $x, $y1, $x, $y2, $ex, $y2];
            } elseif ($leavesRight ? $exit <= $entry : $exit >= $entry) {
                $points = [$sx, $y1, $exit, $y1, $exit, $y2, $ex, $y2];
            } else {
                $between = $y1 + ($y2 > $y1 ? self::ROW / 2 : -self::ROW / 2);
                $points = [$sx, $y1, $exit, $y1, $exit, $between, $entry, $between, $entry, $y2, $ex, $y2];
            }
            $this->pdf->PolyLine($points, 'D');
            $back = $entersLeft ? -1.0 : 1.0;
            $this->pdf->Polygon([$ex, $y2, $ex + $back, $y2 - 0.6, $ex + $back, $y2 + 0.6], 'F');
        }
    }

    private function frame(float $top, float $height): void
    {
        $this->color('ink-muted', 'draw');
        $this->pdf->Rect(self::MARGIN, $top - self::HEAD, $this->listWidth + $this->chartWidth, $height + self::HEAD, 'D');
        $this->pdf->Line($this->chartLeft, $top - self::HEAD, $this->chartLeft, $top + $height);
        $this->pdf->Line(self::MARGIN, $top, $this->chartLeft + $this->chartWidth, $top);
    }

    private function legend(ScheduleExportData $data, float $y): void
    {
        $x = self::MARGIN;
        $entry = function (string $color, string $label, bool $outline = false) use (&$x, $y): void {
            $this->color($outline ? 'white' : $color);
            $this->color($color, 'draw');
            $this->pdf->SetLineWidth($outline ? 0.45 : 0.1);
            $this->pdf->Rect($x, $y + 1.5, 5, 2.6, 'DF');
            $this->pdf->SetLineWidth(0.1);
            $this->pdf->SetFont('dejavusans', '', 6);
            $width = $this->pdf->GetStringWidth($label) + 3;
            $this->text($x + 6, $y - 0.2, $width, $label, 'L', '', 6, 'ink-muted');
            $x += 6 + $width + 3;
        };
        $trades = [];
        foreach ($data->rows as $row) {
            if ($row['trade']) {
                $trades[$row['trade']->id] = $row['trade'];
            }
        }
        usort($trades, fn ($a, $b) => strcmp($a->name, $b->name));
        foreach ($trades as $trade) {
            $entry('trade-'.$trade->color, $trade->name);
        }
        $entry('critical', __('planning.export.critical_path'), true);
        $entry('surface-sunken', __('planning.export.non_working'));
    }
}
