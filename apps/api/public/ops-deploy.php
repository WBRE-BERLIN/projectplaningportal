<?php

/*
 * Unpacks an uploaded release on hosting without shell access.
 *
 * The deployment pipeline uploads `release.zip` next to the application's `.env` (one directory above
 * this web root) and then calls this script with the ops token. The script replaces the code
 * directories with the archive's contents; `.env` and `storage/` data are left alone.
 *
 * Standalone on purpose: it must work before the application itself has been unpacked.
 */

declare(strict_types=1);

const MANAGED = ['app', 'bootstrap', 'config', 'database', 'lang', 'resources', 'routes', 'vendor', 'public/app'];

function fail(int $status, string $message): never
{
    http_response_code($status);
    header('Content-Type: text/plain; charset=utf-8');
    echo $message."\n";
    exit;
}

function opsToken(string $envFile): string
{
    foreach (@file($envFile, FILE_IGNORE_NEW_LINES) ?: [] as $line) {
        if (str_starts_with($line, 'TAKTO_OPS_TOKEN=')) {
            return trim(substr($line, strlen('TAKTO_OPS_TOKEN=')), " \t\"'");
        }
    }

    return '';
}

function removeTree(string $path): void
{
    if (is_link($path) || is_file($path)) {
        unlink($path);

        return;
    }
    if (! is_dir($path)) {
        return;
    }
    foreach (scandir($path) as $entry) {
        if ($entry !== '.' && $entry !== '..') {
            removeTree($path.'/'.$entry);
        }
    }
    rmdir($path);
}

$root = dirname(__DIR__);
$expected = opsToken($root.'/.env');
$header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
// Without the application's .htaccess (first deployment) Apache may drop the Authorization header.
$given = str_starts_with($header, 'Bearer ') ? substr($header, 7) : (string) ($_SERVER['HTTP_X_OPS_TOKEN'] ?? '');

if ($expected === '') {
    fail(404, 'Not found');
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || ! hash_equals($expected, $given)) {
    fail(403, 'Forbidden');
}
if (! class_exists(ZipArchive::class)) {
    fail(500, 'PHP zip extension is not available');
}

$archive = $root.'/release.zip';
$zip = new ZipArchive;
if (! is_file($archive) || $zip->open($archive) !== true) {
    fail(409, 'No readable release.zip found');
}

set_time_limit(300);
ignore_user_abort(true);

$count = $zip->numFiles;
foreach (MANAGED as $directory) {
    removeTree($root.'/'.$directory);
}
if (! $zip->extractTo($root)) {
    $zip->close();
    fail(500, 'Extracting the release failed; upload it again');
}
$zip->close();
unlink($archive);

if (function_exists('opcache_reset')) {
    opcache_reset();
}

fail(200, "Release unpacked: {$count} entries");
