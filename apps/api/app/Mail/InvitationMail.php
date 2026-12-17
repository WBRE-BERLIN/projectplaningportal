<?php

namespace App\Mail;

use Carbon\CarbonInterface;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class InvitationMail extends Mailable
{
    public function __construct(
        public string $organizationName,
        public ?string $inviterName,
        public string $url,
        public CarbonInterface $expiresAt,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: __('mail.invitation.subject', ['organization' => $this->organizationName]));
    }

    public function content(): Content
    {
        return new Content(text: 'mail.invitation');
    }
}
