<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** Link between two tasks or milestones of the same schedule. */
#[Fillable(['organization_id', 'schedule_id', 'predecessor_id', 'successor_id', 'type', 'lag_days'])]
class Dependency extends Model
{
    use HasUuids, SoftDeletes;

    public const TYPES = ['FS', 'SS', 'FF', 'SF'];

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'predecessor_id' => $this->predecessor_id,
            'successor_id' => $this->successor_id,
            'type' => $this->type,
            'lag_days' => $this->lag_days,
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['lag_days' => 'integer'];
    }
}
