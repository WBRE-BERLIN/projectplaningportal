<?php

namespace App\Enums;

/** Roles within one organization. UI labels: Admin, Planer, Bearbeiter, Leser, Gewerk. */
enum Role: string
{
    case Admin = 'admin';
    case Planner = 'planner';
    case Editor = 'editor';
    case Viewer = 'viewer';
    case Trade = 'trade';

    /** May create, rename and delete projects and schedules. */
    public function canPlan(): bool
    {
        return in_array($this, [self::Admin, self::Planner], true);
    }

    /** May change the tasks of a schedule. */
    public function canEditTasks(): bool
    {
        return in_array($this, [self::Admin, self::Planner, self::Editor], true);
    }
}
