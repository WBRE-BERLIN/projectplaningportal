<?php

return [
    // Entry file of the built web frontend (apps/web builds into public/app).
    'spa_index' => env('TAKTO_SPA_INDEX', public_path('app/index.html')),

    // Shared secret for deployment endpoints (/ops/*). They answer 404 while this is empty.
    'ops_token' => env('TAKTO_OPS_TOKEN'),

    // First deployment only: if no organization exists yet, /ops/migrate creates this one and
    // e-mails an admin invitation to the address. Ignored afterwards.
    'bootstrap' => [
        'organization' => env('TAKTO_BOOTSTRAP_ORGANIZATION'),
        'admin_email' => env('TAKTO_BOOTSTRAP_ADMIN_EMAIL'),
    ],

    // Colours for exported files (PDF). They mirror the light theme of the UI kit
    // (packages/ui/tokens.json); a test keeps both in step.
    'colors' => [
        'trade-1' => '#1f6fb2',
        'trade-2' => '#a8500f',
        'trade-3' => '#0a7c6e',
        'trade-4' => '#8447a0',
        'trade-5' => '#a3324a',
        'trade-6' => '#586618',
        'trade-7' => '#6b5b4b',
        'trade-8' => '#3d4f8f',
        'critical' => '#b3261e',
        'ink' => '#172026',
        'ink-muted' => '#4f5b63',
        'line' => '#d8d4ca',
        'surface-sunken' => '#ebe9e3',
        'warn-soft' => '#fbefd0',
        'accent' => '#c2410c',
        'brand' => '#0b5d6b',
    ],
];
