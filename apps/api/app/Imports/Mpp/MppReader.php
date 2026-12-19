<?php

namespace App\Imports\Mpp;

use App\Imports\InvalidImportFile;

/**
 * Reads the tasks and links out of a Microsoft Project file (.mpp) as Project 2010 and later
 * write it ("MPP14"). The format is not published; the layout followed here is the one the
 * open-source library MPXJ (LGPL, mpxj.org) worked out, and this class is a port of the part of
 * its MPP14 reader that Takto needs. Nothing is calculated: the values are the file's own.
 *
 * @phpstan-type RawTask array{uid: int, id: int, name: ?string, level: int, summary: bool, milestone: bool, manual: bool, active: bool,
 *     start: ?string, finish: ?string, minutes: ?float, elapsed: bool, percent: int, constraint: int, constraint_date: ?string,
 *     deadline: ?string, calendar: ?int, recurring: bool, external: bool, notes: bool}
 * @phpstan-type RawLink array{predecessor: int, successor: int, type: int, lag_tenths: int, lag_units: int}
 */
final class MppReader
{
    private const MAGIC = 0xFADFADBA;

    private const DIR = '   114';

    /** Keys of the project's properties. */
    private const PROP_TASK_FIELD_MAPS = [131092, 50331668];

    private const PROP_PASSWORD_FLAG = 893386752;

    private const PROP_START = 37748738;

    private const PROP_MINUTES_PER_DAY = 37748765;

    private const PROP_MINUTES_PER_WEEK = 37748766;

    private const PROP_DAYS_PER_MONTH = 37753743;

    /** The week a calendar falls back on, in the layout of a calendar's own data. */
    private const PROP_CALENDAR_HOURS = 37753736;

    private const PROP_CALENDAR_NAME = 37748750;

    /** Kinds of data a calendar keeps with its texts. */
    private const CALENDAR_NAME = 1;

    private const CALENDAR_DATA = 8;

    /** Seven days of 60 bytes each, Sunday first; the exceptions follow. */
    private const CALENDAR_WEEK_SIZE = 420;

    private const CALENDAR_EXCEPTION_SIZE = 92;

    /** Numbers of the task fields, as the file's field map names them. */
    private const F_NAME = 14;

    private const F_NOTES = 15;

    private const F_CONSTRAINT_TYPE = 17;

    private const F_CONSTRAINT_DATE = 18;

    private const F_ID = 23;

    private const F_DURATION = 29;

    private const F_PERCENT = 32;

    private const F_START = 35;

    private const F_FINISH = 36;

    private const F_OUTLINE_LEVELS = [249, 85];

    private const F_UNIQUE_ID = 86;

    private const F_CREATED = 93;

    private const F_DURATION_UNITS = 152;

    /** Where the unit stands when the file does not keep field 152 in the block. */
    private const F_DURATION_UNITS_IN_BLOCK = 181;

    private const F_SUBPROJECT_TASK_ID = 242;

    private const F_CALENDAR = 401;

    private const F_DEADLINE = 437;

    private const F_MANUAL_START = 1283;

    private const F_MANUAL_FINISH = 1284;

    private const F_MANUAL_DURATION = 1288;

    private const F_MANUAL_DURATION_UNITS = 1289;

    private const NULL_TASK_SIZE = 16;

    /** Duration units that count calendar time instead of working time. */
    private const ELAPSED_UNITS = [4, 6, 8, 10, 12, 20];

    private CompoundFile $file;

    /** @var array<int, string> */
    private array $props = [];

    /** @var array<int, array{block: int, offset: int, fixed: bool, var: bool}> by field number */
    private array $fields = [];

    private int $maxFixedSize = 0;

    public int $minutesPerDay = 480;

    public int $minutesPerWeek = 2400;

    public int $daysPerMonth = 20;

    public ?string $startDate = null;

    /** @var list<RawTask> in the order of the plan */
    public array $tasks = [];

    /** @var list<RawLink> */
    public array $links = [];

    /**
     * The project's calendar: the working days of its week, Monday first, and its own exceptions.
     * Null when the file's calendars cannot be read.
     *
     * @var array{weekdays: list<bool>, exceptions: list<array{from: string, to: string, working: bool}>}|null
     */
    public ?array $calendar = null;

