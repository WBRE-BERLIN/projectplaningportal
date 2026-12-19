<?php

return [
    'default_schedule' => 'Schedule',

    // Labels in exported files.
    'export' => [
        'sheet' => 'Schedule',
        'columns' => ['number' => 'No.', 'name' => 'Name', 'kind' => 'Kind', 'trade' => 'Trade', 'start' => 'Start', 'finish' => 'Finish', 'duration' => 'Duration (WD)', 'total_float' => 'Total float (WD)', 'free_float' => 'Free float (WD)', 'critical' => 'Critical', 'predecessors' => 'Predecessors', 'contract_date' => 'Contractual date', 'overrun' => 'Overrun (WD)', 'progress' => 'Progress (%)'],
        'kinds' => ['task' => 'Task', 'group' => 'Group', 'milestone' => 'Milestone'],
        'types' => ['FS' => 'FS', 'SS' => 'SS', 'FF' => 'FF', 'SF' => 'SF'],
        'yes' => 'yes',
        'no' => 'no',
        'workdays' => 'WD',
        'late' => ':days WD late',
        'finish' => 'Finish',
        'as_of' => 'As of',
        'page' => 'Page',
        'critical_path' => 'Critical path',
        'non_working' => 'Non-working',
        'contract_date' => 'Contractual date',
        'week' => 'CW',
        'months' => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    ],
    'import' => [
        'non_working' => 'Non-working (from the project file)',
        'extra_working_day' => 'Extra working day (from the project file)',
    ],
];
