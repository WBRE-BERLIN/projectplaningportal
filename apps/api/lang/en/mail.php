<?php

return [
    'invitation' => [
        'subject' => 'Invitation to :organization on Takto',
        'intro' => 'You have been invited to work with :organization on Takto.',
        'intro_by' => ':inviter invites you to work with :organization on Takto.',
        'action' => 'Accept the invitation:',
        'expires' => 'The link is valid until :date.',
    ],
    'password_reset' => [
        'subject' => 'New password for Takto',
        'intro' => 'A new password was requested for your Takto account.',
        'action' => 'Set a new password:',
        'expires' => 'The link is valid for :minutes minutes and works once.',
        'ignore' => 'If this was not you, you can ignore this e-mail. Your password stays unchanged.',
    ],
    'notification' => [
        'action' => 'Open the project:',
        'footer' => 'You can turn off e-mail notifications in Takto under "Account".',
        'reasons' => ['weather' => 'weather', 'material' => 'material missing', 'staff' => 'staff missing', 'predecessor' => 'preceding work missing', 'planning' => 'plans or approval missing', 'other' => 'other'],
        'report_created' => [
            'subject' => ':project_name: status report on ":task_name"',
            'body' => ':actor_name wrote a status report on ":task_name" in project :project_name.',
            'body_reason' => ':actor_name reports a disruption at ":task_name" in project :project_name: :reason.',
        ],
        'ticket_assigned' => [
            'subject' => ':project_name: new ticket ":ticket_title"',
            'body' => 'Project :project_name has a ticket for your trade: ":ticket_title".',
        ],
        'ticket_done' => [
            'subject' => ':project_name: ticket ":ticket_title" done',
            'body' => ':actor_name marked the ticket ":ticket_title" in project :project_name as done.',
        ],
        'deadline_violated' => [
            'subject' => ':project_name: contractual date ":task_name" will be missed',
            'body' => 'After the latest change the contractual date ":task_name" in project :project_name is missed by :days working days.',
        ],
    ],
];
