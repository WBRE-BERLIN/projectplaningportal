<?php

return [
    'invitation' => [
        'subject' => 'Einladung zu :organization in Takto',
        'intro' => 'Sie wurden eingeladen, in Takto mit :organization zusammenzuarbeiten.',
        'intro_by' => ':inviter lädt Sie ein, in Takto mit :organization zusammenzuarbeiten.',
        'action' => 'Einladung annehmen:',
        'expires' => 'Der Link ist bis :date gültig.',
    ],
    'password_reset' => [
        'subject' => 'Neues Passwort für Takto',
        'intro' => 'Für Ihr Takto-Konto wurde ein neues Passwort angefordert.',
        'action' => 'Neues Passwort festlegen:',
        'expires' => 'Der Link ist :minutes Minuten gültig und funktioniert einmal.',
        'ignore' => 'Wenn Sie das nicht waren, können Sie diese E-Mail ignorieren. Ihr Passwort bleibt unverändert.',
    ],
    'notification' => [
        'action' => 'Im Projekt ansehen:',
        'footer' => 'E-Mail-Benachrichtigungen können Sie in Takto unter „Konto“ abschalten.',
        'reasons' => ['weather' => 'Witterung', 'material' => 'Material fehlt', 'staff' => 'Personal fehlt', 'predecessor' => 'Vorleistung fehlt', 'planning' => 'Planung oder Freigabe fehlt', 'other' => 'Sonstiges'],
        'report_created' => [
            'subject' => ':project_name: Statusmeldung zu „:task_name“',
            'body' => ':actor_name hat im Projekt :project_name eine Statusmeldung zu „:task_name“ geschrieben.',
            'body_reason' => ':actor_name meldet im Projekt :project_name eine Störung bei „:task_name“: :reason.',
        ],
        'ticket_assigned' => [
            'subject' => ':project_name: Neues Ticket „:ticket_title“',
            'body' => 'Im Projekt :project_name gibt es ein Ticket für Ihr Gewerk: „:ticket_title“.',
        ],
        'ticket_done' => [
            'subject' => ':project_name: Ticket „:ticket_title“ erledigt',
            'body' => ':actor_name hat im Projekt :project_name das Ticket „:ticket_title“ als erledigt gemeldet.',
        ],
        'deadline_violated' => [
            'subject' => ':project_name: Vertragstermin „:task_name“ wird nicht gehalten',
            'body' => 'Im Projekt :project_name wird der Vertragstermin „:task_name“ nach der letzten Änderung nicht mehr gehalten (:days Arbeitstage zu spät).',
        ],
    ],
];
