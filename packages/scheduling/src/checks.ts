/**
 * Plan check: looks at a calculated plan and names what a planner would want to know. It changes
 * nothing. The PHP implementation in apps/api/app/Scheduling/PlanChecks.php gives the same answers;
 * both run against ../fixtures/checks.
 */
import { parseDay, WorkCalendar } from './calendar';
import type { DependencyInput, IsoDate, TaskKind, TaskResult, WorkCalendarInput } from './types';

export interface CheckTask {
  id: string;
  kind: TaskKind;
  parentId: string | null;
  /** A waiting time (drying, curing). */
  isWaiting?: boolean;
  /** Tasks with different trades in the same group can get in each other's way. */
  tradeId?: string | null;
  /** Working days that usually have to pass after this task before the next one (from its trade). */
  waitingDaysAfter?: number | null;
  /** 0 to 100 as reported. */
  progressPercent?: number;
  /** The contractual date, as given to the engine. */
  deadline?: IsoDate | null;
  /** "Start no earlier than" as planned. */
  startNoEarlierThan?: IsoDate | null;
}

export interface CheckInput {
  today: IsoDate;
  calendar: WorkCalendarInput;
  tasks: CheckTask[];
  dependencies: DependencyInput[];
  /** What the engine calculated for these tasks. */
  results: TaskResult[];
  /** A contractual date with this many working days of room or less is called tight. Default 5. */
  tightDays?: number;
}

export type CheckCode =
  /** A contractual date cannot be kept; days = working days too late. */
  | 'deadline_missed'
  /** A contractual date is kept with little room; days = working days between the finish and the date. */
  | 'deadline_tight'
  /** Should be finished by today and is not; days = working days overdue. */
  | 'finish_overdue'
  /** Should have started by today and nothing is reported; days = working days overdue. */
  | 'start_overdue'
  /** The next task follows without the usual waiting time; otherId = the next task, days = usual waiting time. */
  | 'waiting_missing'
  /** Work is planned in the same group while a waiting time runs; otherId = the waiting time. */
  | 'work_during_waiting'
  /** Two trades work in the same group at the same time without a link between them; otherId = the other task, days = days in common. */
  | 'area_overlap'
  /** A milestone that nothing leads to. */
  | 'milestone_unlinked'
  /** A task nothing follows. */
  | 'open_end'
  /** A task without predecessor and without a date of its own. */
  | 'open_start';

export interface Finding {
  code: CheckCode;
  severity: 'warning' | 'info';
  taskId: string;
  otherId: string | null;
  days: number | null;
}

const ORDER: CheckCode[] = [
  'deadline_missed',
  'deadline_tight',
  'finish_overdue',
  'start_overdue',
  'waiting_missing',
  'work_during_waiting',
  'area_overlap',
  'milestone_unlinked',
  'open_end',
  'open_start',
];

const SEVERITY: Record<CheckCode, 'warning' | 'info'> = {
  deadline_missed: 'warning',
  deadline_tight: 'info',
  finish_overdue: 'warning',
  start_overdue: 'warning',
  waiting_missing: 'warning',
  work_during_waiting: 'warning',
  area_overlap: 'info',
  milestone_unlinked: 'info',
  open_end: 'info',
  open_start: 'info',
};

/**
 * @returns the findings, sorted by kind (in the order of `CheckCode`) and then by the order of the tasks
 * @throws Error('invalid_calendar') for a calendar that cannot be used, Error('invalid_date') for a malformed today
 */
