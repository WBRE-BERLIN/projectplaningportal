<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A file attached to an entry of a plan. The file itself lies on the private disk. */
#[Fillable(['organization_id', 'schedule_id', 'task_id', 'user_id', 'name', 'path', 'mime', 'size'])]
class TaskFile extends Model
{
    use HasUuids;

    /** What may be attached, by content: PDF, pictures and office documents. Plain text is left out: anything unknown would pass as it. */
    public const MIMES = [
        'application/pdf' => 'pdf',
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'docx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => 'xlsx',
        'application/msword' => 'doc',
        'application/vnd.ms-excel' => 'xls',
    ];

    /** Shown in the browser; everything else is offered as a download. */
    public const INLINE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

    public const MAX_KILOBYTES = 15360;

    public const MAX_PER_TASK = 30;

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Task, $this> */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class);
    }

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'task_id' => $this->task_id,
            'name' => $this->name,
            'mime' => $this->mime,
            'size' => $this->size,
            'author' => $this->user?->name,
            'created_at' => $this->created_at->toIso8601String(),
        ];
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return ['size' => 'integer'];
    }
}
