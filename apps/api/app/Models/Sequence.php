<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A reusable run of work packages (Gewerkesequenz) of an organization, changed in one place. */
#[Fillable(['organization_id', 'name', 'default_duration'])]
class Sequence extends Model
{
    use HasUuids, SoftDeletes;

    /** @return HasMany<SequenceItem, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(SequenceItem::class)->orderBy('position')->orderBy('id');
    }

    /** @return HasMany<SequenceLink, $this> */
    public function links(): HasMany
    {
        return $this->hasMany(SequenceLink::class)->orderBy('id');
    }

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'default_duration' => $this->default_duration,
            'items' => $this->items->map(fn (SequenceItem $item) => $item->toApi())->values(),
            'links' => $this->links->map(fn (SequenceLink $link) => $link->only(['id', 'predecessor_id', 'successor_id', 'type', 'lag_days']))->values(),
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['default_duration' => 'integer'];
    }
}
