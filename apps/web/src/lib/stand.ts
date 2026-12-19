import { workingDayDifference, type WorkCalendarInput } from '@takto/scheduling';
import type { DependencyType, StatusReport } from '../api';

/** What was last reported for an entry; `done` follows from its progress. */
export type Stand = 'none' | 'on_track' | 'delay' | 'disruption' | 'finished' | 'done';
export const STANDS: Stand[] = ['none', 'on_track', 'delay', 'disruption', 'finished', 'done'];
export const STAND_COLOR: Record<Stand, string> = { none: 'var(--ink-muted)', on_track: 'var(--ok)', delay: 'var(--warn)', disruption: 'var(--danger)', finished: 'var(--info)', done: 'var(--brand)' };
export const STAND_BADGE: Record<Stand, string> = { none: '', on_track: 'tk-badge--ok', delay: 'tk-badge--warn', disruption: 'tk-badge--danger', finished: 'tk-badge--info', done: 'tk-badge--brand' };

/** The newest report of every entry. The list comes newest first. */
export function latestReports(reports: StatusReport[]): Map<string, StatusReport> {
  const latest = new Map<string, StatusReport>();
  for (const report of reports) if (!latest.has(report.task_id)) latest.set(report.task_id, report);
  return latest;
}

/** A report from before states existed names only a cause: that counts as a disruption. */
export function standOf(progress: number, report: StatusReport | undefined): Stand {
  // Reported done by the company and not looked at since: still to be checked.
  if (progress >= 100) return report?.state === 'finished' ? 'finished' : 'done';
  if (!report) return 'none';
  if (report.state === 'finished') return 'none';
  return report.state ?? (report.reason ? 'disruption' : 'none');
}

interface Dates {
  early_start: string | null;
  early_finish: string | null;
}

/**
 * Working days the successor could come earlier before this dependency holds it.
 * Null when a date is missing. Same reading of the four types as the engine.
 */
export function linkSlack(calendar: WorkCalendarInput, type: DependencyType, lag: number, predecessor: Dates | undefined, successor: Dates | undefined): number | null {
  const from = type === 'FS' || type === 'FF' ? predecessor?.early_finish : predecessor?.early_start;
  const to = type === 'FS' || type === 'SS' ? successor?.early_start : successor?.early_finish;
  if (!from || !to) return null;
  try {
    return workingDayDifference(calendar, from, to) + (type === 'FS' ? -1 : type === 'SF' ? 1 : 0) - lag;
  } catch {
    return null;
  }
}
