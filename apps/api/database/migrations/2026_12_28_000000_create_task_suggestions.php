<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What usually follows a task: the organization's own entries and what was learned from its
 * plans. Names are compared by a key (see App\Support\TaskNames).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('task_suggestions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            // own: entered by a planner; learned: counted from the plans, replaced when learning again.
            $table->string('source', 10)->default('own');
            $table->string('after_name');
            $table->string('after_key', 191);
            $table->string('name');
            $table->string('name_key', 191);
            $table->foreignUuid('trade_id')->nullable()->constrained()->nullOnDelete();
            $table->string('link_type', 2)->default('FS');
            $table->smallInteger('lag_days')->default(0);
            $table->unsignedSmallInteger('duration_days')->default(1);
            $table->boolean('is_waiting')->default(false);
            // An own entry can also say: do not suggest this (hides a learned or standard one).
            $table->boolean('hidden')->default(false);
            // Learned: how often the pair was found, and in how many projects.
            $table->unsignedInteger('uses')->default(0);
            $table->unsignedSmallInteger('projects')->default(0);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['organization_id', 'after_key', 'deleted_at']);
        });

        Schema::table('organizations', function (Blueprint $table) {
            $table->timestamp('suggestions_learned_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('organizations', function (Blueprint $table) {
            $table->dropColumn('suggestions_learned_at');
        });
        Schema::dropIfExists('task_suggestions');
    }
};
