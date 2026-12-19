<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

#[Fillable(['organization_id', 'name'])]
class Company extends Model
{
    use HasUuids, SoftDeletes;

    protected $table = 'companies';
}
