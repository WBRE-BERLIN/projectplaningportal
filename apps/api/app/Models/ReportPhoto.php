<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable(['organization_id', 'status_report_id', 'path', 'mime', 'size'])]
class ReportPhoto extends Model
{
    use HasUuids;

    /** @return BelongsTo<StatusReport, $this> */
    public function report(): BelongsTo
    {
        return $this->belongsTo(StatusReport::class, 'status_report_id');
    }
}
