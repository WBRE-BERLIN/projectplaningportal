<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('notify_by_email')->default(true);
        });

        // A message from the site about one task: text, photos, optionally progress and what holds the work up.
        Schema::create('status_reports', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('schedule_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('task_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('user_id')->nullable()->constrained()->nullOnDelete();
            $table->text('text')->nullable();
            // weather | material | staff | predecessor | planning | other; null: no disruption
            $table->string('reason', 20)->nullable();
            // The task's progress as reported with this message, if any.
            $table->unsignedTinyInteger('progress_percent')->nullable();
            $table->timestamps();
            $table->softDeletes();
            $table->index(['task_id', 'deleted_at']);
        });

        Schema::create('report_photos', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('status_report_id')->constrained()->cascadeOnDelete();
            // Path on the private disk, never reachable by URL.
            $table->string('path');
            $table->string('mime', 40);
            $table->unsignedInteger('size');
            $table->timestamps();
        });

        Schema::create('tickets', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('task_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignUuid('trade_id')->nullable()->constrained()->nullOnDelete();
            // task | rework | defect
            $table->string('kind', 12);
            $table->string('title');
            $table->text('description')->nullable();
            // open | in_progress | done
            $table->string('status', 12)->default('open');
            $table->date('due_date')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('done_at')->nullable();
            $table->timestamps();
            $table->softDeletes();
            $table->index(['project_id', 'deleted_at']);
        });

        // In-app notifications. Not Laravel's "notifications" table: these belong to an organization.
        Schema::create('user_notifications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->nullable()->constrained()->cascadeOnDelete();
            // report.created | ticket.assigned | ticket.done | deadline.violated
            $table->string('type', 40);
            $table->json('data');
            $table->timestamp('read_at')->nullable();
            $table->timestamp('created_at');
            $table->index(['user_id', 'organization_id', 'read_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_notifications');
        Schema::dropIfExists('tickets');
        Schema::dropIfExists('report_photos');
        Schema::dropIfExists('status_reports');
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('notify_by_email');
        });
    }
};
