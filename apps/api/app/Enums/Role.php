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
}
