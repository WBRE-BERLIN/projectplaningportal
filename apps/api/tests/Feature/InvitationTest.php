<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Mail\InvitationMail;
use App\Models\Invitation;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\User;
use App\Support\Invitations;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class InvitationTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->admin = User::factory()->create();
        Membership::create(['organization_id' => $this->org->id, 'user_id' => $this->admin->id, 'role' => Role::Admin]);
    }

    private function token(string $email = 'sven@example.test', Role $role = Role::Trade, bool $external = true): string
    {
        [, $url] = app(Invitations::class)->invite($this->org, $email, $role, $external, $this->admin);

        return basename($url);
    }

    public function test_admin_invites_an_external_person_by_mail(): void
    {
        $response = $this->actingAs($this->admin)->postJson('/api/invitations', [
            'email' => 'Sven@Example.test', 'role' => 'trade', 'is_external' => true,
        ])->assertCreated();

        Mail::assertSent(InvitationMail::class, fn (InvitationMail $mail) => $mail->hasTo('sven@example.test') && $mail->url === $response->json('url'));
        $this->assertDatabaseHas('invitations', ['email' => 'sven@example.test', 'role' => 'trade', 'is_external' => true]);
        $this->assertDatabaseMissing('invitations', ['token_hash' => basename($response->json('url'))]);
    }

    public function test_only_admins_may_invite_or_see_members(): void
    {
        $planner = User::factory()->create();
        Membership::create(['organization_id' => $this->org->id, 'user_id' => $planner->id, 'role' => Role::Planner]);

        $this->actingAs($planner)->postJson('/api/invitations', ['email' => 'x@example.test', 'role' => 'viewer', 'is_external' => false])->assertForbidden();
        $this->getJson('/api/members')->assertForbidden();
        Mail::assertNothingSent();
    }

    public function test_existing_member_cannot_be_invited_again(): void
    {
        $this->actingAs($this->admin)->postJson('/api/invitations', [
            'email' => $this->admin->email, 'role' => 'viewer', 'is_external' => false,
        ])->assertStatus(422);
    }

    public function test_link_shows_what_the_invitation_is_for(): void
    {
        $this->getJson('/api/invitations/'.$this->token())
            ->assertOk()
            ->assertJson(['organization' => 'Bau Eins', 'email' => 'sven@example.test', 'role' => 'trade', 'is_external' => true, 'account_exists' => false]);
    }

    public function test_new_person_accepts_with_a_password_and_becomes_member(): void
    {
        $token = $this->token();

        $this->postJson("/api/invitations/{$token}/accept", ['name' => 'Sven Brandt', 'password' => 'kurz'])->assertStatus(422);
        $this->postJson("/api/invitations/{$token}/accept", ['name' => 'Sven Brandt', 'password' => 'ein-langes-passwort'])
            ->assertOk()
            ->assertJsonPath('user.email', 'sven@example.test')
            ->assertJsonPath('current_organization_id', $this->org->id)
            ->assertJsonPath('organizations.0.is_external', true);

        $this->assertAuthenticated();
        $this->assertNotNull(Invitation::first()->accepted_at);
    }

    public function test_invitation_works_only_once(): void
    {
        $token = $this->token();
        $this->postJson("/api/invitations/{$token}/accept", ['name' => 'Sven', 'password' => 'ein-langes-passwort'])->assertOk();

        $this->getJson("/api/invitations/{$token}")->assertNotFound();
        $this->postJson("/api/invitations/{$token}/accept", ['name' => 'Eve', 'password' => 'ein-langes-passwort'])->assertNotFound();
    }

    public function test_expired_revoked_and_unknown_links_are_rejected(): void
    {
        $expired = $this->token('a@example.test');
        Invitation::query()->update(['expires_at' => now()->subMinute()]);
        $this->getJson("/api/invitations/{$expired}")->assertNotFound();

        $revoked = $this->token('b@example.test');
        $id = Invitation::where('email', 'b@example.test')->value('id');
        $this->actingAs($this->admin)->deleteJson("/api/invitations/{$id}")->assertNoContent();
        $this->getJson("/api/invitations/{$revoked}")->assertNotFound();

        $this->getJson('/api/invitations/'.str_repeat('x', 64))->assertNotFound();
    }

    public function test_a_new_invitation_replaces_the_previous_link(): void
    {
        $first = $this->token();
        $second = $this->token();

        $this->getJson("/api/invitations/{$first}")->assertNotFound();
        $this->getJson("/api/invitations/{$second}")->assertOk();
    }

    public function test_address_with_an_account_must_sign_in_before_accepting(): void
    {
        $existing = User::factory()->create(['email' => 'sven@example.test']);
        $token = $this->token();

        $this->postJson("/api/invitations/{$token}/accept", ['name' => 'Eve', 'password' => 'ein-langes-passwort'])->assertStatus(409);
        $this->assertSame(0, $existing->memberships()->count());

        $this->actingAs($existing)->postJson("/api/invitations/{$token}/accept")->assertOk();
        $this->assertSame(Role::Trade, $existing->memberships()->first()->role);
    }

    public function test_admin_cannot_touch_members_or_invitations_of_another_organization(): void
    {
        $other = Organization::create(['name' => 'Fremd AG']);
        $stranger = User::factory()->create();
        $foreign = Membership::create(['organization_id' => $other->id, 'user_id' => $stranger->id, 'role' => Role::Admin]);
        [$foreignInvitation] = app(Invitations::class)->invite($other, 'z@example.test', Role::Viewer, false, $stranger);

        $this->actingAs($this->admin);
        $this->patchJson("/api/members/{$foreign->id}", ['role' => 'viewer'])->assertNotFound();
        $this->deleteJson("/api/members/{$foreign->id}")->assertNotFound();
        $this->deleteJson("/api/invitations/{$foreignInvitation->id}")->assertNotFound();
        $this->getJson('/api/members')->assertOk()->assertJsonCount(1, 'members')->assertJsonCount(0, 'invitations');
    }

    public function test_admin_changes_roles_but_the_last_admin_stays(): void
    {
        $viewer = User::factory()->create();
        $membership = Membership::create(['organization_id' => $this->org->id, 'user_id' => $viewer->id, 'role' => Role::Viewer]);
        $own = $this->admin->memberships()->first();

        $this->actingAs($this->admin);
        $this->patchJson("/api/members/{$membership->id}", ['role' => 'editor'])->assertNoContent();
        $this->assertSame(Role::Editor, $membership->fresh()->role);

        $this->patchJson("/api/members/{$own->id}", ['role' => 'viewer'])->assertStatus(422);
        $this->deleteJson("/api/members/{$own->id}")->assertStatus(422);

        $this->deleteJson("/api/members/{$membership->id}")->assertNoContent();
        $this->assertSoftDeleted($membership);
    }

    public function test_command_creates_organization_and_admin_invitation(): void
    {
        $this->artisan('takto:create-organization', ['name' => 'Neu GmbH', 'email' => 'chef@example.test'])->assertSuccessful();

        $org = Organization::where('name', 'Neu GmbH')->firstOrFail();
        $this->assertDatabaseHas('invitations', ['organization_id' => $org->id, 'email' => 'chef@example.test', 'role' => 'admin']);
        Mail::assertSent(InvitationMail::class);
    }
}
