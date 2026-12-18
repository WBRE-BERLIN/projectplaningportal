import { calculateSchedule } from '@takto/scheduling';
import type { Dependency, ScheduleData, Task } from '../api';

/**
 * What the plan will look like right after a change, before the server has answered. The dates
 * come from the same engine the server runs (packages/scheduling); the server's answer replaces
 * this as soon as it is there, so a difference can only show for a moment.
 */

/** Runs the engine in the browser on the data of a schedule, in the shape the API returns. */
export function recompute(data: Pick<ScheduleData, 'project' | 'calendar' | 'tasks' | 'dependencies'>): ScheduleData['computed'] {
  const result = calculateSchedule({
    projectStart: data.project.start_date,
    calendar: data.calendar,
    tasks: data.tasks.map((task) => ({
      id: task.id,
      kind: task.kind,
      parentId: task.parent_id,
      durationDays: task.duration_days,
      startNoEarlierThan: task.start_date,
      // A contractual milestone is fixed on its date: not earlier, and late is a violation.
      deadline: task.is_contractual ? task.start_date : null,
    })),
    dependencies: data.dependencies.map((dependency) => ({
      id: dependency.id,
      predecessorId: dependency.predecessor_id,
      successorId: dependency.successor_id,
      type: dependency.type,
      lagDays: dependency.lag_days,
    })),
  });
  if (!result.ok) return { ok: false, errors: result.errors.map((error) => ({ code: error.code })), project_finish: null, tasks: {} };
  return {
    ok: true,
    errors: [],
    project_finish: result.projectFinish,
    tasks: Object.fromEntries(
      result.tasks.map((task) => [
        task.id,
        {
          early_start: task.earlyStart,
          early_finish: task.earlyFinish,
          late_start: task.lateStart,
          late_finish: task.lateFinish,
          total_float_days: task.totalFloatDays,
          free_float_days: task.freeFloatDays,
          critical: task.critical,
          deadline_overrun_days: task.deadlineOverrunDays,
        },
      ]),
    ),
  };
}

type Changes = Partial<Pick<Task, 'name' | 'start_date' | 'duration_days' | 'is_contractual' | 'is_waiting' | 'trade_id'>>;

/** The schedule with one entry changed and the dates worked out anew. */
export function withTaskChanged(data: ScheduleData, taskId: string, changes: Changes): ScheduleData {
  const tasks = data.tasks.map((task) => {
    if (task.id !== taskId) return task;
    const next = { ...task, ...changes };
    // As on the server: a waiting time belongs to no trade.
    return next.is_waiting ? { ...next, trade_id: null } : next;
  });
  return recomputed({ ...data, tasks }, data);
}

/** The schedule with one more link (finish-to-start, no lag), as the server creates it. */
export function withLinkAdded(data: ScheduleData, predecessor_id: string, successor_id: string): ScheduleData {
  if (data.dependencies.some((dependency) => dependency.predecessor_id === predecessor_id && dependency.successor_id === successor_id)) return data;
  const link = { id: `local-${predecessor_id}-${successor_id}`, predecessor_id, successor_id, type: 'FS', lag_days: 0 } as Dependency;
  return recomputed({ ...data, dependencies: [...data.dependencies, link] }, data);
}

/** Keeps what is on screen when the change cannot be calculated (a cycle): the server will refuse it. */
function recomputed(next: ScheduleData, previous: ScheduleData): ScheduleData {
  const computed = recompute(next);
  return computed.ok ? { ...next, computed } : previous;
}
