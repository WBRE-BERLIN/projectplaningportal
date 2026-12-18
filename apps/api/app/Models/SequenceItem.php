<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** One work package of a sequence. */
#[Fillable(['organization_id', 'sequence_id', 'name', 'trade_id', 'duration_days', 'offset_days', 'lane', 'is_waiting', 'steps', 'position'])]
class SequenceItem extends Model
{
    use HasUuids;

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'trade_id' => $this->trade_id,
            'duration_days' => $this->duration_days,
            'offset_days' => $this->offset_days,
            'lane' => $this->lane,
            'is_waiting' => $this->is_waiting,
            'steps' => $this->steps ?? [],
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['duration_days' => 'integer', 'offset_days' => 'integer', 'lane' => 'integer', 'is_waiting' => 'boolean', 'steps' => 'array', 'position' => 'integer'];
    }
}
