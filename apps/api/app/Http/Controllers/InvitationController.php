<?php

namespace App\Http\Controllers;

use App\Enums\Role;
use App\Models\Invitation;
use App\Models\User;
use App\Support\Invitations;
use App\Support\MicrosoftOidc;
use App\Support\OrganizationContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class InvitationController extends Controller
{
    /** Public: what the holder of an invitation link is being invited to. */
    public function show(string $token, MicrosoftOidc $oidc): JsonResponse
    {
        $invitation = Invitation::findOpenByToken($token);
        abort_if($invitation === null, 404, 'invitation_invalid');

        return response()->json([
            'organization' => $invitation->organization->name,
            'email' => $invitation->email,
            'role' => $invitation->role->value,
            'is_external' => $invitation->is_external,
            'expires_at' => $invitation->expires_at->toDateString(),
            'account_exists' => User::query()->where('email', $invitation->email)->exists(),
            'password_allowed' => $invitation->organization->allow_password_login,
            'microsoft_available' => $oidc->isConfigured(),
        ]);
    }

    /** Public: accept as the signed-in user, or create a password account for the invited address. */
    public function accept(Request $request, string $token, Invitations $invitations, OrganizationContext $context): JsonResponse
    {
        $invitation = Invitation::findOpenByToken($token);
        abort_if($invitation === null, 404, 'invitation_invalid');

        $user = $request->user();
        if ($user === null) {
            abort_if(User::query()->where('email', $invitation->email)->exists(), 409, 'account_exists');
            abort_unless($invitation->organization->allow_password_login, 403, 'microsoft_required');

            $data = $request->validate([
                'name' => ['required', 'string', 'max:120'],
                'password' => ['required', 'string', Password::min(12)],
            ]);

            $user = User::create([
                'name' => $data['name'],
                'email' => $invitation->email,
                'password' => $data['password'],
                'email_verified_at' => now(),
            ]);
            Auth::login($user);
            $request->session()->regenerate();
            $request->session()->put(OrganizationContext::AUTH_METHOD_KEY, 'password');
        }

        $membership = $invitations->accept($invitation, $user);
        $request->session()->put(OrganizationContext::SESSION_KEY, $membership->organization_id);

        return response()->json($context->sessionPayload($request));
    }

    public function store(Request $request, Invitations $invitations): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'role' => ['required', Rule::enum(Role::class)],
            'is_external' => ['required', 'boolean'],
        ]);

        $membership = $request->attributes->get('membership');
        $alreadyMember = $membership->organization->memberships()
            ->whereHas('user', fn ($q) => $q->where('email', strtolower($data['email'])))
            ->exists();
        abort_if($alreadyMember, 422, 'already_member');

        [$invitation, $url] = $invitations->invite(
            $membership->organization,
            $data['email'],
            Role::from($data['role']),
            $data['is_external'],
            $request->user(),
        );

        return response()->json(['id' => $invitation->id, 'url' => $url], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $membership = $request->attributes->get('membership');
        $invitation = $membership->organization->invitations()->open()->findOrFail($id);
        $invitation->update(['revoked_at' => now()]);

        return response()->json(null, 204);
    }
}
