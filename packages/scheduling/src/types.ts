/**
 * Contract of the scheduling engine. The PHP implementation in apps/api/app/Scheduling accepts
 * and returns the same shapes (as JSON); both run against the fixtures in ../fixtures.
 */

/** Calendar date without time zone, `YYYY-MM-DD`. */
export type IsoDate = string;

/** EA = finish-to-start, AA = start-to-start, EE = finish-to-finish, AE = start-to-finish. */
export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';

export type TaskKind = 'task' | 'group' | 'milestone';

export interface TaskInput {
  id: string;
  kind: TaskKind;
  /** The group this entry sits in, or null at the top level. */
  parentId: string | null;
  /** Working days, at least 1. Ignored for milestones (always 0) and groups. */
  durationDays: number | null;
  /** "Start no earlier than". Null means as early as possible. Ignored for groups. */
  startNoEarlierThan: IsoDate | null;
}

export interface DependencyInput {
  id: string;
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  /** Lag in working days, may be negative. */
  lagDays: number;
}

export interface WorkCalendarInput {
  /** ISO weekdays that are worked, 1 = Monday … 7 = Sunday. */
  workingWeekdays: number[];
  /** Company closures and other single days without work. */
  nonWorkingDates: IsoDate[];
  /** Region whose public holidays are closed too, e.g. `DE-BE`. Missing or null: none. */
  holidayRegion?: string | null;
}

export interface ScheduleInput {
  /** Nothing starts before this date. */
  projectStart: IsoDate;
  tasks: TaskInput[];
  dependencies: DependencyInput[];
  calendar: WorkCalendarInput;
}

export interface TaskResult {
  id: string;
  /** Null only for a group without tasks or milestones below it. */
  earlyStart: IsoDate | null;
  earlyFinish: IsoDate | null;
  /** Late dates and free float are not defined for groups. */
  lateStart: IsoDate | null;
  lateFinish: IsoDate | null;
  /** Working days. For a group: the smallest total float below it. */
  totalFloatDays: number | null;
  freeFloatDays: number | null;
  critical: boolean;
}

export type ScheduleError =
  | { code: 'invalid_calendar' }
  | { code: 'invalid_project_start' }
  | { code: 'invalid_task'; taskId: string }
  | { code: 'invalid_dependency'; dependencyId: string }
  /** The tasks that form or depend on a cycle, in input order. */
  | { code: 'cycle'; taskIds: string[] };

export type ScheduleResult =
  | { ok: true; projectFinish: IsoDate | null; tasks: TaskResult[] }
  | { ok: false; errors: ScheduleError[] };
