import { describe, expect, it } from 'vitest';
import { changeNotice, isOverdue, notificationLink, notificationText, siteGroups, today } from './site';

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

describe('changeNotice', () => {
  it('names who changed the plan, each person once', () => {
    expect(changeNotice([null])).toBe('Der Plan wurde geändert und neu geladen.');
    expect(changeNotice(['Dana Dach', 'Dana Dach'])).toBe('Dana Dach hat den Plan geändert. Er wurde neu geladen.');
    expect(changeNotice(['Dana Dach', null, 'Eva Elektro'])).toBe('Dana Dach und Eva Elektro haben den Plan geändert. Er wurde neu geladen.');
  });
});

describe('siteGroups', () => {
  it('puts running tasks first, then upcoming and finished ones, each by start', () => {
    const tasks = [
      { id: 'late', progress_percent: 0 },
      { id: 'done', progress_percent: 100 },
      { id: 'begun', progress_percent: 30 },
      { id: 'due', progress_percent: 0 },
      { id: 'undated', progress_percent: 0 },
    ];
    const dates = (early_start: string) => ({ early_start, early_finish: early_start });
    const groups = siteGroups(tasks, { late: dates('2027-04-01'), done: dates('2027-03-01'), begun: dates('2027-03-20'), due: dates('2027-03-10') }, '2027-03-10');
    expect(groups.running.map((task) => task.id)).toEqual(['due', 'begun']);
    expect(groups.next.map((task) => task.id)).toEqual(['late', 'undated']);
    expect(groups.done.map((task) => task.id)).toEqual(['done']);
  });
});
