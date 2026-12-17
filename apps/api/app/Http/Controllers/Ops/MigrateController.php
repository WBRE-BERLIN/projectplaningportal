<?php

namespace App\Http\Controllers\Ops;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Organization;
use App\Support\Invitations;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Artisan;
use Throwable;

/**
 * Runs pending database migrations. The hosting has no shell for the deploy pipeline,
 * so the pipeline calls this endpoint after uploading a release.
 */
class MigrateController extends Controller
{
    public function __invoke(Request $request, Invitations $invitations): Response
    {
        $expected = (string) config('takto.ops_token');
        abort_if($expected === '', 404);
        abort_unless(hash_equals($expected, (string) $request->bearerToken()), 403);

        $exitCode = Artisan::call('migrate', ['--force' => true]);
        $output = Artisan::output();

        if ($exitCode === 0) {
            try {
                $output .= $this->bootstrapFirstOrganization($invitations);
            } catch (Throwable $e) {
                report($e);
                $output .= "First organization could not be created (is the mail configuration correct?).\n";
                $exitCode = 1;
            }
        }

        return response($output, $exitCode === 0 ? 200 : 500)->header('Content-Type', 'text/plain');
    }

    /** The invitation link is only e-mailed, never returned: this response ends up in build logs. */
    private function bootstrapFirstOrganization(Invitations $invitations): string
    {
        $name = config('takto.bootstrap.organization');
        $email = config('takto.bootstrap.admin_email');
        if (blank($name) || blank($email) || Organization::query()->exists()) {
            return '';
        }

        $organization = Organization::create(['name' => $name]);
        try {
            $invitations->invite($organization, $email, Role::Admin, false, null);
        } catch (Throwable $e) {
            // Leave no organization behind without a way in; the next run tries again.
            $organization->forceDelete();
            throw $e;
        }

        return "First organization created, admin invitation sent by e-mail.\n";
    }
}
