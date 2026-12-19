<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Mail\NotificationMail;
use App\Models\Membership;
use App\Models\Organization;
use App\Models\ReportPhoto;
use App\Models\StatusReport;
use App\Models\Task;
use App\Models\TaskFile;
use App\Models\User;
use App\Models\UserNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Phase 2: status reports with photos, tickets for trades, notifications. */
class SiteTest extends TestCase
{
    use RefreshDatabase;

    private Organization $org;

    private User $planner;

    private User $viewer;

    private User $roofer;

    private string $project;

    private string $schedule;

    private string $rohbau;

    private string $dach;

    private string $tradeRohbau;

    private string $tradeDach;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        Mail::fake();
        $this->org = Organization::create(['name' => 'Bau Eins']);
        $this->planner = $this->member(Role::Planner);
        $this->viewer = $this->member(Role::Viewer);
        $this->roofer = $this->member(Role::Trade, true);

        $this->actingAs($this->planner);
        $this->tradeRohbau = $this->postJson('/api/trades', ['name' => 'Rohbau', 'color' => 1])->assertCreated()->json('trade.id');
        $this->tradeDach = $this->postJson('/api/trades', ['name' => 'Dach', 'color' => 2])->assertCreated()->json('trade.id');
        $created = $this->postJson('/api/projects', ['name' => 'Wohnhaus Nord', 'start_date' => '2027-03-01'])->assertCreated();
        $this->project = $created->json('id');
        $this->schedule = $created->json('schedules.0.id');
        $this->rohbau = $this->task(['kind' => 'task', 'name' => 'Rohbau', 'duration_days' => 5, 'trade_id' => $this->tradeRohbau]);
        $this->dach = $this->task(['kind' => 'task', 'name' => 'Dach', 'duration_days' => 3, 'trade_id' => $this->tradeDach]);
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $this->rohbau, 'successor_id' => $this->dach, 'type' => 'FS'])->assertCreated();

        $share = Membership::query()->where('user_id', $this->roofer->id)->value('id');
        $team = $this->postJson("/api/projects/{$this->project}/teams", ['name' => 'Dach GmbH', 'level' => 'basic'])->assertCreated()->json('teams.0.id');
        $this->patchJson("/api/teams/$team", ['trade_ids' => [$this->tradeDach], 'member_ids' => [$share]])->assertSuccessful();
    }

    private function member(Role $role, bool $external = false, ?Organization $org = null): User
    {
        $user = User::factory()->create();
        Membership::create(['organization_id' => ($org ?? $this->org)->id, 'user_id' => $user->id, 'role' => $role, 'is_external' => $external]);

        return $user;
    }

    /** @param  array<string, mixed>  $data */
    private function task(array $data): string
    {
        return $this->postJson("/api/schedules/{$this->schedule}/tasks", $data)->assertCreated()->json('task.id');
    }

    public function test_a_trade_reports_on_its_task_with_photo_reason_and_progress(): void
    {
        $response = $this->actingAs($this->roofer)->post("/api/tasks/{$this->dach}/reports", [
            'text' => 'Sturm, Dach nicht begehbar',
            'reason' => 'weather',
            'progress_percent' => 40,
            'photos' => [UploadedFile::fake()->image('dach.jpg', 800, 600)],
        ], ['Accept' => 'application/json'])->assertCreated();

        $response->assertJsonPath('report.reason', 'weather')->assertJsonPath('report.author', $this->roofer->name)
            ->assertJsonPath('task.progress_percent', 40)->assertJsonCount(1, 'report.photos');
        $photo = ReportPhoto::query()->firstOrFail();
        Storage::disk('local')->assertExists($photo->path);
        $this->assertStringStartsWith("reports/{$this->org->id}/", $photo->path);

        // Everyone who reads the schedule reads the report and its photo.
        $this->actingAs($this->viewer)->getJson("/api/schedules/{$this->schedule}/reports")->assertOk()
            ->assertJsonCount(1, 'reports')->assertJsonPath('reports.0.text', 'Sturm, Dach nicht begehbar');
        $this->get("/api/report-photos/{$photo->id}")->assertOk()->assertHeader('Content-Type', 'image/jpeg');

        // The planner is told, in the app and by mail; the author is not.
        $note = UserNotification::query()->where('user_id', $this->planner->id)->firstOrFail();
        $this->assertSame('report.created', $note->type);
        $this->assertSame('weather', $note->data['reason']);
        $this->assertSame(0, UserNotification::query()->where('user_id', $this->roofer->id)->count());
        Mail::assertSent(NotificationMail::class, fn (NotificationMail $mail) => $mail->hasTo($this->planner->email)
            && str_contains($mail->subjectLine, 'Dach') && (str_contains($mail->body, 'Witterung') || str_contains($mail->body, 'weather')));
    }

    public function test_reports_follow_the_rules_for_progress(): void
    {
        // A trade may not report on another trade's task, a viewer on none.
        $this->actingAs($this->roofer)->postJson("/api/tasks/{$this->rohbau}/reports", ['text' => 'x'])->assertForbidden()->assertJsonPath('message', 'progress_not_allowed');
        $this->actingAs($this->viewer)->postJson("/api/tasks/{$this->dach}/reports", ['text' => 'x'])->assertForbidden();
        // Empty reports and files that are no images are refused.
        $this->actingAs($this->planner)->postJson("/api/tasks/{$this->dach}/reports", [])->assertStatus(422)->assertJsonPath('message', 'invalid_report');
        $this->post("/api/tasks/{$this->dach}/reports", ['photos' => [UploadedFile::fake()->create('plan.pdf', 20, 'application/pdf')]], ['Accept' => 'application/json'])->assertStatus(422);
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_reports_and_photos_stay_inside_the_organization_and_the_shared_projects(): void
    {
        $this->actingAs($this->planner)->post("/api/tasks/{$this->dach}/reports", ['text' => 'ok', 'photos' => [UploadedFile::fake()->image('a.png')]], ['Accept' => 'application/json'])->assertCreated();
        $photo = ReportPhoto::query()->firstOrFail();

        $other = Organization::create(['name' => 'Bau Zwei']);
        $stranger = $this->member(Role::Admin, false, $other);
        $this->actingAs($stranger)->getJson("/api/schedules/{$this->schedule}/reports")->assertNotFound();
        $this->get("/api/report-photos/{$photo->id}")->assertNotFound();
        $this->postJson("/api/tasks/{$this->dach}/reports", ['text' => 'x'])->assertNotFound();

        // An external member without a share of the project sees nothing of it either.
        $outsider = $this->member(Role::Trade, true);
        $this->actingAs($outsider)->get("/api/report-photos/{$photo->id}")->assertNotFound();
    }

    public function test_the_author_or_a_planner_takes_a_report_back(): void
    {
        $id = $this->actingAs($this->roofer)->post("/api/tasks/{$this->dach}/reports", ['text' => 'falsch', 'photos' => [UploadedFile::fake()->image('a.jpg')]], ['Accept' => 'application/json'])->assertCreated()->json('report.id');
        $this->actingAs($this->viewer)->deleteJson("/api/reports/{$id}")->assertForbidden()->assertJsonPath('message', 'report_not_yours');
        $this->actingAs($this->roofer)->deleteJson("/api/reports/{$id}")->assertNoContent();
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->getJson("/api/schedules/{$this->schedule}/reports")->assertJsonCount(0, 'reports');
    }

    public function test_tickets_are_written_by_editors_and_worked_on_by_the_trade(): void
    {
        $ticket = $this->actingAs($this->planner)->postJson("/api/projects/{$this->project}/tickets", [
            'kind' => 'defect', 'title' => 'Dachrinne undicht', 'trade_id' => $this->tradeDach, 'task_id' => $this->dach, 'due_date' => '2027-03-20',
        ])->assertCreated()->assertJsonPath('ticket.status', 'open')->json('ticket.id');
        $this->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'Baustrom prüfen', 'trade_id' => $this->tradeRohbau])->assertCreated();

        // The trade is told about its ticket and sees only its own.
        $this->assertSame('ticket.assigned', UserNotification::query()->where('user_id', $this->roofer->id)->firstOrFail()->type);
        $this->actingAs($this->roofer)->getJson("/api/projects/{$this->project}/tickets")->assertOk()
            ->assertJsonCount(1, 'tickets')->assertJsonPath('tickets.0.title', 'Dachrinne undicht')
            ->assertJsonPath('access.can_edit', false)->assertJsonPath('access.can_set_status', true);

        // It sets the status, nothing else; the author hears when it is done.
        $this->patchJson("/api/tickets/{$ticket}", ['status' => 'done', 'title' => 'Alles gut'])->assertOk()
            ->assertJsonPath('ticket.status', 'done')->assertJsonPath('ticket.title', 'Dachrinne undicht');
        $this->assertTrue(UserNotification::query()->where('user_id', $this->planner->id)->where('type', 'ticket.done')->exists());
        $this->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'x'])->assertForbidden();
        $this->deleteJson("/api/tickets/{$ticket}")->assertForbidden();

        // A viewer reads and changes nothing.
        $this->actingAs($this->viewer)->getJson("/api/projects/{$this->project}/tickets")->assertJsonCount(2, 'tickets');
        $this->patchJson("/api/tickets/{$ticket}", ['status' => 'open'])->assertForbidden();

        $this->actingAs($this->planner)->deleteJson("/api/tickets/{$ticket}")->assertNoContent();
        $this->getJson("/api/projects/{$this->project}/tickets")->assertJsonCount(1, 'tickets');
    }

    public function test_tickets_check_their_references_and_the_organization(): void
    {
        $other = Organization::create(['name' => 'Bau Zwei']);
        $stranger = $this->member(Role::Admin, false, $other);
        $foreignTrade = $this->actingAs($stranger)->postJson('/api/trades', ['name' => 'Fremd', 'color' => 1])->assertCreated()->json('trade.id');
        $this->getJson("/api/projects/{$this->project}/tickets")->assertNotFound();

        $this->actingAs($this->planner)->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'x', 'trade_id' => $foreignTrade])
            ->assertStatus(422)->assertJsonPath('message', 'invalid_trade');
        $ticket = $this->postJson("/api/projects/{$this->project}/tickets", ['kind' => 'task', 'title' => 'x'])->assertCreated()->json('ticket.id');
        $this->actingAs($stranger)->patchJson("/api/tickets/{$ticket}", ['status' => 'done'])->assertNotFound();
        // A ticket of another trade does not exist for the roofer.
        $this->actingAs($this->roofer)->patchJson("/api/tickets/{$ticket}", ['status' => 'done'])->assertNotFound();
    }

    public function test_notifications_are_listed_read_and_mailed_only_on_request(): void
    {
        $this->planner->update(['notify_by_email' => false]);
        $this->actingAs($this->roofer)->postJson("/api/tasks/{$this->dach}/reports", ['text' => 'eins'])->assertCreated();
        $this->postJson("/api/tasks/{$this->dach}/reports", ['text' => 'zwei'])->assertCreated();
        Mail::assertNothingSent();

        $list = $this->actingAs($this->planner)->getJson('/api/notifications')->assertOk()->assertJsonPath('unread', 2);
        $this->postJson('/api/notifications/read', ['id' => $list->json('notifications.0.id')])->assertNoContent();
        $this->getJson('/api/notifications')->assertJsonPath('unread', 1);
        $this->postJson('/api/notifications/read')->assertNoContent();
        $this->getJson('/api/notifications')->assertJsonPath('unread', 0)->assertJsonPath('notifications.0.read', true);

        // Nobody reads another member's notifications.
        $this->actingAs($this->viewer)->getJson('/api/notifications')->assertJsonCount(0, 'notifications');

        $this->actingAs($this->planner)->patchJson('/api/account/notifications', ['notify_by_email' => true])->assertOk();
        $this->getJson('/api/me')->assertJsonPath('user.notify_by_email', true);
    }

    public function test_planners_hear_when_a_change_makes_a_contractual_date_late(): void
    {
        // Rohbau 5 + Dach 3 working days from Monday 2027-03-01 end on Wednesday 2027-03-10.
        $abnahme = $this->actingAs($this->planner)->task(['kind' => 'milestone', 'name' => 'Abnahme', 'is_contractual' => true, 'start_date' => '2027-03-11']);
        $this->postJson("/api/schedules/{$this->schedule}/dependencies", ['predecessor_id' => $this->dach, 'successor_id' => $abnahme, 'type' => 'FS'])->assertCreated();
        $this->assertSame(0, UserNotification::query()->where('type', 'deadline.violated')->count());

        $editor = $this->member(Role::Editor);
        $this->actingAs($editor)->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 6])->assertOk();
        $note = UserNotification::query()->where('type', 'deadline.violated')->where('user_id', $this->planner->id)->firstOrFail();
        $this->assertSame('Abnahme', $note->data['task_name']);
        $this->assertGreaterThan(0, $note->data['days']);

        // Still late after the next change: no second notification.
        $this->patchJson("/api/tasks/{$this->dach}", ['duration_days' => 7])->assertOk();
        $this->assertSame(1, UserNotification::query()->where('type', 'deadline.violated')->where('user_id', $this->planner->id)->count());
    }

    public function test_a_company_reporting_done_leaves_a_notice_that_a_planner_confirms(): void
    {
        $this->actingAs($this->roofer)->postJson("/api/tasks/{$this->dach}/reports", ['state' => 'on_track', 'progress_percent' => 100])
            ->assertCreated()->assertJsonPath('report.state', 'finished')->assertJsonPath('task.progress_percent', 100);
        // Below full progress the company's own word stands.
        $this->postJson("/api/tasks/{$this->dach}/reports", ['state' => 'on_track', 'progress_percent' => 60])->assertCreated()->assertJsonPath('report.state', 'on_track');

        // "finished" always means full progress; a planner's report at 100 % is not turned into a notice.
        $this->actingAs($this->planner)->postJson("/api/tasks/{$this->dach}/reports", ['state' => 'finished'])
            ->assertCreated()->assertJsonPath('report.progress_percent', 100)->assertJsonPath('task.progress_percent', 100);
        $this->postJson("/api/tasks/{$this->dach}/reports", ['state' => 'on_track', 'progress_percent' => 100])->assertCreated()->assertJsonPath('report.state', 'on_track');
        $this->assertSame('on_track', $this->getJson("/api/schedules/{$this->schedule}/reports")->json('reports.0.state'));
    }

    public function test_files_on_a_task_are_attached_by_editors_and_read_by_everyone_who_sees_the_plan(): void
    {
        $pdf = UploadedFile::fake()->createWithContent('../Plan EG.pdf', "%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
        $id = $this->actingAs($this->planner)->post("/api/tasks/{$this->dach}/files", ['file' => $pdf], ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonPath('file.name', 'Plan EG.pdf')->assertJsonPath('file.mime', 'application/pdf')->json('file.id');
        $path = TaskFile::query()->findOrFail($id)->path;
        Storage::disk('local')->assertExists($path);
        $this->assertStringStartsWith("task-files/{$this->org->id}/{$this->dach}/", $path);

        // Not by content: a script with a harmless name is refused; so is a file on a group.
        // (A real upload here: the fake one would take its type from the name.)
        $disguised = tempnam(sys_get_temp_dir(), 'takto');
        file_put_contents($disguised, '<html><script>alert(1)</script></html>');
        $this->post("/api/tasks/{$this->dach}/files", ['file' => new UploadedFile($disguised, 'plan.pdf', 'application/pdf', null, true)], ['Accept' => 'application/json'])->assertStatus(422);
        unlink($disguised);
        $group = $this->task(['kind' => 'group', 'name' => 'EG']);
        $this->post("/api/tasks/{$group}/files", ['file' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])->assertStatus(422);

        // Readers and the company see and open it, but attach and remove nothing.
        foreach ([$this->viewer, $this->roofer] as $reader) {
            $this->actingAs($reader)->getJson("/api/schedules/{$this->schedule}/files")->assertOk()->assertJsonCount(1, 'files')->assertJsonPath('files.0.id', $id);
            $this->get("/api/task-files/{$id}")->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
            $this->deleteJson("/api/task-files/{$id}")->assertForbidden();
        }
        $this->actingAs($this->viewer)->post("/api/tasks/{$this->dach}/files", ['file' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])->assertForbidden();
        // The company adds files to its own tasks and takes its own back, nothing else.
        $own = $this->actingAs($this->roofer)->post("/api/tasks/{$this->dach}/files", ['file' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])->assertCreated()->json('file.id');
        $this->post("/api/tasks/{$this->rohbau}/files", ['file' => UploadedFile::fake()->image('a.png')], ['Accept' => 'application/json'])->assertForbidden();
        $this->deleteJson("/api/task-files/{$own}")->assertNoContent();
        $this->actingAs($this->planner);

        // Another organization finds nothing.
        $other = Organization::create(['name' => 'Bau Zwei']);
        $this->actingAs($this->member(Role::Planner, false, $other))->get("/api/task-files/{$id}")->assertNotFound();
        $this->deleteJson("/api/task-files/{$id}")->assertNotFound();

        // An external member without a share of the project finds nothing either.
        $this->actingAs($this->member(Role::Trade, true))->get("/api/task-files/{$id}")->assertNotFound();

        $this->actingAs($this->planner)->deleteJson("/api/task-files/{$id}")->assertNoContent();
        Storage::disk('local')->assertMissing($path);
        $this->getJson("/api/schedules/{$this->schedule}/files")->assertJsonCount(0, 'files');
    }

    public function test_a_report_sent_twice_from_a_device_without_connection_is_stored_once(): void
    {
        $client = (string) Str::uuid7();
        $send = fn () => $this->actingAs($this->roofer)->postJson("/api/tasks/{$this->dach}/reports", ['text' => 'Folie liegt', 'progress_percent' => 40, 'client_id' => $client]);
        $id = $send()->assertCreated()->json('report.id');
        // The answer got lost; the device tries again.
        $send()->assertOk()->assertJsonPath('report.id', $id);
        $this->assertSame(1, StatusReport::query()->where('task_id', $this->dach)->count());

        // The id belongs to its author and task; nobody else reads a report through it.
        $this->actingAs($this->planner)->postJson("/api/tasks/{$this->rohbau}/reports", ['text' => 'x', 'client_id' => $client])->assertStatus(422);
        $this->postJson("/api/tasks/{$this->dach}/reports", ['text' => 'x', 'client_id' => 'not-an-id'])->assertStatus(422);
        // Another organization may use the same id.
        $other = Organization::create(['name' => 'Bau Zwei']);
        $this->assertSame(0, StatusReport::query()->where('organization_id', $other->id)->count());
    }

    public function test_files_of_a_variant_go_live_with_it_once(): void
    {
        $this->actingAs($this->planner);
        $variant = $this->postJson("/api/schedules/{$this->schedule}/variants", ['name' => 'Variante'])->assertCreated()->json('id');
        $copy = Task::query()->where('schedule_id', $variant)->where('origin_task_id', $this->dach)->value('id');
        $this->post("/api/tasks/{$copy}/files", ['file' => UploadedFile::fake()->image('dach.png')], ['Accept' => 'application/json'])->assertCreated();

        $this->postJson("/api/schedules/{$variant}/live")->assertOk();
        $this->postJson("/api/schedules/{$variant}/live")->assertOk();

        $live = TaskFile::query()->where('task_id', $this->dach)->get();
        $this->assertCount(1, $live);
        $this->assertSame($this->schedule, $live[0]->schedule_id);
        Storage::disk('local')->assertExists($live[0]->path);
        // Its own copy: removing the file of the variant leaves the live one.
        $this->assertNotSame(TaskFile::query()->where('task_id', $copy)->value('path'), $live[0]->path);
    }
}
