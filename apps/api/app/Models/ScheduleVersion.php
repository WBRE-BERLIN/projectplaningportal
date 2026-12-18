<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A saved state of a schedule (Planungsstand): its tasks and links as they were, to look at or go back to. */
#[Fillable(['organization_id', 'schedule_id', 'name', 'is_auto', 'user_id', 'task_count', 'state', 'created_at'])]
class ScheduleVersion extends Model
{
    use HasUuids;

    public $timestamps = false;

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'is_auto' => $this->is_auto,
            'author' => $this->user?->name,
            'task_count' => $this->task_count,
            'created_at' => $this->created_at->toIso8601String(),
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['is_auto' => 'boolean', 'task_count' => 'integer', 'state' => 'array', 'created_at' => 'datetime'];
    }
}
