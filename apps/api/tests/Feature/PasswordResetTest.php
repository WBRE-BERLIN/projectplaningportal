<?php

namespace Tests\Feature;

use App\Mail\PasswordResetMail;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

class PasswordResetTest extends TestCase
{
    use RefreshDatabase;

    private const NEW_PASSWORD = 'a-new-long-passphrase';

    /** Asks for the mail and returns the token from its link. */
    private function requestLink(User $user): string
    {
        Mail::fake();
        $this->postJson('/api/password/forgot', ['email' => strtoupper($user->email)])->assertNoContent();

        $token = null;
        Mail::assertSent(PasswordResetMail::class, function (PasswordResetMail $mail) use ($user, &$token) {
            $this->assertTrue($mail->hasTo($user->email));
            $this->assertSame(1, preg_match('#/passwort-zuruecksetzen/([^?]+)\?email=#', $mail->url, $match));
            $token = $match[1];

            return true;
        });

        return (string) $token;
    }

    public function test_the_link_from_the_mail_sets_a_new_password_once(): void
    {
        $user = User::factory()->create(['email' => 'jana@example.test']);
        $token = $this->requestLink($user);

        $this->assertStringContainsString('Neues Passwort festlegen', (new PasswordResetMail('https://takto.test/x', 60))->render());

        $reset = ['email' => 'jana@example.test', 'token' => $token, 'password' => self::NEW_PASSWORD];
        $this->postJson('/api/password/reset', $reset)->assertNoContent();
        $this->assertGuest();
        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $user->fresh()->password));
        $this->assertNotSame($user->remember_token, $user->fresh()->remember_token);

        $this->postJson('/api/password/reset', [...$reset, 'password' => 'another-long-passphrase'])
            ->assertStatus(422)->assertJsonPath('message', 'reset_invalid');
        $this->postJson('/api/login', ['email' => 'jana@example.test', 'password' => self::NEW_PASSWORD])->assertOk();
    }

    public function test_unknown_addresses_and_microsoft_only_accounts_get_the_same_answer_and_no_mail(): void
    {
        Mail::fake();
        User::factory()->create(['email' => 'sso@example.test', 'password' => null, 'microsoft_tid' => 't', 'microsoft_oid' => 'o']);

        $this->postJson('/api/password/forgot', ['email' => 'nobody@example.test'])->assertNoContent();
        $this->postJson('/api/password/forgot', ['email' => 'sso@example.test'])->assertNoContent();
        $this->postJson('/api/password/forgot', ['email' => 'not-an-address'])->assertStatus(422);

        Mail::assertNothingSent();
        $this->assertDatabaseCount('password_reset_tokens', 0);
    }

    public function test_a_second_request_within_a_minute_sends_no_second_mail(): void
    {
        $user = User::factory()->create(['email' => 'jana@example.test']);
        $this->requestLink($user);

        $this->postJson('/api/password/forgot', ['email' => 'jana@example.test'])->assertNoContent();
        Mail::assertSent(PasswordResetMail::class, 1);
    }

    public function test_wrong_token_expired_token_and_short_password_are_refused(): void
    {
        $user = User::factory()->create(['email' => 'jana@example.test']);
        $token = $this->requestLink($user);

        $this->postJson('/api/password/reset', ['email' => 'jana@example.test', 'token' => 'wrong', 'password' => self::NEW_PASSWORD])
            ->assertStatus(422)->assertJsonPath('message', 'reset_invalid');
        $this->postJson('/api/password/reset', ['email' => 'other@example.test', 'token' => $token, 'password' => self::NEW_PASSWORD])
            ->assertStatus(422)->assertJsonPath('message', 'reset_invalid');
        $this->postJson('/api/password/reset', ['email' => 'jana@example.test', 'token' => $token, 'password' => 'short'])
            ->assertStatus(422)->assertJsonValidationErrors('password');

        $this->travel(61)->minutes();
        $this->postJson('/api/password/reset', ['email' => 'jana@example.test', 'token' => $token, 'password' => self::NEW_PASSWORD])
            ->assertStatus(422)->assertJsonPath('message', 'reset_invalid');
        $this->assertTrue(Hash::check('password', $user->fresh()->password));
    }

    public function test_a_microsoft_only_account_cannot_get_a_password_with_a_token(): void
    {
        $user = User::factory()->create(['email' => 'sso@example.test', 'password' => null, 'microsoft_tid' => 't', 'microsoft_oid' => 'o']);
        $token = Password::broker()->createToken($user);

        $this->postJson('/api/password/reset', ['email' => 'sso@example.test', 'token' => $token, 'password' => self::NEW_PASSWORD])
            ->assertStatus(422)->assertJsonPath('message', 'reset_invalid');
        $this->assertNull($user->fresh()->password);
    }
}
