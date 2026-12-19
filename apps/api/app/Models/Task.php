<?php

namespace App\Models;

use App\Enums\TaskKind;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

#[Fillable(['organization_id', 'schedule_id', 'parent_id', 'kind', 'name', 'position', 'start_date', 'duration_days', 'is_contractual', 'is_waiting', 'trade_id', 'progress_percent', 'origin_task_id', 'color', 'is_end', 'workers', 'steps', 'sequence_id', 'sequence_item_id', 'sequence_instance_id', 'sequence_overrides', 'team_id'])]
class Task extends Model
{
    use HasUuids, SoftDeletes;

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'parent_id' => $this->parent_id,
            'kind' => $this->kind->value,
            'name' => $this->name,
            'position' => $this->position,
            'start_date' => $this->start_date,
            'duration_days' => $this->duration_days,
            'is_contractual' => $this->is_contractual,
            'is_waiting' => (bool) $this->is_waiting,
            'trade_id' => $this->trade_id,
            'team_id' => $this->team_id,
            'progress_percent' => $this->progress_percent,
            'color' => $this->color,
            'is_end' => (bool) $this->is_end,
            'workers' => $this->workers,
            'steps' => $this->steps ?? [],
            'sequence_id' => $this->sequence_id,
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['kind' => TaskKind::class, 'position' => 'integer', 'duration_days' => 'integer', 'is_contractual' => 'boolean', 'is_waiting' => 'boolean', 'progress_percent' => 'integer', 'color' => 'integer', 'is_end' => 'boolean', 'workers' => 'integer', 'steps' => 'array', 'sequence_overrides' => 'array'];
    }
}
