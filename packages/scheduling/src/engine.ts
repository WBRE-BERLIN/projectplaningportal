import { parseDay, WorkCalendar } from './calendar';
import type { DependencyInput, ScheduleError, ScheduleInput, ScheduleResult, TaskInput, TaskResult } from './types';

const TYPES = new Set(['FS', 'SS', 'FF', 'SF']);
const KINDS = new Set(['task', 'group', 'milestone']);
const MAX_DURATION = 100_000;

interface Node {
  task: TaskInput;
  duration: number;
  /** Earliest point allowed by project start and the task's own "start no earlier than". */
  floor: number;
  /** Latest finish point allowed by the task's deadline, or null. */
  limit: number | null;
  incoming: DependencyInput[];
  outgoing: DependencyInput[];
  es: number;
  ef: number;
  ls: number;
  lf: number;
}

/**
 * Calculates a schedule (critical path method).
 *
 * Time is counted in points: point p is the beginning of working day p and, at the same time, the
 * end of working day p-1. A task with duration d that starts at point s ends at point s+d, so it
 * occupies the working days s … s+d-1. Dependencies compare points:
 *
 *   FS: successor.start  >= predecessor.finish + lag      SS: successor.start  >= predecessor.start + lag
 *   FF: successor.finish >= predecessor.finish + lag      SF: successor.finish >= predecessor.start + lag
 *
 * A milestone is a single point. If predecessors push it beyond its own earliest start it marks
 * the end of a working day and is dated on that day (a milestone after a task that ends on
 * Friday is on Friday). Otherwise it marks the beginning of its day.
 *
 * A deadline does not move anything. It caps the late finish in the backward pass, so total float
 * is counted against it; an entry that cannot keep it gets negative float and an overrun.
 *
 * Invalid input and cycles are reported as errors; nothing is repaired silently.
 */