    /** @throws InvalidImportFile */
    public function __construct(string $bytes)
    {
        $this->file = new CompoundFile($bytes);
        $format = $this->file->has("\x01CompObj") ? $this->file->stream("\x01CompObj") : '';
        if (! str_contains($format, 'MSProject.MPP')) {
            throw new InvalidImportFile('not_mpp');
        }
        if (! str_contains($format, 'MSProject.MPP14')) {
            // Project 98 to 2007: another layout.
            throw new InvalidImportFile('mpp_old_format');
        }
        if (! $this->file->has('Props14') || ! $this->file->has(self::DIR.'/Props') || ! $this->file->has(self::DIR.'/TBkndTask/FixedData')) {
            throw new InvalidImportFile('damaged');
        }
        $outer = $this->properties($this->file->stream('Props14'));
        if ((ord(($outer[self::PROP_PASSWORD_FLAG] ?? "\0")[0]) & 0xFF) !== 0) {
            throw new InvalidImportFile('mpp_password');
        }
        $this->props = $this->properties($this->file->stream(self::DIR.'/Props'));
        $this->minutesPerDay = $this->positive(self::PROP_MINUTES_PER_DAY, 480);
        $this->minutesPerWeek = $this->positive(self::PROP_MINUTES_PER_WEEK, 2400);
        $this->daysPerMonth = $this->positive(self::PROP_DAYS_PER_MONTH, 20);
        $this->startDate = isset($this->props[self::PROP_START]) ? $this->date($this->props[self::PROP_START], 0) : null;

        $this->fieldMap();
        $application = preg_match('/Microsoft.Project.(\d+)\.0/', $format, $m) === 1 ? (int) $m[1] : 16;
        $this->readTasks($application);
        try {
            $this->readCalendar($application);
        } catch (InvalidImportFile) {
            // The plan itself was read; it goes on without the file's calendar.
            $this->calendar = null;
        }
    }

    /** @return array<int, string> */
    private function properties(string $data): array
    {
        $map = [];
        if (strlen($data) < 16) {
            return $map;
        }
        $count = self::u16($data, 12);
        $at = 16;
        for ($found = 0; $found < $count && $at + 12 <= strlen($data); $found++) {
            $size = self::i32($data, $at);
            $key = self::i32($data, $at + 4);
            $at += 12;
            if ($size < 1 || $at + $size > strlen($data)) {
                break;
            }
            $map[$key] = substr($data, $at, $size);
            $at += $size + ($size % 2);
        }

        return $map;
    }

    private function positive(int $key, int $default): int
    {
        $value = isset($this->props[$key]) && strlen($this->props[$key]) >= 4 ? self::i32($this->props[$key], 0) : 0;

        return $value > 0 ? $value : $default;
    }

    /** Where the file keeps every task field: 28 bytes a field. */
    private function fieldMap(): void
    {
        $data = null;
        foreach (self::PROP_TASK_FIELD_MAPS as $key) {
            $data ??= $this->props[$key] ?? null;
        }
        if ($data === null) {
            throw new InvalidImportFile('mpp_no_field_map');
        }
        $block = 0;
        $last = 0;
        for ($at = 0; $at + 28 <= strlen($data); $at += 28) {
            $offset = self::u16($data, $at + 4);
            $type = self::i32($data, $at + 12);
            $category = self::u16($data, $at + 20);
            $number = $type & 0xFFFF;
            $fixed = false;
            if ($category !== 0x0B && $category !== 0x64 && $offset !== 0xFFFF) {
                $fixed = true;
                if ($offset < $last) {
                    $block++;
                }
                $last = $offset;
                if ($block === 0) {
                    $this->maxFixedSize = max($this->maxFixedSize, $offset + 4);
                }
            }
            // Only task fields; the first entry for a number stands.
            if (($type & 0xFFFF0000) === 0x0B400000) {
                $this->fields[$number] ??= ['block' => $block, 'offset' => $offset, 'fixed' => $fixed, 'var' => ! $fixed && $offset === 0xFFFF && $category !== 0x0B && $category !== 0x64];
            }
        }
        foreach ([self::F_ID, self::F_UNIQUE_ID, self::F_START, self::F_FINISH, self::F_DURATION] as $needed) {
            if (! ($this->fields[$needed]['fixed'] ?? false)) {
                throw new InvalidImportFile('mpp_no_field_map');
            }
        }
    }

