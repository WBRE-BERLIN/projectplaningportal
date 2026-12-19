import type { CheckCode } from '@takto/scheduling';
import type { checksDe } from '../checks';

const days = (n: number) => (n === 1 ? '1 working day' : `${n} working days`);

/** English texts for the plan check, the suggestions for the next task and the settings. */
export const checks: typeof checksDe = {
  open: 'Check plan',
  title: 'Plan check',
  intro: 'Takto looks through the plan and names what stands out. Nothing is changed in the process. A click on an entry shows it in the plan.',
  clean: 'Nothing stood out. The plan has none of the issues checked for.',
  broken: 'The plan cannot be calculated at the moment (e.g. because of a loop in the dependencies). Only after that can it be checked.',
  count: (n: number) => (n === 1 ? '1 note' : `${n} notes`),
  warnings: (n: number) => (n === 1 ? '1 warning' : `${n} warnings`),
  infos: (n: number) => (n === 1 ? '1 note' : `${n} notes`),
  more: (n: number) => `Show ${n} more`,
  settings: 'You decide under “Settings” which checks run.',
  toSettings: 'Open settings',
  names: {
    deadline_missed: 'Contractual date will not be met',
    deadline_tight: 'Contractual date is getting tight',
    finish_overdue: 'Should already be finished',
    start_overdue: 'Should already have started',
    waiting_missing: 'Waiting time missing',
    work_during_waiting: 'Work during a waiting time',
    area_overlap: 'Two trades in the same area at the same time',
    milestone_unlinked: 'Milestone without predecessor',
    open_end: 'Task without successor',
    open_start: 'Task without predecessor and without a fixed start',
  } satisfies Record<CheckCode, string>,
  hints: {
    deadline_missed: 'According to today’s plan the date is reached later than agreed.',
    deadline_tight: 'The date is met, but a small delay before it is enough to miss it.',
    finish_overdue: 'The planned finish has passed and it has not been reported as finished.',
    start_overdue: 'The planned start has passed and no progress has been reported yet.',
    waiting_missing: 'Work of this trade is usually followed by a waiting time (e.g. drying). The next task follows on without it.',
    work_during_waiting: 'Work is planned in the same area while a waiting time is running there, and the two are not linked.',
    area_overlap: 'Two trades work in the same area at the same time without the tasks being linked.',
    milestone_unlinked: 'Nothing leads up to this milestone: it does not move when the work before it moves.',
    open_end: 'Nothing follows this task. A delay here shows nowhere in the plan.',
    open_start: 'The task starts at the project start because nothing lies before it and it has no date of its own.',
  } satisfies Record<CheckCode, string>,
  /** The line below the name of the entry. */
  detail(code: CheckCode, n: number | null, other: string | null): string {
    const d = days(n ?? 0);
    switch (code) {
      case 'deadline_missed':
        return `${d} late`;
      case 'deadline_tight':
        return n === 0 ? 'no day to spare' : `${d} to spare`;
      case 'finish_overdue':
      case 'start_overdue':
        return `for ${d}`;
      case 'waiting_missing':
        return `followed by “${other ?? '?'}”, ${d} of waiting time ${(n ?? 0) === 1 ? 'is' : 'are'} usual`;
      case 'work_during_waiting':
        return `runs during “${other ?? '?'}”`;
      case 'area_overlap':
        return `${d} at the same time as “${other ?? '?'}”`;
      default:
        return '';
    }
  },
  next: {
    title: 'Next',
    hint: 'What usually follows this task. A click creates it after the task and links it.',
    add: (name: string, n: number) => `${name} · ${n} WD`,
    waiting: 'Waiting time',
    off: 'Hide suggestions',
    offHint: 'Switch them on again under “Settings”.',
  },
  page: {
    title: 'Settings',
    intro: 'These settings apply to this browser. Nothing changes in the plan or for others.',
    suggestTitle: 'Suggestions',
    suggest: 'Suggest the next task',
    suggestHint: 'If a task is selected that nothing follows yet, the side panel offers what usually comes next. The list for this is under “Templates”.',
    checkTitle: 'Plan check',
    checkHint: 'What “Check plan” (in the plan under “More”) names.',
    tight: 'Contractual date counts as tight with at most',
    tightUnit: 'working days to spare',
    warning: 'Warning',
    info: 'Note',
    saved: 'Saved',
  },
};
