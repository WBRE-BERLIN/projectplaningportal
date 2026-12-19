<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Files attached to an entry of a plan (drawings, records, photos). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('task_files', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('schedule_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('task_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('user_id')->nullable()->constrained()->nullOnDelete();
            // The name the file had when it was uploaded; shown and used for the download.
            $table->string('name');
            // Path on the private disk, never reachable by URL.
            $table->string('path');
            $table->string('mime', 120);
            $table->unsignedInteger('size');
            $table->timestamps();
            $table->index(['schedule_id', 'task_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('task_files');
    }
};
