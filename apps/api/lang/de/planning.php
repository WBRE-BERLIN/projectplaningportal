<?php

return [
    'default_schedule' => 'Terminplan',

    // Labels in exported files.
    'export' => [
        'sheet' => 'Terminplan',
        'columns' => ['number' => 'Nr.', 'name' => 'Bezeichnung', 'kind' => 'Art', 'trade' => 'Gewerk', 'start' => 'Start', 'finish' => 'Ende', 'duration' => 'Dauer (AT)', 'total_float' => 'Gesamtpuffer (AT)', 'free_float' => 'Freier Puffer (AT)', 'critical' => 'Kritisch', 'predecessors' => 'Vorgänger', 'contract_date' => 'Vertragstermin', 'overrun' => 'Verzug (AT)', 'progress' => 'Fortschritt (%)'],
        'kinds' => ['task' => 'Vorgang', 'group' => 'Sammelvorgang', 'milestone' => 'Meilenstein'],
        'types' => ['FS' => 'EA', 'SS' => 'AA', 'FF' => 'EE', 'SF' => 'AE'],
        'yes' => 'ja',
        'no' => 'nein',
        'workdays' => 'AT',
        'late' => ':days AT zu spät',
        'finish' => 'Fertigstellung',
        'as_of' => 'Stand',
        'page' => 'Seite',
        'critical_path' => 'Kritischer Pfad',
        'non_working' => 'Arbeitsfrei',
        'contract_date' => 'Vertragstermin',
        'week' => 'KW',
        'months' => ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
    ],
    'import' => [
        'non_working' => 'Arbeitsfrei (aus der Projektdatei)',
        'extra_working_day' => 'Sonderarbeitstag (aus der Projektdatei)',
    ],
];
