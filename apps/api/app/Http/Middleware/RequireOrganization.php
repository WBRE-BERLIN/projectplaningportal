<?php

namespace App\Http\Middleware;

use App\Enums\Role;
use App\Support\OrganizationContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Resolves the session's organization and exposes the membership as request attribute
 * "membership". With the "admin" parameter the route is limited to organization admins.
 */
class RequireOrganization
{
    public function __construct(private OrganizationContext $context) {}

    public function handle(Request $request, Closure $next, ?string $level = null): Response
    {
        $membership = $this->context->current($request);
        abort_if($membership === null, 403, 'no_organization');
        abort_if($level === 'admin' && $membership->role !== Role::Admin, 403, 'admin_required');

        $request->attributes->set('membership', $membership);

        return $next($request);
    }
}
