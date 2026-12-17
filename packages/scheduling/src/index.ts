/**
 * Contract of the scheduling engine. The engine itself (forward/backward pass,
 * float, critical path, cycle detection) is Phase 1 work and not implemented yet.
 * The PHP implementation in apps/api/app/Scheduling must accept and return the
 * same shapes; both run against the JSON fixtures in ../fixtures.
 */

/** Calendar date without time zone, `YYYY-MM-DD`. */
export type IsoDate = string;

/** EA = finish-to-start, AA = start-to-start, EE = finish-to-finish, AE = start-to-finish. */
export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';

export interface TaskInput {
  id: string;
  /** Duration in working days; 0 marks a milestone. */
  durationDays: number;
}

export interface DependencyInput {
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  /** Lag in working days, may be negative. */
  lagDays: number;
}

export interface WorkCalendarInput {
  /** ISO weekdays that are worked, 1 = Monday … 7 = Sunday. */
  workingWeekdays: number[];
  /** Public holidays and company closures. */
  nonWorkingDates: IsoDate[];
}

export interface ScheduleInput {
  projectStart: IsoDate;
  tasks: TaskInput[];
  dependencies: DependencyInput[];
  calendar: WorkCalendarInput;
}

export interface TaskResult {
  id: string;
  earlyStart: IsoDate;
  earlyFinish: IsoDate;
  lateStart: IsoDate;
  lateFinish: IsoDate;
  totalFloatDays: number;
  freeFloatDays: number;
  critical: boolean;
}

export type ScheduleError = { kind: 'cycle'; taskIds: string[] } | { kind: 'unknown-task'; taskId: string };

export type ScheduleResult = { ok: true; tasks: TaskResult[] } | { ok: false; errors: ScheduleError[] };
