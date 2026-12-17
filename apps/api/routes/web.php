<?php

use Illuminate\Support\Facades\Route;

// Every non-API path is handled by the single-page app (apps/web).
Route::fallback(function () {
    $index = config('takto.spa_index');

    if (! is_file($index)) {
        return response('Frontend not built. Run "npm run build" in the repository root.', 503)
            ->header('Content-Type', 'text/plain');
    }

    return response()->file($index, ['Content-Type' => 'text/html; charset=UTF-8', 'Cache-Control' => 'no-cache']);
});