    private function readTasks(int $application): void
    {
        $dir = self::DIR.'/TBkndTask/';
        [$varOffsets, $varTypes] = $this->varMeta($this->file->stream($dir.'VarMeta'));
        $var = $this->file->stream($dir.'Var2Data');
        $meta = $this->fixedMeta($this->file->stream($dir.'FixedMeta'), fn () => 47);
        $data = $this->fixedData($meta, $this->file->stream($dir.'FixedData'), $this->maxFixedSize);
        // Every item counts, also one without a block.
        $count = count($meta);
        $meta2 = $this->fixedMeta($this->file->stream($dir.'Fixed2Meta'), function (int $available, int $items) use ($count) {
            $size = 92;
            $distance = PHP_INT_MIN;
            foreach ([92, 93, 94, 95, 96] as $test) {
                if ($available % $test !== 0) {
                    continue;
                }
                if (intdiv($available, $test) === $count) {
                    return $test;
                }
                $testDistance = $items * $test - $available;
                if ($testDistance <= 0 && $testDistance > $distance) {
                    $size = $test;
                    $distance = $testDistance;
                }
            }

            return $size;
        });
        $data2 = $this->fixedData($meta2, $this->file->stream($dir.'Fixed2Data'), 0);

        // Which block holds each task: later blocks win, deleted ones are left out.
        $uidAt = $this->fields[self::F_UNIQUE_ID]['offset'];
        $map = [];
        for ($i = $count - 1; $i > 2; $i--) {
            $block = $data[$i] ?? null;
            if ($block === null || ($data2[$i] ?? null) === null) {
                continue;
            }
            $flags = self::i32($meta[$i], 0);
            if (($flags & 0x02) !== 0) {
                $map[self::u16($block, 0)] ??= -1;
            } elseif (strlen($block) === self::NULL_TASK_SIZE) {
                $map[self::i32($block, 0)] ??= $i;
            } elseif ($this->maxFixedSize === 0 || intdiv(strlen($block) * 100, $this->maxFixedSize) > 75) {
                $uid = self::i32($block, $uidAt);
                if ((! isset($map[$uid]) || isset($varTypes[$uid])) && (! isset($map[$uid]) || ($flags & 0x04) === 0)) {
                    $map[$uid] = $i;
                }
            }
        }
        ksort($map);

        // Where the second meta block keeps "active" and "manually scheduled".
        $modeBits = [8, 0x40, 0x80];
        $byId = [];
        foreach ($map as $uid => $index) {
            if ($index < 0 || ! isset($data[$index])) {
                continue;
            }
            $block = $data[$index];
            if (strlen($block) === self::NULL_TASK_SIZE || $uid === 0) {
                continue;
            }
            $block = str_pad($block, $this->maxFixedSize + 8, "\0");
            $metaIndex = $index;
            while ($metaIndex > 3 && $this->zeroDuplicate($meta, $data, $metaIndex) && $this->zeroDuplicate($meta2, $data2, $metaIndex) && (self::i32($meta[$metaIndex - 1], 0) & 0x06) === 0) {
                $metaIndex--;
            }
            $m1 = $meta[$metaIndex];
            $m2 = $meta2[$metaIndex] ?? '';
            $blocks = [$block, $data2[$index] ?? ''];

            $id = (int) $this->fixed($blocks, self::F_ID, 'i32');
            $name = $this->string($var, $varOffsets, $uid, self::F_NAME);
            $manual = strlen($m2) >= $modeBits[0] + 4 && (self::i32($m2, $modeBits[0]) & $modeBits[2]) !== 0;
            $active = strlen($m2) < $modeBits[0] + 4 || (self::i32($m2, $modeBits[0]) & $modeBits[1]) !== 0;

            $start = $this->fixed($blocks, self::F_START, 'date');
            $finish = $this->fixed($blocks, self::F_FINISH, 'date');
            $created = $this->fixed($blocks, self::F_CREATED, 'date');
            if ($manual) {
                $start = $this->fixed($blocks, self::F_MANUAL_START, 'date') ?? $start;
                $finish = $this->fixed($blocks, self::F_MANUAL_FINISH, 'date') ?? $finish;
            }
            // An empty row that still has a block.
            if ($name === null && ($start === null || $finish === null || $created === null)) {
                continue;
            }
            // Two blocks on the same row: the one with a name is the task.
            if (isset($byId[$id])) {
                if (! isset($varTypes[$uid])) {
                    continue;
                }
            }

            $durationField = $manual && isset($this->fields[self::F_MANUAL_DURATION]) ? self::F_MANUAL_DURATION : self::F_DURATION;
            $unitsField = $durationField === self::F_MANUAL_DURATION ? self::F_MANUAL_DURATION_UNITS : self::F_DURATION_UNITS;
            $raw = $this->fixed($blocks, $durationField, 'i32');
            // Some files keep the unit with the texts instead of in the block.
            $units = ((int) ($this->fixed($blocks, $unitsField, 'u16') ?? $this->small($var, $varOffsets, $uid, $unitsField) ?? $this->fixed($blocks, self::F_DURATION_UNITS_IN_BLOCK, 'u16') ?? 7)) & 0x1F;
            $percent = (int) ($this->fixed($blocks, self::F_PERCENT, 'u16') ?? 0);
            $calendar = $this->fixed($blocks, self::F_CALENDAR, 'i32');

            $task = [
                'uid' => $uid,
                'id' => $id,
                'name' => $name,
                'level' => max(1, (int) ($this->fixed($blocks, self::F_OUTLINE_LEVELS[0], 'u16') ?? $this->fixed($blocks, self::F_OUTLINE_LEVELS[1], 'u16') ?? 1)),
                'summary' => false,
                'milestone' => strlen($m1) >= 14 && (self::i32($m1, 10) & 0x02) !== 0,
                'manual' => $manual,
                'active' => $active,
                'start' => $start,
                'finish' => $finish,
                // The file counts tenths of a minute.
                'minutes' => $raw === null || $raw === -1 ? null : $raw / 10,
                'elapsed' => in_array($units, self::ELAPSED_UNITS, true),
                'percent' => $percent >= 0 && $percent <= 100 ? $percent : 0,
                'constraint' => (int) ($this->fixed($blocks, self::F_CONSTRAINT_TYPE, 'u16') ?? 0),
                'constraint_date' => $this->fixed($blocks, self::F_CONSTRAINT_DATE, 'date'),
                'deadline' => $this->fixed($blocks, self::F_DEADLINE, 'date'),
                'calendar' => $calendar === null || $calendar === -1 ? null : (int) $calendar,
                'recurring' => self::u16($block, 40) === 2,
                'external' => ((int) ($this->fixed($blocks, self::F_SUBPROJECT_TASK_ID, 'i32') ?? 0)) !== 0,
                'notes' => isset($varOffsets[$uid][self::F_NOTES]),
            ];
            $byId[$id][] = $task;
        }
        ksort($byId);
        foreach ($byId as $rows) {
            // The real task of a row is the one with a name.
            usort($rows, fn (array $a, array $b) => ($b['name'] !== null) <=> ($a['name'] !== null));
            $this->tasks[] = $rows[0];
        }
        // A summary task is one with tasks below it.
        foreach ($this->tasks as $i => $task) {
            $this->tasks[$i]['summary'] = isset($this->tasks[$i + 1]) && $this->tasks[$i + 1]['level'] > $task['level'];
        }

        $this->readLinks($application);
    }

