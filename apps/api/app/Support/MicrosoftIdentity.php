<?php

namespace App\Support;

final readonly class MicrosoftIdentity
{
    public function __construct(
        public string $tenantId,
        public string $objectId,
        public string $name,
        public ?string $email,
    ) {}
}
