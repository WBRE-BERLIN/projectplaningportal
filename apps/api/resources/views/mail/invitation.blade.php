{!! $inviterName ? __('mail.invitation.intro_by', ['inviter' => $inviterName, 'organization' => $organizationName]) : __('mail.invitation.intro', ['organization' => $organizationName]) !!}

{!! __('mail.invitation.action') !!}
{!! $url !!}

{!! __('mail.invitation.expires', ['date' => $expiresAt->format('d.m.Y')]) !!}