export function checkPlan(input: CheckInput): Finding[] {
  const today = parseDay(input.today);
  if (today === null) throw new Error('invalid_date');
  const tight = input.tightDays ?? 5;
  const results = new Map<string, TaskResult>();
  for (const result of input.results) results.set(result.id, result);
  const tasks = new Map<string, CheckTask>();
  const position = new Map<string, number>();
  input.tasks.forEach((task, index) => {
    tasks.set(task.id, task);
    position.set(task.id, index);
  });

  const successors = new Map<string, DependencyInput[]>();
  const predecessors = new Map<string, DependencyInput[]>();
  const linked = new Set<string>();
  for (const link of input.dependencies) {
    if (!tasks.has(link.predecessorId) || !tasks.has(link.successorId)) continue;
    (successors.get(link.predecessorId) ?? successors.set(link.predecessorId, []).get(link.predecessorId)!).push(link);
    (predecessors.get(link.successorId) ?? predecessors.set(link.successorId, []).get(link.successorId)!).push(link);
    linked.add(link.predecessorId + '>' + link.successorId);
    linked.add(link.successorId + '>' + link.predecessorId);
  }

  // One calendar for all counting, from the earliest day in sight.
  let origin = today;
  const dayOf = new Map<string, { start: number; finish: number }>();
  for (const task of input.tasks) {
    const result = results.get(task.id);
    const start = parseDay(result?.earlyStart ?? null);
    const finish = parseDay(result?.earlyFinish ?? null);
    if (start === null || finish === null) continue;
    dayOf.set(task.id, { start, finish });
    origin = Math.min(origin, start);
  }
  const work = new WorkCalendar(input.calendar, origin);
  /** Working days d with from < d <= to. */
  const between = (from: number, to: number) => work.indexOnOrAfter(to + 1) - work.indexOnOrAfter(from + 1);

  const found: Finding[] = [];
  const add = (code: CheckCode, taskId: string, otherId: string | null = null, days: number | null = null) =>
    found.push({ code, severity: SEVERITY[code], taskId, otherId, days });

  /** Tasks and waiting times by group, for the checks that look at what happens side by side. */
  const byGroup = new Map<string, CheckTask[]>();

  for (const task of input.tasks) {
    if (task.kind === 'group') continue;
    const result = results.get(task.id);
    const days = dayOf.get(task.id);
    const progress = task.progressPercent ?? 0;
    const before = predecessors.get(task.id) ?? [];
    const after = successors.get(task.id) ?? [];

    // What is finished is no longer anyone's worry.
    if (result && result.deadlineOverrunDays !== null && progress < 100) {
      if (result.deadlineOverrunDays > 0) add('deadline_missed', task.id, null, result.deadlineOverrunDays);
      else if (days) {
        const due = parseDay(task.deadline ?? null);
        const room = due === null ? null : between(days.finish, due);
        if (room !== null && room <= tight) add('deadline_tight', task.id, null, Math.max(0, room));
      }
    }

    // Nobody reports on a waiting time: it is over when its days are.
    if (days && progress < 100 && !task.isWaiting) {
      // A milestone is due on its day; a task at the end of its last day.
      if (days.finish < today) add('finish_overdue', task.id, null, between(days.finish, today));
      else if (task.kind === 'task' && progress === 0 && days.start < today) add('start_overdue', task.id, null, between(days.start, today));
    }

    if (task.kind === 'task' && !task.isWaiting) {
      const usual = task.waitingDaysAfter ?? 0;
      if (usual > 0 && !after.some((link) => tasks.get(link.successorId)?.isWaiting)) {
        for (const link of after) {
          const next = tasks.get(link.successorId)!;
          if (next.kind === 'group' || link.type !== 'FS' || link.lagDays >= usual) continue;
          add('waiting_missing', task.id, next.id, usual);
        }
      }
    }

    if (progress >= 100) {
      // Nothing to say about its links any more.
    } else if (task.kind === 'milestone') {
      if (before.length === 0) add('milestone_unlinked', task.id);
    } else {
      if (after.length === 0) add('open_end', task.id);
      if (before.length === 0 && !task.startNoEarlierThan) add('open_start', task.id);
    }

    if (task.kind === 'task' && days) {
      const key = task.parentId ?? '';
      (byGroup.get(key) ?? byGroup.set(key, []).get(key)!).push(task);
    }
  }

  for (const group of byGroup.values()) {
    // By start, so that the inner loop can stop at the first task that begins too late.
    const sorted = [...group].sort((a, b) => dayOf.get(a.id)!.start - dayOf.get(b.id)!.start || position.get(a.id)! - position.get(b.id)!);
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      const aDays = dayOf.get(a.id)!;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        const bDays = dayOf.get(b.id)!;
        if (bDays.start > aDays.finish) break;
        if (linked.has(a.id + '>' + b.id)) continue;
        if (a.isWaiting && b.isWaiting) continue;
        if (a.isWaiting || b.isWaiting) {
          const [waiting, other] = a.isWaiting ? [a, b] : [b, a];
          if ((other.progressPercent ?? 0) >= 100) continue;
          add('work_during_waiting', other.id, waiting.id);
          continue;
        }
        if (!a.tradeId || !b.tradeId || a.tradeId === b.tradeId) continue;
        if ((a.progressPercent ?? 0) >= 100 || (b.progressPercent ?? 0) >= 100) continue;
        const [first, second] = position.get(a.id)! < position.get(b.id)! ? [a, b] : [b, a];
        // The days both are at work: from the later start to the earlier finish.
        const common = between(bDays.start - 1, Math.min(aDays.finish, bDays.finish));
        if (common > 0) add('area_overlap', first.id, second.id, common);
      }
    }
  }

  return found.sort(
    (a, b) =>
      ORDER.indexOf(a.code) - ORDER.indexOf(b.code) ||
      position.get(a.taskId)! - position.get(b.taskId)! ||
      (a.otherId === null || b.otherId === null ? 0 : position.get(a.otherId)! - position.get(b.otherId)!),
  );
}
