import { checkPlan, type CheckCode, type Finding } from '@takto/scheduling';
import type { ScheduleData, Trade } from '../api';
import type { Prefs } from './prefs';

/**
 * Work that has to dry or cure before the next trade follows. The waiting time of a trade is a
 * rule of thumb for the whole trade; only tasks named like this are held against it, so that
 * stud walls or cable trays are not reported for want of a drying time.
 */
const NEEDS_WAITING = /beton|bodenplatte|fundament|estrich|putz|spachtel|abdicht|anstrich|grundier|flies|verfug/i;

export function needsWaiting(name: string): boolean {
  return NEEDS_WAITING.test(name);
}

/**
 * The plan check on the data of a schedule as the API returns it. The rules themselves are the
 * engine's (`checkPlan`); here the plan is only handed over.
 */
export function findingsOf(data: Pick<ScheduleData, 'calendar' | 'tasks' | 'dependencies' | 'computed' | 'progress'>, trades: Trade[], today: string, options: Pick<Prefs, 'hiddenChecks' | 'tightDays'>): Finding[] {
  if (!data.computed.ok) return [];
  const waiting = new Map(trades.map((trade) => [trade.id, trade.waiting_days]));
  const results = data.tasks.flatMap((task) => {
    const dates = data.computed.tasks[task.id];
    return dates
      ? [
          {
            id: task.id,
            earlyStart: dates.early_start,
            earlyFinish: dates.early_finish,
            lateStart: dates.late_start,
            lateFinish: dates.late_finish,
            totalFloatDays: dates.total_float_days,
            freeFloatDays: dates.free_float_days,
            critical: dates.critical,
            deadlineOverrunDays: dates.deadline_overrun_days,
          },
        ]
      : [];
  });
  const hidden = new Set<CheckCode>(options.hiddenChecks);
  return checkPlan({
    today,
    calendar: data.calendar,
    tightDays: options.tightDays,
    tasks: data.tasks.map((task) => ({
      id: task.id,
      kind: task.kind,
      parentId: task.parent_id,
      isWaiting: task.is_waiting,
      tradeId: task.trade_id,
      waitingDaysAfter: task.trade_id && !task.is_waiting && needsWaiting(task.name) ? (waiting.get(task.trade_id) ?? null) : null,
      progressPercent: data.progress[task.id] ?? task.progress_percent,
      deadline: task.is_contractual ? task.start_date : null,
      startNoEarlierThan: task.start_date,
    })),
    dependencies: data.dependencies.map((dependency) => ({ id: dependency.id, predecessorId: dependency.predecessor_id, successorId: dependency.successor_id, type: dependency.type, lagDays: dependency.lag_days })),
    results,
  }).filter((finding) => !hidden.has(finding.code));
}

export interface FindingGroup {
  code: CheckCode;
  severity: Finding['severity'];
  findings: Finding[];
}

/** The findings by kind, in the order the engine names them. */
export function groupFindings(findings: Finding[]): FindingGroup[] {
  const groups: FindingGroup[] = [];
  for (const finding of findings) {
    const last = groups[groups.length - 1];
    if (last && last.code === finding.code) last.findings.push(finding);
    else groups.push({ code: finding.code, severity: finding.severity, findings: [finding] });
  }
  return groups;
}
