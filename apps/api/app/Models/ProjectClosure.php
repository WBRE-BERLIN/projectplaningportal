<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A period without work on one project (company holidays, winter break, site closed). */
#[Fillable(['organization_id', 'project_id', 'name', 'start_date', 'end_date', 'kind'])]
class ProjectClosure extends Model
{
    use HasUuids, SoftDeletes;

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return ['id' => $this->id, 'name' => $this->name, 'start_date' => $this->start_date, 'end_date' => $this->end_date, 'kind' => $this->kind ?? 'pause'];
    }
}