    private function readLinks(int $application): void
    {
        $dir = self::DIR.'/TBkndCons/';
        if (! $this->file->has($dir.'FixedMeta') || ! $this->file->has($dir.'FixedData')) {
            return;
        }
        $metaBytes = $this->file->stream($dir.'FixedMeta');
        $data = $this->file->stream($dir.'FixedData');
        if (strlen($metaBytes) < 16) {
            return;
        }
        $count = self::i32($metaBytes, 8);
        $known = array_flip(array_column($this->tasks, 'uid'));
        [$unitsAt, $lagAt] = $application > 14 ? [18, 14] : [14, 16];
        for ($i = 0; $i < $count && 16 + ($i + 1) * 10 <= strlen($metaBytes); $i++) {
            $item = substr($metaBytes, 16 + $i * 10, 10);
            $offset = self::i32($item, 4);
            if (self::u16($item, 0) !== 0 || $offset < 0 || $offset + 20 > strlen($data)) {
                continue;
            }
            $row = substr($data, $offset, 20);
            $from = self::i32($row, 4);
            $to = self::i32($row, 8);
            if ($from === 0 || $to === 0 || $from === $to || ! isset($known[$from], $known[$to])) {
                continue;
            }
            $this->links[] = ['predecessor' => $from, 'successor' => $to, 'type' => self::u16($row, 12), 'lag_tenths' => self::i32($row, $lagAt), 'lag_units' => self::u16($row, $unitsAt) & 0x1F];
        }
    }

