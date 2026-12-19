/** Who takes part in a project: guests in the management and in teams, and what each of them may do. Pure helpers, no requests. */

export type Kind = 'management' | 'team';
export type ManagementLevel = 'editor' | 'reporter' | 'viewer';
export type TeamLevel = 'basic' | 'extended';

export const MANAGEMENT_LEVELS: ManagementLevel[] = ['editor', 'reporter', 'viewer'];
export const TEAM_LEVELS: TeamLevel[] = ['basic', 'extended'];

export interface Person {
  membership_id: string;
  name: string;
  email: string;
}

export interface Manager extends Person {
  level: ManagementLevel;
  /** The rights in effect: those of the level with the single switches applied. */
  rights: string[];
}

export interface Team {
  id: string;
  name: string;
  company_id: string | null;
  level: TeamLevel;
  /** true: sees the whole plan, details only of its own tasks; false: only its own tasks exist for it. */
  whole_plan: boolean;
  rights: string[];
  trade_ids: string[];
  members: Person[];
}

export interface OpenInvitation {
  id: string;
  email: string;
  team_id: string | null;
  level: ManagementLevel | null;
  expires_at: string;
}

export interface Participants {
  /** Every right, in the order to show them. */
  rights: string[];
  /** The rights each level starts with. */
  levels: { management: Record<ManagementLevel, string[]>; team: Record<TeamLevel, string[]> };
  managers: Manager[];
  teams: Team[];
  /** Every guest of the organization, to pick from. */
  guests: Person[];
  companies: { id: string; name: string }[];
  invitations: OpenInvitation[];
}

export type Switches = Record<string, boolean>;

/** Rights that act on the whole project and therefore do nothing for a team. */
export const TEAM_INERT: readonly string[] = ['sequences.use', 'versions', 'tickets.manage'];

export type RightGroup = 'view' | 'report' | 'plan' | 'tickets' | 'other';
export const RIGHT_GROUPS: RightGroup[] = ['view', 'report', 'plan', 'tickets', 'other'];

const GROUP_OF: Record<string, RightGroup> = {
  'tasks.view': 'view',
  compare: 'view',
  'tasks.report': 'report',
  'milestones.report': 'report',
  'files.add': 'report',
  'tasks.create': 'plan',
  'tasks.edit': 'plan',
  'milestones.edit': 'plan',
  'dependencies.edit': 'plan',
  'sequences.use': 'plan',
  versions: 'plan',
  'tickets.report': 'tickets',
  'tickets.manage': 'tickets',
  export: 'other',
};

/** The rights under their headings, in the order the server names them; a right nobody knows yet lands under "other". */
export function groupRights(all: readonly string[]): { group: RightGroup; rights: string[] }[] {
  return RIGHT_GROUPS.map((group) => ({ group, rights: all.filter((right) => (GROUP_OF[right] ?? 'other') === group) })).filter((entry) => entry.rights.length > 0);
}

/** The full on/off map the server expects, from the list of rights that are on. */
export function switchMap(all: readonly string[], on: readonly string[]): Switches {
  const set = new Set(on);
  return Object.fromEntries(all.map((right) => [right, set.has(right)]));
}

/** The rights that are switched differently from what the level gives. */
export function differing(all: readonly string[], levelRights: readonly string[], switches: Switches): string[] {
  const standard = new Set(levelRights);
  return all.filter((right) => (switches[right] ?? false) !== standard.has(right));
}

/**
 * The switches after a change of level: the new level's rights, with every single switch that differed
 * from the old level kept as it was set.
 */
export function carryOver(all: readonly string[], oldLevel: readonly string[], newLevel: readonly string[], effective: readonly string[]): Switches {
  const before = switchMap(all, effective);
  const next = switchMap(all, newLevel);
  for (const right of differing(all, oldLevel, before)) next[right] = before[right];
  return next;
}

/** Which team holds a trade. */
export function tradeOwners(teams: readonly Team[]): Map<string, Team> {
  const owners = new Map<string, Team>();
  for (const team of teams) for (const id of team.trade_ids) owners.set(id, team);
  return owners;
}

export type Place = { kind: 'management' } | { kind: 'team'; team: Team };

/** Where a guest stands in the project; null: nowhere yet. */
export function placeOf(data: Pick<Participants, 'managers' | 'teams'>, membershipId: string): Place | null {
  if (data.managers.some((manager) => manager.membership_id === membershipId)) return { kind: 'management' };
  const team = data.teams.find((candidate) => candidate.members.some((member) => member.membership_id === membershipId));
  return team ? { kind: 'team', team } : null;
}

/** A list with one entry switched in or out. */
export function toggled(list: readonly string[], id: string, on: boolean): string[] {
  const rest = list.filter((entry) => entry !== id);
  return on ? [...rest, id] : rest;
}
