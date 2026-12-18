<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tasks', function (Blueprint $table) {
            // 0–100. Tasks and milestones; a group's progress follows from what is below it.
            $table->unsignedTinyInteger('progress_percent')->default(0);
        });

        // A frozen state of a schedule's calculated dates, for the plan/actual comparison.
        Schema::create('baselines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('schedule_id')->constrained()->cascadeOnDelete();
            $table->string('name', 120);
            $table->date('project_finish')->nullable();
            // task id => {name, kind, early_start, early_finish}
            $table->json('tasks');
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();
            $table->index(['schedule_id', 'deleted_at']);
        });

        // Which external members see a project. Internal members see every project.
        Schema::create('project_access', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('membership_id')->constrained()->cascadeOnDelete();
            // Role "trade" only: the trade whose tasks the member reports progress on. Null: all.
            $table->foreignUuid('trade_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamps();
            $table->unique(['project_id', 'membership_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('project_access');
        Schema::dropIfExists('baselines');
        Schema::table('tasks', function (Blueprint $table) {
            $table->dropColumn('progress_percent');
        });
    }
};
