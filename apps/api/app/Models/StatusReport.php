<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A message from the site about one task (Statusmeldung). */
#[Fillable(['organization_id', 'project_id', 'schedule_id', 'task_id', 'user_id', 'text', 'reason', 'state', 'progress_percent', 'client_id'])]
class StatusReport extends Model
{
    use HasUuids, SoftDeletes;

    /** What can hold the work up. */
    public const REASONS = ['weather', 'material', 'staff', 'predecessor', 'planning', 'rework', 'other'];

    /**
     * How the work stands: as planned, late but going on, or stopped. `finished` is a company saying
     * it is done (Fertigmeldung); the work counts as complete once someone who edits the plan reports after it.
     */
    public const STATES = ['on_track', 'delay', 'disruption', 'finished'];

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return HasMany<ReportPhoto, $this> */
    public function photos(): HasMany
    {
        return $this->hasMany(ReportPhoto::class)->orderBy('created_at')->orderBy('id');
    }

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'task_id' => $this->task_id,
            'author' => $this->user?->name,
            'user_id' => $this->user_id,
            'text' => $this->text,
            'reason' => $this->reason,
            'state' => $this->state,
            'progress_percent' => $this->progress_percent,
            'created_at' => $this->created_at->toIso8601String(),
            'photos' => $this->photos->map(fn (ReportPhoto $photo) => $photo->id)->all(),
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['progress_percent' => 'integer'];
    }
}
