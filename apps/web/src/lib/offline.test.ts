import { describe, expect, it } from 'vitest';
import { isKept, memoryStore, Offline, uuid7, type Outcome, type Pending } from './offline';

function setup(answers: Outcome[] = []) {
  const store = memoryStore();
  const sent: Pending[] = [];
  const offline = new Offline(store, async (entry) => {
    const outcome = answers.shift() ?? 'sent';
    if (outcome === 'sent') sent.push(entry);
    return outcome;
  });
  return { store, sent, offline };
}

describe('offline', () => {
  it('makes ids that sort by time and look like a UUID v7', () => {
    const a = uuid7(1_000);
    const b = uuid7(2_000);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });

  it('keeps plans and projects for reading, but no lists of people and no live polling', () => {
    expect(isKept('/me')).toBe(true);
    expect(isKept('/schedules/1/reports')).toBe(true);
    expect(isKept('/projects/1/tickets')).toBe(true);
    expect(isKept('/schedules/1/live?since=4')).toBe(false);
    expect(isKept('/members')).toBe(false);
    expect(isKept('/invitations/abc')).toBe(false);
  });

  it('shows queued progress and reports in what was loaded last', async () => {
    const { offline } = setup();
    await offline.owner({ id: 'u1', name: 'Rita Dach' });
    await offline.remember('/schedules/s1', { version: 3, tasks: [{ id: 't1', progress_percent: 0 }, { id: 't2', progress_percent: 10 }] });
    await offline.remember('/schedules/s1/reports', { reports: [{ id: 'old' }] });

    await offline.queue({ kind: 'progress', scheduleId: 's1', taskId: 't1', progress: 50 }, 1_000);
    const report = await offline.queue({ kind: 'report', scheduleId: 's1', taskId: 't2', fields: { text: 'Folie liegt', progress_percent: '80', state: 'on_track' }, photos: [new Blob(['x'])] }, 2_000);

    expect(offline.getState().pending).toBe(2);
    expect((await offline.recall<{ tasks: { progress_percent: number }[] }>('/schedules/s1'))?.tasks.map((task) => task.progress_percent)).toEqual([50, 80]);
    const reports = (await offline.recall<{ reports: Record<string, unknown>[] }>('/schedules/s1/reports'))?.reports ?? [];
    expect(reports.map((entry) => entry.id)).toEqual([report.id, 'old']);
    expect(reports[0]).toMatchObject({ author: 'Rita Dach', text: 'Folie liegt', progress_percent: 80, pending: true, pending_photos: 1 });
  });

  it('sends in the order written and stops while there is no connection', async () => {
    const { offline, sent } = setup(['offline']);
    let reloads = 0;
    offline.onSent = () => reloads++;
    await offline.queue({ kind: 'progress', scheduleId: 's1', taskId: 't1', progress: 25 }, 1_000);
    await offline.queue({ kind: 'ticket', projectId: 'p1', ticketId: 'k1', status: 'done' }, 2_000);

    await offline.flush();
    expect(sent).toHaveLength(0);
    expect(offline.getState()).toMatchObject({ pending: 2, offline: true });
    expect(reloads).toBe(0);

    offline.reached(true);
    await offline.flush();
    expect(sent.map((entry) => entry.kind)).toEqual(['progress', 'ticket']);
    expect(offline.getState()).toMatchObject({ pending: 0, offline: false, refused: 0 });
    expect(reloads).toBe(1);
  });

  it('drops what the server refuses, keeps what waits for a sign-in', async () => {
    const { offline, sent } = setup(['refused', 'signed_out']);
    await offline.queue({ kind: 'progress', scheduleId: 's1', taskId: 'gone', progress: 25 }, 1_000);
    await offline.queue({ kind: 'progress', scheduleId: 's1', taskId: 't1', progress: 75 }, 2_000);

    await offline.flush();
    expect(offline.getState()).toMatchObject({ pending: 1, refused: 1 });
    await offline.flush();
    expect(sent.map((entry) => entry.kind === 'progress' && entry.taskId)).toEqual(['t1']);
  });

  it('keeps a report when the server has an error', async () => {
    const { offline, sent } = setup(['failed']);
    await offline.queue({ kind: 'progress', scheduleId: 's1', taskId: 't1', progress: 25 });
    await offline.flush();
    expect(offline.getState()).toMatchObject({ pending: 1, refused: 0, offline: false });
    await offline.flush();
    expect(sent).toHaveLength(1);
  });

  it('changes a ticket in the list loaded last', async () => {
    const { offline } = setup();
    await offline.remember('/projects/p1/tickets', { tickets: [{ id: 'k1', status: 'open' }], access: { can_edit: false } });
    await offline.queue({ kind: 'ticket', projectId: 'p1', ticketId: 'k1', status: 'in_progress' });
    expect(await offline.recall('/projects/p1/tickets')).toEqual({ tickets: [{ id: 'k1', status: 'in_progress' }], access: { can_edit: false } });
  });

  it('empties the device when another account signs in or the account signs out', async () => {
    const { offline, store } = setup();
    await offline.owner({ id: 'u1', name: 'A' });
    await offline.remember('/projects', [{ id: 'p1' }]);
    await offline.queue({ kind: 'progress', scheduleId: 's1', taskId: 't1', progress: 25 });

    await offline.owner({ id: 'u1', name: 'A' });
    expect(await offline.recall('/projects')).toEqual([{ id: 'p1' }]);

    await offline.owner({ id: 'u2', name: 'B' });
    expect(await offline.recall('/projects')).toBeUndefined();
    expect(offline.getState().pending).toBe(0);

    await offline.remember('/projects', [{ id: 'p2' }]);
    await offline.owner(null);
    expect(await store.keys('')).toEqual([]);
  });
});
