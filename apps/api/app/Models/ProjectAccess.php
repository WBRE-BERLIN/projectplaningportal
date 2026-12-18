<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** Lets one external member see one project. */
#[Fillable(['organization_id', 'project_id', 'membership_id', 'trade_id'])]
class ProjectAccess extends Model
{
    use HasUuids;

    protected $table = 'project_access';
}
