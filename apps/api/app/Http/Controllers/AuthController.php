<?php

namespace App\Http\Controllers;

use App\Support\OrganizationContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    private const MAX_ATTEMPTS = 5;

    public function login(Request $request, OrganizationContext $context): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
            'remember' => ['boolean'],
        ]);

        $throttleKey = Str::lower($data['email']).'|'.$request->ip();
        if (RateLimiter::tooManyAttempts($throttleKey, self::MAX_ATTEMPTS)) {
            throw ValidationException::withMessages(['email' => 'throttled'])->status(429);
        }

        $credentials = ['email' => Str::lower($data['email']), 'password' => $data['password']];
        if (! Auth::attempt($credentials, $data['remember'] ?? false)) {
            RateLimiter::hit($throttleKey, 60);

            // One message for unknown address and wrong password alike.
            throw ValidationException::withMessages(['email' => 'invalid_credentials']);
        }

        RateLimiter::clear($throttleKey);
        $request->session()->regenerate();
        $request->session()->put(OrganizationContext::AUTH_METHOD_KEY, 'password');

        return response()->json($context->sessionPayload($request));
    }

    public function logout(Request $request): JsonResponse
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->json(null, 204);
    }

    public function me(Request $request, OrganizationContext $context): JsonResponse
    {
        return response()->json($context->sessionPayload($request));
    }

    public function switchOrganization(Request $request, OrganizationContext $context): JsonResponse
    {
        $data = $request->validate(['organization_id' => ['required', 'uuid']]);

        $membership = $context->memberships($request->user())->firstWhere('organization_id', $data['organization_id']);
        abort_if($membership === null, 403, 'not_a_member');
        abort_unless(
            $context->isSelectable($membership, $request->session()->get(OrganizationContext::AUTH_METHOD_KEY)),
            403,
            'microsoft_required',
        );

        $request->session()->put(OrganizationContext::SESSION_KEY, $membership->organization_id);

        return response()->json($context->sessionPayload($request));
    }
}
