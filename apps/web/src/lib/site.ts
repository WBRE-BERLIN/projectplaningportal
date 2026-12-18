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
  return date.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
