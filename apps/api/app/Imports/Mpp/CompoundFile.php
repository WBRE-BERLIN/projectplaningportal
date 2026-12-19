<?php

namespace App\Imports\Mpp;

use App\Imports\InvalidImportFile;

/**
 * Reads a compound file (the container Microsoft Office used before 2007, and Microsoft Project
 * still uses): a small file system of storages (folders) and streams (files) inside one file.
 * Only reading, and only what a project file needs. Every offset is checked against the file,
 * chains are bounded, so a damaged or hostile file ends in InvalidImportFile, never in a loop.
 */
final class CompoundFile
{
    private const SIGNATURE = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";

    private const END = 0xFFFFFFFE;

    private const FREE = 0xFFFFFFFF;

    private const MAX_STREAM = 64 * 1024 * 1024;

    private int $sectorSize;

    private int $miniSectorSize;

    private int $miniCutoff;

    /** @var array<int, int> */
    private array $fat = [];

    /** @var array<int, int> */
    private array $miniFat = [];

    private string $miniStream = '';

    /** @var list<array{name: string, type: int, left: int, right: int, child: int, start: int, size: int}> */
    private array $entries = [];

    /** @var array<string, int> path (names joined by "/") to the entry */
    private array $paths = [];

    /** @throws InvalidImportFile */
    public function __construct(private readonly string $bytes)
    {
        if (strlen($bytes) < 512 || ! str_starts_with($bytes, self::SIGNATURE)) {
            throw new InvalidImportFile('not_compound');
        }
        $header = unpack('vminor/vmajor/vorder/vsector/vmini', $bytes, 24);
        $this->sectorSize = 1 << $header['sector'];
        $this->miniSectorSize = 1 << $header['mini'];
        if (! in_array($this->sectorSize, [512, 4096], true) || $this->miniSectorSize !== 64) {
            throw new InvalidImportFile('not_compound');
        }
        $h = unpack('VdirSectors/VfatSectors/VdirStart/Vtx/Vcutoff/VminiStart/VminiSectors/VdifatStart/VdifatSectors', $bytes, 40);
        $this->miniCutoff = $h['cutoff'];

        // Where the sectors of the allocation table are: 109 in the header, the rest chained.
        $fatSectors = array_values(unpack('V109', $bytes, 76));
        $next = $h['difatStart'];
        $perSector = intdiv($this->sectorSize, 4);
        for ($guard = 0; $next < self::END && $guard < 10000; $guard++) {
            $list = array_values(unpack('V'.$perSector, $this->sector($next)));
            $next = array_pop($list);
            array_push($fatSectors, ...$list);
        }
        foreach ($fatSectors as $sector) {
            if ($sector >= self::END) {
                continue;
            }
            array_push($this->fat, ...array_values(unpack('V'.$perSector, $this->sector($sector))));
        }

        $directory = $this->chain($h['dirStart'], null);
        for ($at = 0; $at + 128 <= strlen($directory); $at += 128) {
            $e = unpack('vlength/Ctype/Ccolor/Vleft/Vright/Vchild', $directory, $at + 64);
            $s = unpack('Vstart/Vsize/Vhigh', $directory, $at + 116);
            $length = max(0, min(64, $e['length']) - 2);
            $this->entries[] = [
                'name' => (string) mb_convert_encoding(substr($directory, $at, $length), 'UTF-8', 'UTF-16LE'),
                'type' => $e['type'], 'left' => $e['left'], 'right' => $e['right'], 'child' => $e['child'],
                'start' => $s['start'], 'size' => $s['high'] === 0 || $this->sectorSize === 512 ? $s['size'] : PHP_INT_MAX,
            ];
        }
        if ($this->entries === [] || $this->entries[0]['type'] !== 5) {
            throw new InvalidImportFile('not_compound');
        }
        $miniFat = $this->chain($h['miniStart'], null);
        $this->miniFat = $miniFat === '' ? [] : array_values(unpack('V*', $miniFat));
        $this->miniStream = $this->chain($this->entries[0]['start'], $this->entries[0]['size']);
        $this->walk($this->entries[0]['child'], '', 0);
    }

