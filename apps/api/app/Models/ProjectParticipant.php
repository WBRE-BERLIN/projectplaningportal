<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['organization_id', 'project_id', 'membership_id', 'level', 'rights'])]
class ProjectParticipant extends Model
{
    use HasUuids;

    protected $table = 'project_participants';

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['rights' => 'array'];
    }
}
