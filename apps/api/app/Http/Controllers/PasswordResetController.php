<?php

namespace App\Http\Controllers;

use App\Mail\PasswordResetMail;
use App\Models\User;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password as PasswordRule;

/**
 * "Forgot password" for accounts that sign in with e-mail and password. An account that only
 * signs in with Microsoft gets no password this way; access still comes from invitations only.
 */
class PasswordResetController extends Controller
{
    /** Public. The answer never tells whether the address has an account. */
    public function forgot(Request $request): JsonResponse
    {
        $data = $request->validate(['email' => ['required', 'string', 'email', 'max:255']]);

        $user = User::query()->where('email', Str::lower($data['email']))->first();
        $broker = Password::broker();
        if ($user !== null && $user->hasPassword() && ! $broker->getRepository()->recentlyCreatedToken($user)) {
            $token = $broker->createToken($user);
            $url = url('/passwort-zuruecksetzen/'.$token.'?email='.urlencode($user->email));
            Mail::to($user->email)->send(new PasswordResetMail($url, (int) config('auth.passwords.users.expire')));
        }

        return response()->json(null, 204);
    }

    /** Public. Sets the new password; the link works once. */
    public function reset(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'token' => ['required', 'string', 'max:255'],
            'password' => ['required', 'string', PasswordRule::min(12)],
        ]);
        $data['email'] = Str::lower($data['email']);

        $status = Password::broker()->reset($data, function (User $user, string $password): void {
            abort_unless($user->hasPassword(), 422, 'reset_invalid');
            // A new remember token signs out every device that was kept signed in.
            $user->forceFill(['password' => $password, 'remember_token' => Str::random(60)])->save();
            event(new PasswordReset($user));
        });
        abort_unless($status === Password::PASSWORD_RESET, 422, 'reset_invalid');

        return response()->json(null, 204);
    }
}
