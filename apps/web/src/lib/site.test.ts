import { describe, expect, it } from 'vitest';
import { isOverdue, notificationLink, notificationText, today } from './site';

describe('isOverdue', () => {
  it('counts the due day itself as in time', () => {
    expect(isOverdue({ due_date: '2027-03-10', status: 'open' }, '2027-03-10')).toBe(false);
    expect(isOverdue({ due_date: '2027-03-10', status: 'in_progress' }, '2027-03-11')).toBe(true);
  });

  it('never marks done tickets or tickets without a due date', () => {
    expect(isOverdue({ due_date: '2027-03-10', status: 'done' }, '2027-04-01')).toBe(false);
    expect(isOverdue({ due_date: null, status: 'open' }, '2027-04-01')).toBe(false);
  });
});

describe('today', () => {
  it('uses the local calendar day', () => {
    expect(today(new Date(2027, 0, 5, 23, 30))).toBe('2027-01-05');
  });
});

describe('notificationText', () => {
  it('names the disruption of a report', () => {
    const text = notificationText({ type: 'report.created', data: { actor_name: 'Dana Dach', task_name: 'Dach', reason: 'weather' } });
    expect(text).toBe('Dana Dach meldet eine Störung bei „Dach“: Witterung.');
  });

  it('words a plain report, tickets and a late contractual date', () => {
    expect(notificationText({ type: 'report.created', data: { actor_name: 'Dana Dach', task_name: 'Dach', reason: null } })).toContain('Statusmeldung zu „Dach“');
    expect(notificationText({ type: 'ticket.assigned', data: { ticket_title: 'Rinne' } })).toContain('„Rinne“');
    expect(notificationText({ type: 'ticket.done', data: { ticket_title: 'Rinne' } })).toMatch(/^Jemand hat das Ticket/);
    expect(notificationText({ type: 'deadline.violated', data: { task_name: 'Abnahme', days: 1 } })).toContain('1 Arbeitstag zu spät');
    expect(notificationText({ type: 'deadline.violated', data: { task_name: 'Abnahme', days: 3 } })).toContain('3 Arbeitstage zu spät');
  });

  it('survives a type it does not know', () => {
    expect(notificationText({ type: 'something.new', data: {} })).toBe('Es gibt eine Neuigkeit im Projekt.');
  });
});

describe('notificationLink', () => {
  it('opens the ticket view for ticket notifications', () => {
    expect(notificationLink({ type: 'ticket.assigned', project_id: 'p1' })).toBe('/projekte/p1?ansicht=tickets');
    expect(notificationLink({ type: 'report.created', project_id: 'p1' })).toBe('/projekte/p1');
    expect(notificationLink({ type: 'report.created', project_id: null })).toBeNull();
  });
});
