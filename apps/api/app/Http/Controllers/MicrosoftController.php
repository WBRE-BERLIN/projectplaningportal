<?php

namespace App\Http\Controllers;

use App\Models\Invitation;
use App\Models\User;
use App\Support\Invitations;
use App\Support\MicrosoftIdentity;
use App\Support\MicrosoftOidc;
use App\Support\OrganizationContext;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Throwable;

/**
 * A Microsoft account is identified by tenant id + object id only. It is never matched to
 * an existing user by e-mail address, because that claim is not verified across tenants.
 * A new Microsoft account therefore gets access in one of two ways: by accepting an
 * invitation, or by a signed-in user linking it to their own account.
 */
class MicrosoftController extends Controller
{
    private const SESSION_KEY = 'microsoft_flow';

    public function redirect(Request $request, MicrosoftOidc $oidc): RedirectResponse
    {
        $link = $request->boolean('link') && $request->user() !== null;
        if (! $oidc->isConfigured()) {
            return redirect(($link ? '/konto' : '/login').'?error=microsoft_unavailable');
        }

        $flow = [
            'state' => Str::random(40),
            'nonce' => Str::random(40),
            'invitation' => $request->query('invitation'),
            'link' => $link,
        ];
        $request->session()->put(self::SESSION_KEY, $flow);

        return redirect()->away($oidc->authorizeUrl($flow['state'], $flow['nonce']));
    }

    public function callback(Request $request, MicrosoftOidc $oidc, Invitations $invitations): RedirectResponse
    {
        $flow = $request->session()->pull(self::SESSION_KEY);
        $token = is_array($flow) && is_string($flow['invitation'] ?? null) ? $flow['invitation'] : null;
        $failUrl = $token !== null ? '/einladung/'.$token : '/login';

        $stateOk = is_array($flow) && is_string($request->query('state')) && hash_equals($flow['state'], $request->query('state'));
        if (! $stateOk || ! is_string($request->query('code'))) {
            return redirect($failUrl.'?error=microsoft_failed');
        }

        try {
            $identity = $oidc->identityFromCode($request->query('code'), $flow['nonce']);
        } catch (Throwable $e) {
            report($e);

            return redirect($failUrl.'?error=microsoft_failed');
        }

        $known = User::query()
            ->where('microsoft_tid', $identity->tenantId)
            ->where('microsoft_oid', $identity->objectId)
            ->first();

        if ($flow['link'] && $request->user() !== null) {
            return $this->link($request->user(), $known, $identity);
        }

        $invitation = $token !== null ? Invitation::findOpenByToken($token) : null;
        if ($token !== null && $invitation === null) {
            return redirect($failUrl.'?error=invitation_invalid');
        }

        $user = $known;
        if ($user === null) {
            if ($invitation === null) {
                return redirect('/login?error=no_access');
            }

            $email = collect([$invitation->email, $identity->email])
                ->filter()
                ->first(fn (string $candidate) => ! User::query()->where('email', $candidate)->exists());
            if ($email === null) {
                // The address already has an account: sign in there first, then accept or link.
                return redirect($failUrl.'?error=account_exists');
            }

            $user = User::create([
                'name' => $identity->name,
                'email' => $email,
                'microsoft_tid' => $identity->tenantId,
                'microsoft_oid' => $identity->objectId,
                'email_verified_at' => now(),
            ]);
        }

        Auth::login($user);
        $request->session()->regenerate();
        $request->session()->put(OrganizationContext::AUTH_METHOD_KEY, 'microsoft');

        if ($invitation !== null) {
            $membership = $invitations->accept($invitation, $user);
            $request->session()->put(OrganizationContext::SESSION_KEY, $membership->organization_id);
        }

        return redirect('/');
    }

    private function link(User $user, ?User $known, MicrosoftIdentity $identity): RedirectResponse
    {
        if ($known !== null && ! $known->is($user)) {
            return redirect('/konto?error=microsoft_in_use');
        }

        $user->update(['microsoft_tid' => $identity->tenantId, 'microsoft_oid' => $identity->objectId]);

        return redirect('/konto?linked=1');
    }
}
