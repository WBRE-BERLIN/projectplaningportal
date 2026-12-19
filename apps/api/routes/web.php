<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\BaselineController;
use App\Http\Controllers\ClosureController;
use App\Http\Controllers\DependencyController;
use App\Http\Controllers\ExampleProjectController;
use App\Http\Controllers\ImportController;
use App\Http\Controllers\InvitationController;
use App\Http\Controllers\LiveController;
use App\Http\Controllers\MemberController;
use App\Http\Controllers\MicrosoftController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\ParticipantController;
use App\Http\Controllers\PasswordResetController;
use App\Http\Controllers\PlanController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ProjectOverviewController;
use App\Http\Controllers\ScheduleController;
use App\Http\Controllers\SequenceController;
use App\Http\Controllers\StatusReportController;
use App\Http\Controllers\SuggestionController;
use App\Http\Controllers\TaskController;
use App\Http\Controllers\TaskFileController;
use App\Http\Controllers\TicketController;
use App\Http\Controllers\TradeController;
use App\Http\Middleware\RequireOrganization;
use Illuminate\Support\Facades\Route;

// The API uses the session cookie of the web middleware group (same origin as the SPA),
// including CSRF protection via the XSRF-TOKEN cookie.

Route::get('/auth/microsoft/redirect', [MicrosoftController::class, 'redirect'])->middleware('throttle:20,1');
Route::get('/auth/microsoft/callback', [MicrosoftController::class, 'callback'])->middleware('throttle:20,1');

