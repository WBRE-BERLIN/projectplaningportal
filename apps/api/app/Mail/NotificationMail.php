<?php

namespace App\Mail;

use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/** One notification as a short plain-text mail with a link into the project. */
class NotificationMail extends Mailable
{
    public function __construct(public string $subjectLine, public string $body, public string $url) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: $this->subjectLine);
    }

    public function content(): Content
    {
        return new Content(text: 'mail.notification');
    }
}
