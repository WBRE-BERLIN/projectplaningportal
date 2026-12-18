<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** Something to do for a trade in a project: a task, rework or a defect. */
#[Fillable(['organization_id', 'project_id', 'task_id', 'trade_id', 'kind', 'title', 'description', 'status', 'due_date', 'created_by', 'done_at'])]
class Ticket extends Model
{
    use HasUuids, SoftDeletes;

    public const KINDS = ['task', 'rework', 'defect'];

    public const STATUSES = ['open', 'in_progress', 'done'];

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'task_id' => $this->task_id,
            'trade_id' => $this->trade_id,
            'kind' => $this->kind,
            'title' => $this->title,
            'description' => $this->description,
            'status' => $this->status,
            'due_date' => $this->due_date,
            'created_at' => $this->created_at->toDateString(),
        ];
    }
}