    /** The calendar the project names as its own, with the days it leaves to its base calendar filled in. */
    private function readCalendar(int $application): void
    {
        $dir = self::DIR.'/TBkndCal/';
        foreach (['VarMeta', 'Var2Data', 'FixedMeta', 'FixedData'] as $stream) {
            if (! $this->file->has($dir.$stream)) {
                return;
            }
        }
        [$varOffsets] = $this->varMeta($this->file->stream($dir.'VarMeta'));
        $var = $this->file->stream($dir.'Var2Data');
        $meta = $this->fixedMeta($this->file->stream($dir.'FixedMeta'), fn () => 10);
        $data = $this->fixedData($meta, $this->file->stream($dir.'FixedData'), 12);
        [$idAt, $baseAt] = $application > 14 ? [8, 0] : [0, 4];

        $fallbackData = $this->props[self::PROP_CALENDAR_HOURS] ?? null;
        // Without anything said: Monday to Friday.
        $fallback = $this->calendarWeek($fallbackData, [false, true, true, true, true, true, false]);

        /** @var array<int, array{base: ?int, name: ?string, days: list<?bool>, exceptions: list<array{from: string, to: string, working: bool}>}> $calendars */
        $calendars = [];
        foreach ($data as $block) {
            if (strlen($block) < 12) {
                continue;
            }
            $id = self::i32($block, $idAt);
            $base = self::i32($block, $baseAt);
            if ($id <= 0 || isset($calendars[$id])) {
                continue;
            }
            $own = $this->varBytes($var, $varOffsets, $id, self::CALENDAR_DATA);
            $isBase = $base <= 0 || $base === $id;
            if ($isBase) {
                $own ??= $fallbackData;
            }
            $calendars[$id] = [
                'base' => $isBase ? null : $base,
                'name' => $this->string($var, $varOffsets, $id, self::CALENDAR_NAME),
                // A base calendar takes the fallback for a day it leaves open, a derived one asks its base.
                'days' => $own === null ? ($isBase ? $fallback : array_fill(0, 7, null)) : $this->calendarWeek($own, $base <= 0 ? $fallback : null),
                'exceptions' => $own === null ? [] : $this->calendarExceptions($own),
            ];
        }
        // A derived calendar without its base does not count.
        foreach ($calendars as $id => $calendar) {
            if ($calendar['base'] !== null && ($calendars[$calendar['base']]['name'] ?? null) === null) {
                unset($calendars[$id]);
            }
        }
        if ($calendars === []) {
            return;
        }

        $wanted = isset($this->props[self::PROP_CALENDAR_NAME]) ? $this->text($this->props[self::PROP_CALENDAR_NAME]) : null;
        $chosen = null;
        foreach ([$wanted, 'Standard'] as $name) {
            foreach ($calendars as $id => $calendar) {
                if ($chosen === null && $name !== null && $calendar['name'] !== null && mb_strtolower($calendar['name']) === mb_strtolower($name)) {
                    $chosen = $id;
                }
            }
        }
        $chosen ??= array_key_first($calendars);

        $weekdays = [];
        // The file's week begins on Sunday.
        foreach ([1, 2, 3, 4, 5, 6, 0] as $day) {
            $at = $chosen;
            $working = null;
            for ($steps = 0; $steps < 20 && $at !== null && isset($calendars[$at]) && $working === null; $steps++) {
                $working = $calendars[$at]['days'][$day];
                $at = $calendars[$at]['base'];
            }
            $weekdays[] = $working ?? ($day !== 0 && $day !== 6);
        }
        $this->calendar = ['weekdays' => $weekdays, 'exceptions' => $calendars[$chosen]['exceptions']];
    }

