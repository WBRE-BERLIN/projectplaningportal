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
];
