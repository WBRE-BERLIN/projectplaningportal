<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('projects', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            // The organization's own project number, free text.
            $table->string('number', 50)->nullable();
            $table->date('start_date');
            $table->timestamps();
            $table->softDeletes();
            $table->index(['organization_id', 'deleted_at']);
        });

        Schema::create('schedules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            // Number of the last entry in schedule_events; clients use it to detect changes.
            $table->unsignedBigInteger('version')->default(0);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('tasks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('schedule_id')->constrained()->cascadeOnDelete();
            $table->uuid('parent_id')->nullable();
            // task | group | milestone
            $table->string('kind', 12);
            $table->string('name');
            // Order among the siblings below the same parent, starting at 0.
            $table->unsignedInteger('position')->default(0);
            // Planned start as entered. Groups have none; theirs follows from their children.
            $table->date('start_date')->nullable();
            // Working days. 0 for milestones, null for groups.
            $table->unsignedInteger('duration_days')->nullable();
            // Milestones only: contractually binding date.
            $table->boolean('is_contractual')->default(false);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['schedule_id', 'parent_id', 'position']);
        });

        Schema::table('tasks', function (Blueprint $table) {
            $table->foreign('parent_id')->references('id')->on('tasks')->cascadeOnDelete();
        });

        Schema::create('schedule_events', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('schedule_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('version');
            $table->foreignUuid('user_id')->nullable()->constrained()->nullOnDelete();
            // e.g. task.created, task.updated, task.moved, task.deleted
            $table->string('type', 40);
            $table->json('payload');
            $table->timestamp('created_at');
            $table->unique(['schedule_id', 'version']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('schedule_events');
        Schema::dropIfExists('tasks');
        Schema::dropIfExists('schedules');
        Schema::dropIfExists('projects');
    }
};