export function calculateSchedule(input: ScheduleInput): ScheduleResult {
  const errors: ScheduleError[] = [];

  const originDay = parseDay(input.projectStart);
  if (originDay === null) return { ok: false, errors: [{ code: 'invalid_project_start' }] };

  let calendar: WorkCalendar;
  try {
    calendar = new WorkCalendar(input.calendar, originDay);
  } catch {
    return { ok: false, errors: [{ code: 'invalid_calendar' }] };
  }

  const byId = new Map<string, TaskInput>();
  const nodes = new Map<string, Node>();
  for (const task of input.tasks) {
    const start = task.startNoEarlierThan === null ? null : parseDay(task.startNoEarlierThan);
    const durationOk = task.kind !== 'task' || (Number.isInteger(task.durationDays) && task.durationDays! >= 1 && task.durationDays! <= MAX_DURATION);
    const startOk = task.kind === 'group' || task.startNoEarlierThan === null || start !== null;
    const deadline = task.deadline === null || task.deadline === undefined ? null : parseDay(task.deadline);
    const deadlineOk = task.kind === 'group' || task.deadline === null || task.deadline === undefined || deadline !== null;
    if (typeof task.id !== 'string' || task.id === '' || byId.has(task.id) || !KINDS.has(task.kind) || !durationOk || !startOk || !deadlineOk) {
      errors.push({ code: 'invalid_task', taskId: String(task.id) });
      continue;
    }
    byId.set(task.id, task);
    if (task.kind !== 'group') {
      nodes.set(task.id, {
        task,
        duration: task.kind === 'milestone' ? 0 : task.durationDays!,
        floor: start === null ? 0 : calendar.indexOnOrAfter(start),
        // The end of the last working day on or before the deadline.
        limit: deadline === null ? null : calendar.indexOnOrBefore(deadline) + 1,
        incoming: [],
        outgoing: [],
        es: 0,
        ef: 0,
        ls: 0,
        lf: 0,
      });
    }
  }

  // Parents must exist, be groups, and the structure must be a tree.
  for (const task of byId.values()) {
    const seen = new Set<string>([task.id]);
    let parentId = task.parentId;
    let valid = true;
    while (parentId !== null) {
      const parent = byId.get(parentId);
      if (parent === undefined || parent.kind !== 'group' || seen.has(parentId)) {
        valid = false;
        break;
      }
      seen.add(parentId);
      parentId = parent.parentId;
    }
    if (!valid) errors.push({ code: 'invalid_task', taskId: task.id });
  }

  const dependencyIds = new Set<string>();
  const pairs = new Set<string>();
  for (const dependency of input.dependencies) {
    const from = nodes.get(dependency.predecessorId);
    const to = nodes.get(dependency.successorId);
    const pair = dependency.predecessorId + '\u0000' + dependency.successorId;
    if (
      typeof dependency.id !== 'string' ||
      dependencyIds.has(dependency.id) ||
      from === undefined ||
      to === undefined ||
      from === to ||
      pairs.has(pair) ||
      !TYPES.has(dependency.type) ||
      !Number.isInteger(dependency.lagDays) ||
      Math.abs(dependency.lagDays) > MAX_DURATION
    ) {
      errors.push({ code: 'invalid_dependency', dependencyId: String(dependency.id) });
      continue;
    }
    dependencyIds.add(dependency.id);
    pairs.add(pair);
    from.outgoing.push(dependency);
    to.incoming.push(dependency);
  }

  if (errors.length > 0) return { ok: false, errors };

  // Topological order (Kahn). Whatever is left over lies on a cycle or behind one.
  const waiting = new Map<string, number>();
  const order: Node[] = [];
  const ready: Node[] = [];
  for (const node of nodes.values()) {
    waiting.set(node.task.id, node.incoming.length);
    if (node.incoming.length === 0) ready.push(node);
  }
  for (let next = 0; next < ready.length; next++) {
    const node = ready[next];
    order.push(node);
    for (const dependency of node.outgoing) {
      const left = waiting.get(dependency.successorId)! - 1;
      waiting.set(dependency.successorId, left);
      if (left === 0) ready.push(nodes.get(dependency.successorId)!);
    }
  }
  if (order.length < nodes.size) {
    const done = new Set(order.map((node) => node.task.id));
    return { ok: false, errors: [{ code: 'cycle', taskIds: [...nodes.keys()].filter((id) => !done.has(id)) }] };
  }

  // Forward pass: earliest points.
  let end = 0;
  for (const node of order) {
    let es = node.floor;
    for (const dependency of node.incoming) {
      const predecessor = nodes.get(dependency.predecessorId)!;
      const from = dependency.type === 'FS' || dependency.type === 'FF' ? predecessor.ef : predecessor.es;
      const bound = from + dependency.lagDays - (dependency.type === 'FF' || dependency.type === 'SF' ? node.duration : 0);
      if (bound > es) es = bound;
    }
    node.es = es;
    node.ef = es + node.duration;
    if (node.ef > end) end = node.ef;
  }

  // Backward pass: latest points that keep the project finish and every deadline.
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i];
    let lf = node.limit !== null && node.limit < end ? node.limit : end;
    for (const dependency of node.outgoing) {
      const successor = nodes.get(dependency.successorId)!;
      const to = dependency.type === 'FS' || dependency.type === 'SS' ? successor.ls : successor.lf;
      const bound = to - dependency.lagDays + (dependency.type === 'SS' || dependency.type === 'SF' ? node.duration : 0);
      if (bound < lf) lf = bound;
    }
    node.lf = lf;
    node.ls = lf - node.duration;
  }

  const results = new Map<string, TaskResult>();
  for (const node of nodes.values()) {
    let free = end - node.ef;
    for (const dependency of node.outgoing) {
      const successor = nodes.get(dependency.successorId)!;
      const to = dependency.type === 'FS' || dependency.type === 'SS' ? successor.es : successor.ef;
      const from = dependency.type === 'FS' || dependency.type === 'FF' ? node.ef : node.es;
      const slack = to - dependency.lagDays - from;
      if (slack < free) free = slack;
    }

    const milestone = node.duration === 0;
    // A milestone pushed by predecessors is dated on the working day that ends at its point.
    const endOfDay = milestone && node.es > node.floor;
    // Late points can lie before the project start when a deadline cannot be kept; dates do not.
    const startDate = (point: number) => calendar.dateOf(Math.max(0, endOfDay ? point - 1 : point));
    const finishDate = (point: number) => (milestone ? startDate(point) : calendar.dateOf(Math.max(0, point - 1)));
    const total = node.ls - node.es;
    results.set(node.task.id, {
      id: node.task.id,
      earlyStart: startDate(node.es),
      earlyFinish: finishDate(node.ef),
      lateStart: startDate(node.ls),
      lateFinish: finishDate(node.lf),
      totalFloatDays: total,
      freeFloatDays: Math.max(0, Math.min(free, total)),
      critical: total <= 0,
      deadlineOverrunDays: node.limit === null ? null : Math.max(0, node.ef - node.limit),
    });
  }

  // Groups span what lies below them. Children first: deepest groups are folded into their parents.
  const empty = (id: string): TaskResult => ({ id, earlyStart: null, earlyFinish: null, lateStart: null, lateFinish: null, totalFloatDays: null, freeFloatDays: null, critical: false, deadlineOverrunDays: null });
  const depth = (task: TaskInput): number => (task.parentId === null ? 0 : 1 + depth(byId.get(task.parentId)!));
  for (const task of byId.values()) if (task.kind === 'group') results.set(task.id, empty(task.id));
  const deepestFirst = [...byId.values()].map((task) => ({ task, depth: depth(task) })).sort((a, b) => b.depth - a.depth);
  for (const { task } of deepestFirst) {
    if (task.parentId === null) continue;
    const child = results.get(task.id)!;
    const group = results.get(task.parentId)!;
    if (child.earlyStart === null || child.earlyFinish === null) continue;
    if (group.earlyStart === null || child.earlyStart < group.earlyStart) group.earlyStart = child.earlyStart;
    if (group.earlyFinish === null || child.earlyFinish > group.earlyFinish) group.earlyFinish = child.earlyFinish;
    if (child.totalFloatDays !== null && (group.totalFloatDays === null || child.totalFloatDays < group.totalFloatDays)) group.totalFloatDays = child.totalFloatDays;
    if (child.critical) group.critical = true;
  }

  let projectFinish: string | null = null;
  for (const node of nodes.values()) {
    const finish = results.get(node.task.id)!.earlyFinish!;
    if (projectFinish === null || finish > projectFinish) projectFinish = finish;
  }

  return { ok: true, projectFinish, tasks: input.tasks.map((task) => results.get(task.id)!) };
}
