<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A report written without a connection is sent later, perhaps more than once when the answer
     * got lost. The id the device gave it makes the second attempt find the first.
     */
    public function up(): void
    {
        Schema::table('status_reports', function (Blueprint $table) {
            $table->uuid('client_id')->nullable();
            $table->unique(['organization_id', 'client_id']);
        });
    }

    public function down(): void
    {
        Schema::table('status_reports', function (Blueprint $table) {
            $table->dropUnique(['organization_id', 'client_id']);
            $table->dropColumn('client_id');
        });
    }
};
