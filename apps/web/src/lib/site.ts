import { locale } from '../i18n/lang';
import type { AppNotification, Ticket } from '../api';
import { t } from '../i18n/de';

/** Today as `YYYY-MM-DD` in local time. */
export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A ticket is overdue when its due date has passed and it is not done. The due day itself still counts as in time. */
export function isOverdue(ticket: Pick<Ticket, 'due_date' | 'status'>, day: string = today()): boolean {
  return ticket.due_date !== null && ticket.status !== 'done' && ticket.due_date < day;
}

/** The sentence shown for a notification. */
export function notificationText(note: Pick<AppNotification, 'type' | 'data'>): string {
  const n = t.notifications;
  const { data } = note;
  const actor = data.actor_name || n.someone;
  switch (note.type) {
    case 'report.created':
      return data.reason ? n.reportDisruption(actor, data.task_name ?? '', t.reports.reasons[data.reason] ?? t.reports.reasons.other) : n.reportCreated(actor, data.task_name ?? '');
    case 'ticket.assigned':
      return n.ticketAssigned(data.ticket_title ?? '');
    case 'ticket.done':
      return n.ticketDone(actor, data.ticket_title ?? '');
    case 'deadline.violated':
      return n.deadlineViolated(data.task_name ?? '', data.days ?? 0);
    default:
      return n.unknown;
  }
}

/** Where a click on a notification leads; null when its project is gone. */
export function notificationLink(note: Pick<AppNotification, 'type' | 'project_id'>): string | null {
  if (note.project_id === null) return null;
  return `/projekte/${note.project_id}` + (note.type.startsWith('ticket.') ? '?ansicht=tickets' : '');
}

/** `2027-03-04T09:15:00+00:00` → `04.03.2027, 10:15` in local time. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Says who changed the plan, from the names behind the changes (null: unknown). */
export function changeNotice(names: (string | null)[]): string {
  const known = [...new Set(names.filter((name): name is string => name !== null && name !== ''))];
  if (known.length === 0) return t.live.changed;
  if (known.length === 1) return t.live.changedBy(known[0]);
  return t.live.changedByMany(known.slice(0, -1).join(', '), known[known.length - 1]);
}

/**
 * Sorts tasks for the site list: what runs today (started, not finished), what comes next, what
 * is finished; each by start date. `today`: `YYYY-MM-DD`.
 */
export function siteGroups<T extends { id: string; progress_percent: number }>(tasks: T[], computed: Record<string, { early_start: string | null; early_finish: string | null } | undefined>, today: string): { running: T[]; next: T[]; done: T[] } {
  const start = (task: T) => computed[task.id]?.early_start ?? '9999-12-31';
  const sorted = [...tasks].sort((a, b) => start(a).localeCompare(start(b)) || a.id.localeCompare(b.id));
  const groups = { running: [] as T[], next: [] as T[], done: [] as T[] };
  for (const task of sorted) {
    if (task.progress_percent >= 100) groups.done.push(task);
    // Begun, or due to have begun.
    else if (task.progress_percent > 0 || start(task) <= today) groups.running.push(task);
    else groups.next.push(task);
  }
  return groups;
}
