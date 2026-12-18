<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('dependencies', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('schedule_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('predecessor_id')->constrained('tasks')->cascadeOnDelete();
            $table->foreignUuid('successor_id')->constrained('tasks')->cascadeOnDelete();
            // FS (Ende-Anfang), SS (Anfang-Anfang), FF (Ende-Ende), SF (Anfang-Ende)
            $table->string('type', 2);
            // Working days, may be negative.
            $table->integer('lag_days')->default(0);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['schedule_id', 'deleted_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('dependencies');
    }
};
