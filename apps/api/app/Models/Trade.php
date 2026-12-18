<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A trade (Gewerk) of the organization; tasks and milestones can be assigned to one. */
#[Fillable(['organization_id', 'name', 'color', 'waiting_name', 'waiting_days'])]
class Trade extends Model
{
    use HasUuids, SoftDeletes;

    /** Colours the UI kit offers (--trade-1 … --trade-8). */
    public const COLORS = 8;

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return ['id' => $this->id, 'name' => $this->name, 'color' => $this->color, 'waiting_name' => $this->waiting_name, 'waiting_days' => $this->waiting_days];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['color' => 'integer', 'waiting_days' => 'integer'];
    }
}
