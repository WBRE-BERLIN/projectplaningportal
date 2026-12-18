<?php

namespace App\Enums;

/** UI labels: Vorgang, Sammelvorgang, Meilenstein. */
enum TaskKind: string
{
    case Task = 'task';
    case Group = 'group';
    case Milestone = 'milestone';
}
