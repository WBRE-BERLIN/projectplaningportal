<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** One entry of a schedule's change log. Never updated or deleted. */
#[Fillable(['organization_id', 'schedule_id', 'version', 'user_id', 'type', 'payload', 'created_at'])]
class ScheduleEvent extends Model
{
    use HasUuids;

    public $timestamps = false;

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['version' => 'integer', 'payload' => 'array', 'created_at' => 'datetime'];
    }
}
