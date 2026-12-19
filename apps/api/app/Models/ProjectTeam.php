<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['organization_id', 'project_id', 'company_id', 'name', 'level', 'whole_plan', 'rights'])]
class ProjectTeam extends Model
{
    use HasUuids;

    protected $table = 'project_teams';

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['rights' => 'array', 'whole_plan' => 'boolean'];
    }
}
