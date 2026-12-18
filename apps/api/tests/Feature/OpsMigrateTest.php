<?php

namespace Tests\Feature;

use App\Mail\InvitationMail;
use App\Models\Invitation;
use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabaseState;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class OpsMigrateTest extends TestCase
{
    /**
     * These tests need a database without tables. In-memory SQLite starts that way; a real server
     * (MariaDB in CI) keeps tables between tests, so they are dropped here and the other test
     * classes are told to migrate again afterwards.
     */
    protected function setUp(): void
    {
        parent::setUp();
        Schema::dropAllTables();
    }

    protected function tearDown(): void
    {
        RefreshDatabaseState::$migrated = false;
        parent::tearDown();
    }

    public function test_endpoint_does_not_exist_without_a_configured_token(): void
    {
        config(['takto.ops_token' => null]);

        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer anything'])->assertNotFound();
    }

    public function test_wrong_or_missing_token_is_rejected(): void
    {
        config(['takto.ops_token' => 'right-token']);

        $this->post('/ops/migrate')->assertForbidden();
        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer wrong'])->assertForbidden();
        $this->assertFalse(Schema::hasTable('users'));
    }

    public function test_right_token_migrates_an_empty_database(): void
    {
        config(['takto.ops_token' => 'right-token']);
        $this->assertFalse(Schema::hasTable('sessions'));

        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();

        $this->assertTrue(Schema::hasTable('organizations'));
        $this->assertTrue(Schema::hasTable('sessions'));
    }

    public function test_first_run_creates_the_configured_organization_once_and_mails_the_admin(): void
    {
        Mail::fake();
        config(['takto.ops_token' => 'right-token', 'takto.bootstrap' => ['organization' => 'WBRE Berlin', 'admin_email' => 'chef@example.test']]);

        $first = $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();
        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();

        $this->assertSame(1, Organization::count());
        $this->assertSame(1, Invitation::where('email', 'chef@example.test')->where('role', 'admin')->count());
        Mail::assertSent(InvitationMail::class, 1);
        $this->assertStringNotContainsString('/einladung/', $first->getContent());
    }

    public function test_failed_invitation_mail_leaves_no_organization_behind(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('smtp down'));
        config(['takto.ops_token' => 'right-token', 'takto.bootstrap' => ['organization' => 'WBRE Berlin', 'admin_email' => 'chef@example.test']]);

        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertStatus(500);

        $this->assertSame(0, Organization::count());
    }

    public function test_works_while_cache_and_session_tables_do_not_exist_yet(): void
    {
        config(['takto.ops_token' => 'right-token', 'cache.default' => 'database', 'session.driver' => 'database']);
        Schema::dropAllTables();

        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();

        $this->assertTrue(Schema::hasTable('cache'));
    }

    public function test_reports_why_the_database_refused(): void
    {
        config(['takto.ops_token' => 'right-token', 'database.default' => 'broken', 'database.connections.broken' => ['driver' => 'sqlite', 'database' => '/nonexistent/db.sqlite']]);

        $response = $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertStatus(500);

        $this->assertStringContainsString('Migration failed:', $response->getContent());
    }

    public function test_changed_admin_address_gets_a_new_invitation_while_nobody_is_a_member(): void
    {
        Mail::fake();
        config(['takto.ops_token' => 'right-token', 'takto.bootstrap' => ['organization' => 'WBRE Berlin', 'admin_email' => 'old@example.test']]);
        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();

        config(['takto.bootstrap.admin_email' => 'new@example.test']);
        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();
        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();

        $this->assertSame(1, Organization::count());
        $this->assertSame(['new@example.test'], Invitation::query()->open()->pluck('email')->all());
        Mail::assertSent(InvitationMail::class, 2);
    }

    public function test_no_new_admin_invitation_once_somebody_is_a_member(): void
    {
        Mail::fake();
        config(['takto.ops_token' => 'right-token', 'takto.bootstrap' => ['organization' => 'WBRE Berlin', 'admin_email' => 'old@example.test']]);
        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();
        Organization::first()->memberships()->create(['user_id' => User::factory()->create()->id, 'role' => 'admin']);

        config(['takto.bootstrap.admin_email' => 'new@example.test']);
        $this->post('/ops/migrate', [], ['Authorization' => 'Bearer right-token'])->assertOk();

        $this->assertSame(0, Invitation::where('email', 'new@example.test')->count());
        Mail::assertSent(InvitationMail::class, 1);
    }
}
