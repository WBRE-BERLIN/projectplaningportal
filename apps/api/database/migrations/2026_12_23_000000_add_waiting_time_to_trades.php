<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('trades', function (Blueprint $table) {
            // The waiting time that usually follows work of this trade (screed: drying), as a suggestion.
            $table->string('waiting_name', 100)->nullable();
            $table->unsignedSmallInteger('waiting_days')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('trades', function (Blueprint $table) {
            $table->dropColumn(['waiting_name', 'waiting_days']);
        });
    }
};
