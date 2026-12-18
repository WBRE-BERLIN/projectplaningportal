<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            // Region whose public holidays are closed, e.g. DE-BE. Null: no public holidays.
            $table->string('holiday_region', 8)->nullable();
            // The ISO weekdays that are worked, as digits: "12345" = Monday to Friday.
            $table->string('working_weekdays', 7)->default('12345');
        });

        // Days without work on one project: company holidays, winter break, site closed.
        Schema::create('project_closures', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->date('start_date');
            $table->date('end_date');
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('trades', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            // Number of the colour in the UI kit (--trade-1 … --trade-8).
            $table->unsignedTinyInteger('color')->default(1);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['organization_id', 'deleted_at']);
        });

        Schema::table('tasks', function (Blueprint $table) {
            $table->foreignUuid('trade_id')->nullable()->constrained()->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('tasks', function (Blueprint $table) {
            $table->dropConstrainedForeignId('trade_id');
        });
        Schema::dropIfExists('trades');
        Schema::dropIfExists('project_closures');
        Schema::table('projects', function (Blueprint $table) {
            $table->dropColumn(['holiday_region', 'working_weekdays']);
        });
    }
};
