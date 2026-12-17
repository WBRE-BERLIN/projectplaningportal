<?php

namespace App\Console\Commands;

use App\Enums\Role;
use App\Models\Organization;
use App\Support\Invitations;
use Illuminate\Console\Command;

class CreateOrganization extends Command
{
    protected $signature = 'takto:create-organization {name : Name of the organization} {email : E-mail address of its first admin}';

    protected $description = 'Create an organization and invite its first admin';

    public function handle(Invitations $invitations): int
    {
        $email = (string) $this->argument('email');
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $this->error('Not a valid e-mail address.');

            return self::FAILURE;
        }

        $organization = Organization::create(['name' => (string) $this->argument('name')]);
        [, $url] = $invitations->invite($organization, $email, Role::Admin, false, null);

        $this->info("Organization \"{$organization->name}\" created. Invitation for the first admin:");
        $this->line($url);

        return self::SUCCESS;
    }
}