    /** Whether there is a stream at this path, e.g. "   114/TBkndTask/FixedData". */
    public function has(string $path): bool
    {
        return isset($this->paths[$path]) && $this->entries[$this->paths[$path]]['type'] === 2;
    }

    /** @throws InvalidImportFile when there is no such stream */
    public function stream(string $path): string
    {
        if (! $this->has($path)) {
            throw new InvalidImportFile('stream_missing');
        }
        $entry = $this->entries[$this->paths[$path]];
        if ($entry['size'] > self::MAX_STREAM) {
            throw new InvalidImportFile('too_large');
        }
        if ($entry['size'] < $this->miniCutoff) {
            $out = '';
            $seen = 0;
            for ($sector = $entry['start']; $sector < self::END && strlen($out) < $entry['size']; $sector = $this->miniFat[$sector] ?? self::END) {
                if (++$seen > 1 + intdiv($this->miniCutoff, 64)) {
                    throw new InvalidImportFile('damaged');
                }
                $out .= substr($this->miniStream, $sector * 64, 64);
            }

            return substr(str_pad($out, $entry['size'], "\0"), 0, $entry['size']);
        }

        return $this->chain($entry['start'], $entry['size']);
    }

    /** @return list<string> the names directly inside a storage */
    public function children(string $path): array
    {
        $prefix = $path === '' ? '' : $path.'/';
        $names = [];
        foreach (array_keys($this->paths) as $known) {
            if (str_starts_with($known, $prefix) && ! str_contains(substr($known, strlen($prefix)), '/')) {
                $names[] = substr($known, strlen($prefix));
            }
        }

        return $names;
    }

    /** The red-black tree of one storage, flattened into paths. */
    private function walk(int $id, string $prefix, int $depth): void
    {
        $stack = [$id];
        while ($stack !== []) {
            $id = array_pop($stack);
            if ($id === self::FREE || ! isset($this->entries[$id])) {
                continue;
            }
            $entry = $this->entries[$id];
            $path = $prefix.$entry['name'];
            if (isset($this->paths[$path]) || count($this->paths) > 100000 || $depth > 32) {
                // The same entry twice means a loop in the tree.
                throw new InvalidImportFile('damaged');
            }
            $this->paths[$path] = $id;
            $stack[] = $entry['left'];
            $stack[] = $entry['right'];
            if ($entry['type'] === 1) {
                $this->walk($entry['child'], $path.'/', $depth + 1);
            }
        }
    }

    private function sector(int $number): string
    {
        $at = ($number + 1) * $this->sectorSize;
        if ($number < 0 || $at + $this->sectorSize > strlen($this->bytes)) {
            // The last sector of a file may be cut short.
            if ($number >= 0 && $at < strlen($this->bytes)) {
                return str_pad(substr($this->bytes, $at), $this->sectorSize, "\0");
            }
            throw new InvalidImportFile('damaged');
        }

        return substr($this->bytes, $at, $this->sectorSize);
    }

    private function chain(int $start, ?int $size): string
    {
        if ($size !== null && $size > self::MAX_STREAM) {
            throw new InvalidImportFile('too_large');
        }
        $parts = [];
        $limit = $size === null ? count($this->fat) : intdiv($size, $this->sectorSize) + 1;
        for ($sector = $start; $sector < self::END; $sector = $this->fat[$sector] ?? self::END) {
            if (count($parts) > $limit) {
                throw new InvalidImportFile('damaged');
            }
            $parts[] = $this->sector($sector);
            if ($size !== null && count($parts) * $this->sectorSize >= $size) {
                break;
            }
        }
        $out = implode('', $parts);

        return $size === null ? $out : substr(str_pad($out, $size, "\0"), 0, $size);
    }
}
