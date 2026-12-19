import { describe, expect, it } from 'vitest';
import { participantTexts } from '../i18n/participants';
import { carryOver, differing, groupRights, placeOf, switchMap, TEAM_INERT, toggled, tradeOwners, type Team } from './participants';

const ALL = ['tasks.view', 'tasks.report', 'files.add', 'tasks.create', 'tasks.edit', 'milestones.edit', 'milestones.report', 'dependencies.edit', 'sequences.use', 'tickets.report', 'tickets.manage', 'versions', 'export', 'compare'];
const REPORTER = ['tasks.view', 'tasks.report', 'files.add', 'milestones.report', 'tickets.report', 'compare'];
const VIEWER = ['tasks.view', 'compare'];

function team(id: string, tradeIds: string[], members: string[]): Team {
  return { id, name: `Team ${id}`, company_id: null, level: 'basic', whole_plan: false, rights: [], trade_ids: tradeIds, members: members.map((m) => ({ membership_id: m, name: m, email: `${m}@example.test` })) };
}

describe('switches of a participant', () => {
  it('names every right as on or off', () => {
    const map = switchMap(ALL, VIEWER);
    expect(Object.keys(map)).toEqual(ALL);
    expect(map['tasks.view']).toBe(true);
    expect(map.export).toBe(false);
  });

  it('finds what differs from the level, in both directions', () => {
    const map = { ...switchMap(ALL, REPORTER), export: true, 'files.add': false };
    expect(differing(ALL, REPORTER, map)).toEqual(['files.add', 'export']);
    expect(differing(ALL, REPORTER, switchMap(ALL, REPORTER))).toEqual([]);
  });

  it('keeps single switches when the level changes', () => {
    const effective = [...REPORTER.filter((right) => right !== 'files.add'), 'export'];
    const next = carryOver(ALL, REPORTER, VIEWER, effective);
    expect(next.export).toBe(true);
    expect(next['files.add']).toBe(false);
    expect(next['tasks.report']).toBe(false);
    expect(differing(ALL, VIEWER, next)).toEqual(['export']);
  });

  it('takes the new level as it is when nothing was switched', () => {
    expect(carryOver(ALL, REPORTER, VIEWER, REPORTER)).toEqual(switchMap(ALL, VIEWER));
  });
});

describe('rights under headings', () => {
  it('shows every right once and puts an unknown one under "other"', () => {
    const groups = groupRights([...ALL, 'something.new']);
    expect(groups.flatMap((entry) => entry.rights).sort()).toEqual([...ALL, 'something.new'].sort());
    expect(groups.find((entry) => entry.group === 'other')?.rights).toEqual(['export', 'something.new']);
  });

  it('has a text for every right and every heading', () => {
    for (const right of ALL) expect(participantTexts.rights[right], right).toBeTruthy();
    for (const right of TEAM_INERT) expect(ALL).toContain(right);
    for (const entry of groupRights(ALL)) expect(participantTexts.groups[entry.group]).toBeTruthy();
  });
});

describe('places in a project', () => {
  const teams = [team('a', ['t1', 't2'], ['m1']), team('b', ['t3'], [])];

  it('knows which team holds a trade', () => {
    const owners = tradeOwners(teams);
    expect(owners.get('t2')?.id).toBe('a');
    expect(owners.get('t3')?.id).toBe('b');
    expect(owners.has('t9')).toBe(false);
  });

  it('finds a guest in the management, in a team or nowhere', () => {
    const data = { managers: [{ membership_id: 'm0', name: 'A', email: 'a@example.test', level: 'viewer' as const, rights: [] }], teams };
    expect(placeOf(data, 'm0')).toEqual({ kind: 'management' });
    expect(placeOf(data, 'm1')).toMatchObject({ kind: 'team', team: { id: 'a' } });
    expect(placeOf(data, 'm7')).toBeNull();
  });

  it('switches one entry of a list', () => {
    expect(toggled(['a', 'b'], 'c', true)).toEqual(['a', 'b', 'c']);
    expect(toggled(['a', 'b'], 'a', true)).toEqual(['b', 'a']);
    expect(toggled(['a', 'b'], 'a', false)).toEqual(['b']);
  });
});
