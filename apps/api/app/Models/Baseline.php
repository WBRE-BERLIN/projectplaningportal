<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A frozen state of a schedule's calculated dates (Basisplan). */
#[Fillable(['organization_id', 'schedule_id', 'name', 'project_finish', 'tasks', 'created_by'])]
class Baseline extends Model
{
    use HasUuids, SoftDeletes;

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return ['id' => $this->id, 'name' => $this->name, 'created_at' => $this->created_at->toDateString(), 'project_finish' => $this->project_finish];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['tasks' => 'array'];
    }
}