    /**
     * Which days of the week are worked; null for a day the calendar leaves open and nothing fills.
     *
     * @param  list<bool>|null  $fallback
     * @return list<?bool> Sunday first
     */
    private function calendarWeek(?string $data, ?array $fallback): array
    {
        $days = [];
        for ($day = 0; $day < 7; $day++) {
            $at = $day * 60;
            if ($data === null || $at + 4 > strlen($data) || self::u16($data, $at) === 1) {
                $days[] = $fallback[$day] ?? null;
            } else {
                // Worked when the day has hours.
                $days[] = self::u16($data, $at + 2) > 0;
            }
        }

        return $days;
    }

    /**
     * The exceptions behind a calendar's week: 92 bytes each, then the name.
     *
     * @return list<array{from: string, to: string, working: bool}> by date
     */
    private function calendarExceptions(string $data): array
    {
        $exceptions = [];
        $length = strlen($data);
        $count = $length >= self::CALENDAR_WEEK_SIZE + 2 ? self::u16($data, self::CALENDAR_WEEK_SIZE) : 0;
        $at = self::CALENDAR_WEEK_SIZE + 4;
        for ($i = 0; $i < $count && $at + self::CALENDAR_EXCEPTION_SIZE <= $length; $i++) {
            $from = self::u16($data, $at);
            $to = self::u16($data, $at + 2);
            // A rule that repeats (every year, every second week …) names its first and last day here,
            // not the days it means: over more than one day it is left out rather than read as one long break.
            $kind = self::u16($data, $at + 72);
            $repeats = $kind >= 2 && $kind <= 7 && ! ($kind === 7 && self::u16($data, $at + 76) === 1);
            if ($from !== 0xFFFF && $to !== 0xFFFF && $from <= $to && ! ($repeats && $from < $to)) {
                $exceptions[] = ['from' => $this->day($from), 'to' => $this->day($to), 'working' => self::u16($data, $at + 14) !== 0];
            }
            $name = self::i32($data, $at + 88);
            if ($name < 0 || $name > $length) {
                break;
            }
            $at += self::CALENDAR_EXCEPTION_SIZE + $name + (4 - $name % 4) % 4;
        }
        usort($exceptions, fn (array $a, array $b) => [$a['from'], $a['to']] <=> [$b['from'], $b['to']]);

        return $exceptions;
    }

    /**
     * @param  callable(int, int): int  $itemSize  from the bytes after the header and the count the header names
     * @return list<string>
     */
    private function fixedMeta(string $bytes, callable $itemSize): array
    {
        if (strlen($bytes) < 16 || self::u32($bytes, 0) !== self::MAGIC) {
            throw new InvalidImportFile('damaged');
        }
        $size = $itemSize(strlen($bytes) - 16, self::i32($bytes, 8));

        return $size <= 0 || strlen($bytes) === 16 ? [] : str_split(substr($bytes, 16, intdiv(strlen($bytes) - 16, $size) * $size), $size);
    }

    /**
     * @param  list<string>  $meta
     * @return array<int, string> the block of every item that has one
     */
    private function fixedData(array $meta, string $bytes, int $maxSize): array
    {
        $blocks = [];
        $count = count($meta);
        $length = strlen($bytes);
        foreach ($meta as $i => $item) {
            $offset = self::i32($item, 4);
            if ($offset < 0 || $offset > $length) {
                continue;
            }
            $size = $i + 1 === $count ? $length - $offset : self::i32($meta[$i + 1], 4) - $offset;
            $available = $length - $offset;
            if ($size < 0 || $size > $available) {
                $size = $maxSize === 0 ? $available : min($maxSize, $available);
            }
            if ($maxSize !== 0 && $size > $maxSize) {
                $size = $maxSize;
            }
            if ($size > 0) {
                $blocks[$i] = substr($bytes, $offset, $size);
            }
        }

        return $blocks;
    }

    /**
     * @param  list<string>  $meta
     * @param  array<int, string>  $data
     */
    private function zeroDuplicate(array $meta, array $data, int $index): bool
    {
        return ! isset($data[$index - 1]) && isset($meta[$index - 1], $meta[$index]) && self::i32($meta[$index - 1], 4) === self::i32($meta[$index], 4);
    }

