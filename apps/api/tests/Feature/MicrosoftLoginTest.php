<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\User;
use App\Support\Invitations;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class MicrosoftLoginTest extends TestCase
{
    use RefreshDatabase;

    private const TID = '11111111-1111-4111-8111-111111111111';

    private const OID = '22222222-2222-4222-8222-222222222222';

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        config(['services.microsoft.client_id' => 'client-123', 'services.microsoft.client_secret' => 'secret', 'services.microsoft.tenant' => 'common']);
    }

    /** Start the flow and return [state, nonce] as Microsoft would receive them. */
    private function start(string $query = ''): array
    {
        $location = $this->get('/auth/microsoft/redirect'.$query)->assertRedirect()->headers->get('Location');
        $this->assertStringStartsWith('https://login.microsoftonline.com/common/oauth2/v2.0/authorize?', $location);
        parse_str((string) parse_url($location, PHP_URL_QUERY), $params);
        $this->assertSame('client-123', $params['client_id']);
        $this->assertSame(url('/auth/microsoft/callback'), $params['redirect_uri']);

        return [$params['state'], $params['nonce']];
    }

    private function fakeToken(string $nonce, array $overrides = []): void
    {
        $claims = array_merge([
            'aud' => 'client-123',
            'iss' => 'https://login.microsoftonline.com/'.self::TID.'/v2.0',
            'tid' => self::TID,
            'oid' => self::OID,
            'nonce' => $nonce,
            'exp' => time() + 600,
            'name' => 'Mert Aydin',
            'preferred_username' => 'Mert@Firma.test',
        ], $overrides);
        $encode = fn (array $part) => rtrim(strtr(base64_encode(json_encode($part)), '+/', '-_'), '=');

        Http::fake(['login.microsoftonline.com/*' => Http::response(['id_token' => $encode(['alg' => 'RS256']).'.'.$encode($claims).'.sig'])]);
    }

    public function test_linked_account_signs_in(): void
    {
        $org = Organization::create(['name' => 'Nur Microsoft', 'allow_password_login' => false]);
        $user = User::factory()->create(['microsoft_tid' => self::TID, 'microsoft_oid' => self::OID]);
        Membership::create(['organization_id' => $org->id, 'user_id' => $user->id, 'role' => Role::Admin]);

        [$state, $nonce] = $this->start();
        $this->fakeToken($nonce);

        $this->get("/auth/microsoft/callback?code=abc&state={$state}")->assertRedirect('/');
        $this->assertAuthenticatedAs($user);
        $this->getJson('/api/me')->assertJsonPath('auth_method', 'microsoft')->assertJsonPath('current_organization_id', $org->id);
    }

    public function test_unknown_microsoft_account_gets_no_access_even_if_the_email_matches_a_user(): void
    {
        $victim = User::factory()->create(['email' => 'mert@firma.test']);

        [$state, $nonce] = $this->start();
        $this->fakeToken($nonce);

        $this->get("/auth/microsoft/callback?code=abc&state={$state}")->assertRedirect('/login?error=no_access');
        $this->assertGuest();
        $this->assertNull($victim->fresh()->microsoft_oid);
        $this->assertSame(1, User::count());
    }

    public function test_invitation_can_be_accepted_with_a_microsoft_account(): void
    {
        $org = Organization::create(['name' => 'Bau Eins']);
        [, $url] = app(Invitations::class)->invite($org, 'mert@firma.test', Role::Planner, false, null);
        $token = basename($url);

        [$state, $nonce] = $this->start('?invitation='.$token);
        $this->fakeToken($nonce);

        $this->get("/auth/microsoft/callback?code=abc&state={$state}")->assertRedirect('/');
        $user = User::where('microsoft_oid', self::OID)->firstOrFail();
        $this->assertAuthenticatedAs($user);
        $this->assertNull($user->password);
        $this->assertSame(Role::Planner, $user->memberships()->first()->role);
        $this->getJson('/api/invitations/'.$token)->assertNotFound();
    }

    public function test_invitation_for_an_address_with_an_account_is_not_taken_over_via_microsoft(): void
    {
        $existing = User::factory()->create(['email' => 'mert@firma.test']);
        $org = Organization::create(['name' => 'Bau Eins']);
        [, $url] = app(Invitations::class)->invite($org, 'mert@firma.test', Role::Planner, false, null);
        $token = basename($url);

        [$state, $nonce] = $this->start('?invitation='.$token);
        $this->fakeToken($nonce);

        $this->get("/auth/microsoft/callback?code=abc&state={$state}")->assertRedirect("/einladung/{$token}?error=account_exists");
        $this->assertGuest();
        $this->assertSame(0, $existing->memberships()->count());
    }

    public function test_signed_in_user_links_a_microsoft_account(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user);

        [$state, $nonce] = $this->start('?link=1');
        $this->fakeToken($nonce);

        $this->get("/auth/microsoft/callback?code=abc&state={$state}")->assertRedirect('/konto?linked=1');
        $this->assertSame(self::OID, $user->fresh()->microsoft_oid);
    }

    public function test_microsoft_account_of_another_user_cannot_be_linked(): void
    {
        User::factory()->create(['microsoft_tid' => self::TID, 'microsoft_oid' => self::OID]);
        $user = User::factory()->create();
        $this->actingAs($user);

        [$state, $nonce] = $this->start('?link=1');
        $this->fakeToken($nonce);

        $this->get("/auth/microsoft/callback?code=abc&state={$state}")->assertRedirect('/konto?error=microsoft_in_use');
        $this->assertNull($user->fresh()->microsoft_oid);
    }

    public function test_tampered_responses_are_rejected(): void
    {
        User::factory()->create(['microsoft_tid' => self::TID, 'microsoft_oid' => self::OID]);

        [, $nonce] = $this->start();
        $this->fakeToken($nonce);
        $this->get('/auth/microsoft/callback?code=abc&state=wrong')->assertRedirect('/login?error=microsoft_failed');

        foreach ([['aud' => 'other-app'], ['nonce' => 'replayed'], ['exp' => time() - 10], ['iss' => 'https://evil.test/v2.0']] as $bad) {
            [$state, $nonce] = $this->start();
            $this->fakeToken($nonce, $bad);
            $this->get("/auth/microsoft/callback?code=abc&state={$state}")->assertRedirect('/login?error=microsoft_failed');
        }

        // A callback without a started flow.
        $this->get('/auth/microsoft/callback?code=abc&state=x')->assertRedirect('/login?error=microsoft_failed');
        $this->assertGuest();
    }

    public function test_button_reports_missing_configuration(): void
    {
        config(['services.microsoft.client_id' => null]);

        $this->get('/auth/microsoft/redirect')->assertRedirect('/login?error=microsoft_unavailable');
        $this->actingAs(User::factory()->create())->get('/auth/microsoft/redirect?link=1')->assertRedirect('/konto?error=microsoft_unavailable');
    }
}