Route::prefix('api')->group(function () {
    Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:30,1');
    Route::post('/password/forgot', [PasswordResetController::class, 'forgot'])->middleware('throttle:5,1');
    Route::post('/password/reset', [PasswordResetController::class, 'reset'])->middleware('throttle:10,1');
    Route::get('/invitations/{token}', [InvitationController::class, 'show'])->middleware('throttle:30,1');
    Route::post('/invitations/{token}/accept', [InvitationController::class, 'accept'])->middleware('throttle:10,1');

    Route::middleware('auth')->group(function () {
        Route::get('/me', [AuthController::class, 'me']);
        Route::post('/logout', [AuthController::class, 'logout']);
        Route::post('/current-organization', [AuthController::class, 'switchOrganization']);
        Route::patch('/account/notifications', [NotificationController::class, 'settings']);

        // Planning data. Who may read or change what is decided in the controllers
        // (trait ScopesToOrganization), always within the session's organization.
        Route::middleware(RequireOrganization::class)->group(function () {
            Route::get('/projects', [ProjectController::class, 'index']);
            Route::post('/projects', [ProjectController::class, 'store']);
            Route::post('/projects/import/msproject', [ImportController::class, 'msProject']);
            Route::post('/projects/example', [ExampleProjectController::class, 'store']);
            Route::get('/projects/overview', [ProjectOverviewController::class, 'index']);
            Route::get('/projects/{id}/image', [ProjectOverviewController::class, 'showImage']);
            Route::post('/projects/{id}/image', [ProjectOverviewController::class, 'storeImage']);
            Route::delete('/projects/{id}/image', [ProjectOverviewController::class, 'destroyImage']);
            Route::get('/projects/{id}', [ProjectController::class, 'show']);
            Route::patch('/projects/{id}', [ProjectController::class, 'update']);
            Route::delete('/projects/{id}', [ProjectController::class, 'destroy']);
            Route::post('/projects/{projectId}/schedules', [ScheduleController::class, 'store']);
            Route::get('/schedules/{id}', [ScheduleController::class, 'show']);
            Route::get('/schedules/{scheduleId}/live', [LiveController::class, 'show']);
            Route::post('/projects/{id}/duplicate', [ProjectController::class, 'duplicate']);
            Route::get('/schedules/{id}/export.xlsx', [ScheduleController::class, 'exportXlsx']);
            Route::get('/schedules/{id}/export.pdf', [ScheduleController::class, 'exportPdf']);
            Route::patch('/schedules/{id}', [ScheduleController::class, 'update']);
            Route::delete('/schedules/{id}', [ScheduleController::class, 'destroy']);
            Route::post('/schedules/{scheduleId}/tasks', [TaskController::class, 'store']);
            Route::patch('/tasks/{id}', [TaskController::class, 'update']);
            Route::patch('/tasks/{id}/progress', [TaskController::class, 'progress']);
            Route::post('/tasks/{id}/move', [TaskController::class, 'move']);
            Route::post('/tasks/{id}/waiting', [TaskController::class, 'addWaiting']);
            Route::post('/schedules/{scheduleId}/baselines', [BaselineController::class, 'store']);
            Route::delete('/baselines/{id}', [BaselineController::class, 'destroy']);
            Route::get('/projects/{projectId}/participants', [ParticipantController::class, 'index']);
            Route::post('/projects/{projectId}/participants/invite', [ParticipantController::class, 'invite']);
            Route::put('/projects/{projectId}/participants/managers/{membershipId}', [ParticipantController::class, 'putManager']);
            Route::delete('/projects/{projectId}/participants/{membershipId}', [ParticipantController::class, 'removeGuest']);
            Route::post('/projects/{projectId}/teams', [ParticipantController::class, 'storeTeam']);
            Route::patch('/teams/{id}', [ParticipantController::class, 'updateTeam']);
            Route::delete('/teams/{id}', [ParticipantController::class, 'destroyTeam']);
            Route::delete('/tasks/{id}', [TaskController::class, 'destroy']);
            Route::post('/schedules/{scheduleId}/dependencies', [DependencyController::class, 'store']);
            Route::patch('/dependencies/{id}', [DependencyController::class, 'update']);
            Route::delete('/dependencies/{id}', [DependencyController::class, 'destroy']);
            Route::post('/projects/{projectId}/closures', [ClosureController::class, 'store']);
            Route::delete('/closures/{id}', [ClosureController::class, 'destroy']);
            Route::get('/trades', [TradeController::class, 'index']);
            Route::post('/trades', [TradeController::class, 'store']);
            Route::post('/trades/standard', [TradeController::class, 'standard']);
            Route::patch('/trades/{id}', [TradeController::class, 'update']);
            Route::delete('/trades/{id}', [TradeController::class, 'destroy']);
            Route::get('/schedules/{scheduleId}/reports', [StatusReportController::class, 'index']);
            Route::post('/tasks/{taskId}/reports', [StatusReportController::class, 'store']);
            Route::delete('/reports/{id}', [StatusReportController::class, 'destroy']);
            Route::get('/report-photos/{id}', [StatusReportController::class, 'photo']);
            Route::get('/schedules/{scheduleId}/files', [TaskFileController::class, 'index']);
            Route::post('/tasks/{taskId}/files', [TaskFileController::class, 'store']);
            Route::get('/task-files/{id}', [TaskFileController::class, 'show']);
            Route::delete('/task-files/{id}', [TaskFileController::class, 'destroy']);
            Route::get('/projects/{projectId}/tickets', [TicketController::class, 'index']);
            Route::post('/projects/{projectId}/tickets', [TicketController::class, 'store']);
            Route::patch('/tickets/{id}', [TicketController::class, 'update']);
            Route::delete('/tickets/{id}', [TicketController::class, 'destroy']);
            Route::post('/schedules/{scheduleId}/tasks/bulk', [PlanController::class, 'createMany']);
            Route::post('/schedules/{scheduleId}/tasks/delete', [PlanController::class, 'deleteMany']);
            Route::post('/schedules/{scheduleId}/tasks/restore', [PlanController::class, 'restoreMany']);
            Route::post('/schedules/{scheduleId}/dependencies/delete', [PlanController::class, 'unlink']);
            Route::get('/schedules/{scheduleId}/versions', [PlanController::class, 'versions']);
            Route::post('/schedules/{scheduleId}/versions', [PlanController::class, 'saveVersion']);
            Route::get('/versions/{id}', [PlanController::class, 'showVersion']);
            Route::post('/versions/{id}/restore', [PlanController::class, 'restoreVersion']);
            Route::delete('/versions/{id}', [PlanController::class, 'deleteVersion']);
            Route::post('/schedules/{scheduleId}/variants', [PlanController::class, 'createVariant']);
            Route::post('/schedules/{variantId}/live', [PlanController::class, 'goLive']);
            Route::get('/sequences', [SequenceController::class, 'index']);
            Route::post('/sequences', [SequenceController::class, 'store']);
            Route::post('/sequences/standard', [SequenceController::class, 'standard']);
            Route::put('/sequences/{id}', [SequenceController::class, 'update']);
            Route::delete('/sequences/{id}', [SequenceController::class, 'destroy']);
            Route::post('/schedules/{scheduleId}/sequences/{id}/insert', [SequenceController::class, 'insert']);
            Route::post('/schedules/{scheduleId}/sequences', [SequenceController::class, 'fromTasks']);
            Route::get('/suggestions', [SuggestionController::class, 'index']);
            Route::get('/suggestions/next', [SuggestionController::class, 'next']);
            Route::post('/suggestions', [SuggestionController::class, 'store']);
            Route::post('/suggestions/learn', [SuggestionController::class, 'learn']);
            Route::put('/suggestions/{id}', [SuggestionController::class, 'update']);
            Route::delete('/suggestions/{id}', [SuggestionController::class, 'destroy']);
            Route::get('/notifications', [NotificationController::class, 'index']);
            Route::post('/notifications/read', [NotificationController::class, 'read']);
        });

        Route::middleware(RequireOrganization::class.':admin')->group(function () {
            Route::get('/members', [MemberController::class, 'index']);
            Route::patch('/members/{id}', [MemberController::class, 'update']);
            Route::delete('/members/{id}', [MemberController::class, 'destroy']);
            Route::post('/invitations', [InvitationController::class, 'store']);
            Route::delete('/invitations/{id}', [InvitationController::class, 'destroy']);
        });
    });
});

// The service worker is part of the built frontend but must be served from the root: its
// address limits what it may control.
Route::get('/sw.js', function () {
    $file = dirname(config('takto.spa_index')).'/sw.js';
    abort_unless(is_file($file), 404);

    return response()->file($file, ['Content-Type' => 'text/javascript; charset=UTF-8', 'Cache-Control' => 'no-cache']);
});

// Every other path is handled by the single-page app (apps/web).
Route::fallback(function () {
    abort_if(request()->is('api/*'), 404);

    $index = config('takto.spa_index');

    if (! is_file($index)) {
        return response('Frontend not built. Run "npm run build" in the repository root.', 503)
            ->header('Content-Type', 'text/plain');
    }

    return response()->file($index, ['Content-Type' => 'text/html; charset=UTF-8', 'Cache-Control' => 'no-cache']);
});