    /**
     * @return array{0: array<int, array<int, int>>, 1: array<int, true>} offset by task and field; the tasks that have any
     */
    private function varMeta(string $bytes): array
    {
        if (strlen($bytes) < 24) {
            return [[], []];
        }
        $magic = self::u32($bytes, 0);
        if ($magic !== 0 && $magic !== self::MAGIC) {
            throw new InvalidImportFile('damaged');
        }
        $count = self::i32($bytes, 8);
        $offsets = [];
        $has = [];
        for ($i = 0, $at = 24; $i < $count && $at + 12 <= strlen($bytes); $i++, $at += 12) {
            $uid = self::i32($bytes, $at);
            $offsets[$uid][self::u16($bytes, $at + 8)] = self::i32($bytes, $at + 4);
            $has[$uid] = true;
        }

        return [$offsets, $has];
    }

    /** @param  array<int, array<int, int>>  $offsets */
    private function string(string $var, array $offsets, int $uid, int $field): ?string
    {
        $raw = $this->varBytes($var, $offsets, $uid, $field);

        return $raw === null ? null : $this->text($raw);
    }

    /**
     * The bytes kept for one field of one item.
     *
     * @param  array<int, array<int, int>>  $offsets
     */
    private function varBytes(string $var, array $offsets, int $uid, int $field): ?string
    {
        $offset = $offsets[$uid][$field] ?? null;
        if ($offset === null || $offset < 0 || $offset + 4 > strlen($var)) {
            return null;
        }
        $size = self::i32($var, $offset);
        if ($size < 0 || $offset + 4 + $size > strlen($var)) {
            return null;
        }

        return substr($var, $offset + 4, $size);
    }

    private function text(string $raw): ?string
    {
        $raw = substr($raw, 0, strlen($raw) - (strlen($raw) % 2));
        // Up to the first zero character.
        for ($end = 0; $end + 1 < strlen($raw); $end += 2) {
            if ($raw[$end] === "\0" && $raw[$end + 1] === "\0") {
                break;
            }
        }
        $text = trim((string) mb_convert_encoding(substr($raw, 0, $end), 'UTF-8', 'UTF-16LE'));

        return $text === '' ? null : $text;
    }

    /**
     * A small number kept with the texts.
     *
     * @param  array<int, array<int, int>>  $offsets
     */
    private function small(string $var, array $offsets, int $uid, int $field): ?int
    {
        $offset = $offsets[$uid][$field] ?? null;
        if ($offset === null || $offset < 0 || $offset + 6 > strlen($var) || self::i32($var, $offset) < 2) {
            return null;
        }

        return self::u16($var, $offset + 4);
    }

    /**
     * @param  array{0: string, 1: string}  $blocks
     * @param  'i32'|'u16'|'date'  $as
     */
    private function fixed(array $blocks, int $field, string $as): int|string|null
    {
        $where = $this->fields[$field] ?? null;
        if ($where === null || ! $where['fixed']) {
            return null;
        }
        $block = $blocks[$where['block']] ?? '';
        $need = $as === 'u16' ? 2 : 4;
        if (strlen($block) < $where['offset'] + $need) {
            return null;
        }

        return match ($as) {
            'i32' => self::i32($block, $where['offset']),
            'u16' => self::u16($block, $where['offset']),
            'date' => $this->date($block, $where['offset']),
        };
    }

    /** Days since the end of 1983 and tenths of a minute into the day; only the day is taken. */
    private function date(string $bytes, int $offset): ?string
    {
        if ($offset + 4 > strlen($bytes)) {
            return null;
        }
        $days = self::u16($bytes, $offset + 2);
        if ($days <= 1 || $days === 0xFFFF) {
            return null;
        }
        $time = self::u16($bytes, $offset);
        if ($days < 100 && $time !== 0xFFFF && ($time * 6) % 60 !== 0) {
            return null;
        }

        return $this->day($days);
    }

    private function day(int $sinceEpoch): string
    {
        return gmdate('Y-m-d', gmmktime(0, 0, 0, 12, 31, 1983) + $sinceEpoch * 86400);
    }

    private static function u16(string $bytes, int $at): int
    {
        return $at + 2 <= strlen($bytes) ? ord($bytes[$at]) | (ord($bytes[$at + 1]) << 8) : 0;
    }

    private static function u32(string $bytes, int $at): int
    {
        return $at + 4 <= strlen($bytes) ? unpack('V', $bytes, $at)[1] : 0;
    }

    private static function i32(string $bytes, int $at): int
    {
        $value = self::u32($bytes, $at);

        return $value >= 0x80000000 ? $value - 0x100000000 : $value;
    }
}
