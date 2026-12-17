<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use RefreshDatabase;

    private function member(Organization $org, Role $role = Role::Admin, array $attributes = []): User
    {
        $user = User::factory()->create($attributes);
        Membership::create(['organization_id' => $org->id, 'user_id' => $user->id, 'role' => $role]);

        return $user;
    }

    public function test_login_with_password_returns_session_with_organizations(): void
    {
        $org = Organization::create(['name' => 'Bau Eins']);
        $user = $this->member($org, Role::Planner, ['email' => 'jana@example.test']);

        $this->postJson('/api/login', ['email' => 'Jana@Example.test', 'password' => 'password'])
            ->assertOk()
            ->assertJsonPath('user.email', 'jana@example.test')
            ->assertJsonPath('auth_method', 'password')
            ->assertJsonPath('current_organization_id', $org->id)
            ->assertJsonPath('organizations.0.role', 'planner');

        $this->assertAuthenticatedAs($user);
    }

    public function test_wrong_password_and_unknown_address_give_the_same_error(): void
    {
        User::factory()->create(['email' => 'jana@example.test']);

        $wrong = $this->postJson('/api/login', ['email' => 'jana@example.test', 'password' => 'nope']);
        $unknown = $this->postJson('/api/login', ['email' => 'nobody@example.test', 'password' => 'nope']);

        $wrong->assertStatus(422)->assertJsonPath('errors.email.0', 'invalid_credentials');
        $this->assertSame($wrong->json('errors'), $unknown->json('errors'));
        $this->assertGuest();
    }

    public function test_login_is_throttled_after_five_failures(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/login', ['email' => 'jana@example.test', 'password' => 'nope'])->assertStatus(422);
        }

        $this->postJson('/api/login', ['email' => 'jana@example.test', 'password' => 'nope'])->assertStatus(429);
    }

    public function test_microsoft_only_account_cannot_log_in_with_a_password(): void
    {
        User::factory()->create(['email' => 'ms@example.test', 'password' => null]);

        $this->postJson('/api/login', ['email' => 'ms@example.test', 'password' => ''])->assertStatus(422);
        $this->postJson('/api/login', ['email' => 'ms@example.test', 'password' => 'anything'])->assertStatus(422);
        $this->assertGuest();
    }

    public function test_me_requires_authentication(): void
    {
        $this->getJson('/api/me')->assertUnauthorized();
        $this->get('/api/me')->assertUnauthorized();
    }

    public function test_logout_ends_the_session(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/logout')->assertNoContent();
        $this->assertGuest();
    }

    public function test_user_can_switch_between_own_organizations_only(): void
    {
        $a = Organization::create(['name' => 'A GmbH']);
        $b = Organization::create(['name' => 'B GmbH']);
        $foreign = Organization::create(['name' => 'Fremd AG']);
        $user = $this->member($a);
        Membership::create(['organization_id' => $b->id, 'user_id' => $user->id, 'role' => Role::Trade, 'is_external' => true]);

        $this->actingAs($user)->getJson('/api/me')
            ->assertJsonCount(2, 'organizations')
            ->assertJsonPath('current_organization_id', $a->id);

        $this->postJson('/api/current-organization', ['organization_id' => $b->id])
            ->assertOk()->assertJsonPath('current_organization_id', $b->id);

        $this->postJson('/api/current-organization', ['organization_id' => $foreign->id])->assertForbidden();
        $this->getJson('/api/me')->assertJsonPath('current_organization_id', $b->id);
    }

    public function test_organization_without_password_login_needs_a_microsoft_session(): void
    {
        $org = Organization::create(['name' => 'Nur Microsoft', 'allow_password_login' => false]);
        $user = $this->member($org);

        $this->postJson('/api/login', ['email' => $user->email, 'password' => 'password'])
            ->assertOk()
            ->assertJsonPath('current_organization_id', null)
            ->assertJsonPath('organizations.0.selectable', false);

        $this->postJson('/api/current-organization', ['organization_id' => $org->id])->assertForbidden();
        $this->getJson('/api/members')->assertForbidden();
    }

    public function test_removed_member_loses_access(): void
    {
        $org = Organization::create(['name' => 'A GmbH']);
        $user = $this->member($org);
        $user->memberships()->first()->delete();

        $this->actingAs($user)->getJson('/api/me')->assertJsonCount(0, 'organizations');
        $this->getJson('/api/members')->assertForbidden();
    }
}
