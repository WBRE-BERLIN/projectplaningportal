<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('schedules', function (Blueprint $table) {
            // A variant (draft) of another schedule of the same project: planned apart, then taken over.
            $table->uuid('variant_of')->nullable()->index();
            $table->string('description', 1000)->nullable();
        });

        Schema::table('tasks', function (Blueprint $table) {
            // In a variant: the task of the live schedule this one stands for.
            $table->uuid('origin_task_id')->nullable();
            // Milestones: a colour of their own (1 to 8, as the trades) and the one that ends the project.
            $table->unsignedTinyInteger('color')->nullable();
            $table->boolean('is_end')->default(false);
            $table->unsignedSmallInteger('workers')->nullable();
            // Work steps of a task, acceptance criteria of a milestone: [{text, done}].
            $table->json('steps')->nullable();
            // A task placed by a sequence: the sequence, the work package and the placement it belongs to.
            $table->uuid('sequence_id')->nullable()->index();
            $table->uuid('sequence_item_id')->nullable();
            $table->uuid('sequence_instance_id')->nullable();
            // Fields changed by hand in the plan; an update of the sequence leaves them alone.
            $table->json('sequence_overrides')->nullable();
        });

        Schema::table('project_closures', function (Blueprint $table) {
            // "pause": no work. "info": only a note in the calendar, work goes on.
            $table->string('kind', 10)->default('pause');
        });

        Schema::table('status_reports', function (Blueprint $table) {
            // on_track, delay or disruption; null for older reports and plain notes.
            $table->string('state', 20)->nullable();
        });

        Schema::create('schedule_versions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('organization_id')->index();
            $table->uuid('schedule_id')->index();
            $table->string('name')->nullable();
            $table->boolean('is_auto')->default(false);
            $table->uuid('user_id')->nullable();
            $table->unsignedInteger('task_count')->default(0);
            $table->longText('state');
            $table->timestamp('created_at')->index();
        });

        Schema::create('sequences', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('organization_id')->index();
            $table->string('name');
            $table->unsignedSmallInteger('default_duration')->default(5);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('sequence_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('organization_id')->index();
            $table->uuid('sequence_id')->index();
            $table->string('name');
            $table->uuid('trade_id')->nullable();
            $table->unsignedSmallInteger('duration_days')->default(1);
            // Working days after the start of the sequence, for packages without a predecessor.
            $table->unsignedSmallInteger('offset_days')->default(0);
            $table->unsignedSmallInteger('lane')->default(0);
            $table->boolean('is_waiting')->default(false);
            $table->json('steps')->nullable();
            $table->unsignedSmallInteger('position')->default(0);
            $table->timestamps();
        });

        Schema::create('sequence_links', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('organization_id')->index();
            $table->uuid('sequence_id')->index();
            $table->uuid('predecessor_id');
            $table->uuid('successor_id');
            $table->string('type', 2)->default('FS');
            $table->smallInteger('lag_days')->default(0);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sequence_links');
        Schema::dropIfExists('sequence_items');
        Schema::dropIfExists('sequences');
        Schema::dropIfExists('schedule_versions');
        Schema::table('status_reports', fn (Blueprint $table) => $table->dropColumn('state'));
        Schema::table('project_closures', fn (Blueprint $table) => $table->dropColumn('kind'));
        Schema::table('tasks', fn (Blueprint $table) => $table->dropColumn(['origin_task_id', 'color', 'is_end', 'workers', 'steps', 'sequence_id', 'sequence_item_id', 'sequence_instance_id', 'sequence_overrides']));
        Schema::table('schedules', fn (Blueprint $table) => $table->dropColumn(['variant_of', 'description']));
    }
};
