<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** What usually follows a task with a certain name: an own entry or one learned from the plans. */
#[Fillable(['organization_id', 'source', 'after_name', 'after_key', 'name', 'name_key', 'trade_id', 'link_type', 'lag_days', 'duration_days', 'is_waiting', 'hidden', 'uses', 'projects'])]
class TaskSuggestion extends Model
{
    use HasUuids, SoftDeletes;

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['lag_days' => 'integer', 'duration_days' => 'integer', 'is_waiting' => 'boolean', 'hidden' => 'boolean', 'uses' => 'integer', 'projects' => 'integer'];
    }
}
