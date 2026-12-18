<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** A link between two work packages of a sequence. */
#[Fillable(['organization_id', 'sequence_id', 'predecessor_id', 'successor_id', 'type', 'lag_days'])]
class SequenceLink extends Model
{
    use HasUuids;

    public $timestamps = false;

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['lag_days' => 'integer'];
    }
}
