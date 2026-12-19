import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject } from 'react';
import { api, ApiError, setBaseVersion, type Dependency, type DependencyType, type NewEntry, type NewLink, type ScheduleData, type Task, type TaskKind, type Trade } from '../api';
import { CommitInput } from '../components/CommitInput';
import { ConfirmDialog } from '../components/Confirm';
import { ErrorMessage, Icon } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { isoWeek, offRanges, xOf, type Timeline } from '../lib/gantt';
import { withLinkAdded, withLinks, withTaskAdded, withTaskChanged, withTasksRemoved } from '../lib/localPlan';
import { historyOf, type History } from '../lib/undo';
import { mayReport } from './ScheduleTools';

/** What the area plan and the Gantt chart share: loading and changing a schedule, the time axis, dragging, the entry dialog. */

export type Zoom = 'day' | 'week' | 'month';
export const ZOOMS: Zoom[] = ['day', 'week', 'month'];
export const DAY_WIDTH: Record<Zoom, number> = { day: 30, week: 16, month: 5 };
export const HEAD = 44;

/** Phones: the row titles get less room so the time axis stays usable. */
export function isNarrow(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;
}

export function todayDay(): number {
  const now = new Date();
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);
}

/** What a member can change on an entry besides its progress. */
export type TaskChanges = Partial<Pick<Task, 'name' | 'start_date' | 'duration_days' | 'is_contractual' | 'is_waiting' | 'trade_id' | 'color' | 'is_end' | 'workers' | 'steps'>>;

/** A choice that stays in this browser, such as whether the arrows are shown. */
export function useStored<T extends string>(key: string, initial: T, allowed: readonly T[]): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = window.localStorage.getItem(key) as T | null;
      return stored !== null && allowed.includes(stored) ? stored : initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next: T) => {
      setValue(next);
      try {
        window.localStorage.setItem(key, next);
      } catch {
        // Private mode: the choice then holds until the page is left.
      }
    },
  ];
}

/**
 * Loads a schedule and runs changes on it. Dates come from the engine on the server, so every
 * change reloads. `patch` and `link` are remembered and can be taken back (see History).
 */
export function usePlan(scheduleId: string, baselineId: string | null = null) {
  const client = useQueryClient();
  const key = ['schedule', scheduleId];
  const schedule = useQuery({
    queryKey: [...key, baselineId ?? ''],
    queryFn: () => api<ScheduleData>('GET', `/schedules/${scheduleId}${baselineId ? `?baseline=${baselineId}` : ''}`),
    // Keeps the plan on screen while another baseline loads.
    placeholderData: (previous) => previous,
  });
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades ?? [];
  const [error, setError] = useState<string | null>(null);
  // Changes to tasks name the version they were made on (see setBaseVersion).
  const version = schedule.data?.version ?? null;
  useEffect(() => setBaseVersion(version), [version]);
  const reload = () => client.invalidateQueries({ queryKey: key });
  // Changes may overlap (a second drag before the first is saved). The plan is only loaded again
  // when the last of them is through, so an older answer never replaces a newer state on screen.
  const open = useRef(0);
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => {
      open.current++;
      try {
        await action();
      } finally {
        open.current--;
      }
      if (open.current === 0) await reload();
    },
    onMutate: () => setError(null),
    onError: (e) => {
      setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      // The view may show something the server refused; load the real state.
      void reload();
    },
  });
  /** Shows a change at once, with dates from the engine in the browser; the server's answer follows. */
  const show = (change: (data: ScheduleData) => ScheduleData) => {
    void client.cancelQueries({ queryKey: key });
    client.setQueriesData<ScheduleData>({ queryKey: key }, (data) => (data ? change(data) : data));
  };
  const history = historyOf(scheduleId);
  const patch = (task: Task, changes: TaskChanges) => {
    show((data) => withTaskChanged(data, task.id, changes));
    run.mutate(async () => {
      const before = Object.fromEntries(Object.keys(changes).map((field) => [field, task[field as keyof Task]])) as TaskChanges;
      // A waiting time drops its trade; going back has to name it again.
      if ('is_waiting' in changes) before.trade_id = task.trade_id;
      await api('PATCH', `/tasks/${task.id}`, changes);
      history.record({ undo: () => api('PATCH', `/tasks/${task.id}`, before), redo: () => api('PATCH', `/tasks/${task.id}`, changes) });
    });
  };
  /** Several entries changed in one step, e.g. a selection that is moved: one step back takes all of it back. */
  const patchMany = (list: [Task, TaskChanges][]) => {
    if (list.length === 0) return;
    show((data) => list.reduce((next, [task, changes]) => withTaskChanged(next, task.id, changes), data));
    run.mutate(async () => {
      const before = list.map(([task, changes]) => [task.id, Object.fromEntries(Object.keys(changes).map((field) => [field, task[field as keyof Task]]))] as const);
      const send = async (items: (readonly [string, object])[]) => {
        for (const [id, changes] of items) await api('PATCH', `/tasks/${id}`, changes);
      };
      await send(list.map(([task, changes]) => [task.id, changes] as const));
      history.record({ undo: () => send(before), redo: () => send(list.map(([task, changes]) => [task.id, changes] as const)) });
    });
  };
  const link = (predecessor_id: string, successor_id: string, type: DependencyType = 'FS') => {
    show((data) => withLinkAdded(data, predecessor_id, successor_id, type));
    run.mutate(async () => {
      const create = async () => (await api<{ dependency: Dependency }>('POST', `/schedules/${scheduleId}/dependencies`, { predecessor_id, successor_id, type })).dependency.id;
      let id = await create();
      history.record({
        undo: () => api('DELETE', `/dependencies/${id}`),
        redo: async () => {
          id = await create();
        },
      });
    });
  };
  const removeTasks = (ids: string[]) => api<{ deleted: string[] }>('POST', `/schedules/${scheduleId}/tasks/delete`, { ids });
  const restoreTasks = (ids: string[]) => api('POST', `/schedules/${scheduleId}/tasks/restore`, { ids });
  /** Creates entries (one, or many with their links); `done` gets the ids by ref. Can be taken back. */
  const create = (entries: NewEntry[], links: NewLink[] = [], done?: (ids: Record<string, string>) => void) => {
    // A single entry is on screen before the server has it; its id then begins with "local-".
    if (entries.length === 1 && links.length === 0 && entries[0].kind !== 'group') {
      const entry = entries[0];
      show((data) =>
        withTaskAdded(data, {
          id: `local-${entry.ref}-${Date.now()}`,
          parent_id: entry.parent,
          kind: entry.kind,
          name: entry.name,
          position: 9999,
          start_date: entry.start_date ?? null,
          duration_days: entry.kind === 'milestone' ? 0 : (entry.duration_days ?? 1),
          is_contractual: entry.is_contractual ?? false,
          is_waiting: entry.is_waiting ?? false,
          trade_id: entry.trade_id ?? null,
          progress_percent: 0,
          color: entry.color ?? null,
          is_end: false,
          workers: entry.workers ?? null,
          steps: entry.steps ?? [],
          sequence_id: null,
        }),
      );
    }
    run.mutate(async () => {
      const { ids } = await api<{ ids: Record<string, string> }>('POST', `/schedules/${scheduleId}/tasks/bulk`, { tasks: entries, dependencies: links });
      const all = Object.values(ids);
      history.record({ undo: () => removeTasks(all), redo: () => restoreTasks(all) });
      done?.(ids);
    });
  };
  /** Deletes entries with everything below them. Can be taken back. */
  const remove = (ids: string[]) => {
    show((data) => withTasksRemoved(data, new Set(ids)));
    run.mutate(async () => {
      const { deleted } = await removeTasks(ids);
      history.record({ undo: () => restoreTasks(deleted), redo: () => removeTasks(ids) });
    });
  };
  const changeLink = (dependency: Dependency, changes: Partial<Pick<Dependency, 'type' | 'lag_days'>>) => {
    show((data) => withLinks(data, (links) => links.map((other) => (other.id === dependency.id ? { ...other, ...changes } : other))));
    run.mutate(async () => {
      await api('PATCH', `/dependencies/${dependency.id}`, changes);
      const before = { type: dependency.type, lag_days: dependency.lag_days };
      history.record({ undo: () => api('PATCH', `/dependencies/${dependency.id}`, before), redo: () => api('PATCH', `/dependencies/${dependency.id}`, changes) });
    });
  };
  const again = (dependency: Dependency) => api<{ dependency: Dependency }>('POST', `/schedules/${scheduleId}/dependencies`, { predecessor_id: dependency.predecessor_id, successor_id: dependency.successor_id, type: dependency.type, lag_days: dependency.lag_days });
  /** Removes links. Can be taken back. */
  const unlink = (dependencies: Dependency[]) => {
    if (dependencies.length === 0) return;
    const gone = new Set(dependencies.map((dependency) => dependency.id));
    show((data) => withLinks(data, (links) => links.filter((other) => !gone.has(other.id))));
    run.mutate(async () => {
      let ids = dependencies.map((dependency) => dependency.id);
      const drop = async () => {
        for (const id of ids) await api('DELETE', `/dependencies/${id}`);
      };
      await drop();
      history.record({
        undo: async () => {
          const made = [];
          for (const dependency of dependencies) made.push((await again(dependency)).dependency.id);
          ids = made;
        },
        redo: drop,
      });
    });
  };
  /** Puts an entry into another row, optionally on another day. Can be taken back. */
  const moveTo = (task: Task, parent_id: string | null, start_date?: string) => {
    run.mutate(async () => {
      const go = async (parent: string | null, date: string | null | undefined) => {
        await api('POST', `/tasks/${task.id}/move`, { parent_id: parent, position: 9999 });
        if (date !== undefined) await api('PATCH', `/tasks/${task.id}`, { start_date: date });
      };
      await go(parent_id, start_date);
      history.record({ undo: () => go(task.parent_id, start_date === undefined ? undefined : task.start_date), redo: () => go(parent_id, start_date) });
    });
  };
  /** Several calls to the server as one step that can be taken back; `join` merges it with the steps recorded just before. */
  const act = (redo: () => Promise<unknown>, undo: () => Promise<unknown>, join = 1) => {
    run.mutate(async () => {
      await redo();
      history.record({ undo, redo });
      history.join(join);
    });
  };
  return {
    schedule,
    trades,
    act,
    removeTasks,
    restoreTasks,
    error,
    setError,
    busy: run.isPending,
    change: (action: () => Promise<unknown>) => run.mutate(action),
    patch,
    patchMany,
    link,
    create,
    remove,
    changeLink,
    unlink,
    moveTo,
    history,
    undo: () => run.mutate(() => history.undo()),
    redo: () => run.mutate(() => history.redo()),
  };
}

/** Creates an entry; resolves with its id. */
export async function createTask(scheduleId: string, kind: TaskKind, parentId: string | null, extra: { name?: string; start_date?: string } = {}): Promise<string> {
  const created = await api<{ task: Task }>('POST', `/schedules/${scheduleId}/tasks`, { kind, name: extra.name ?? t.schedule.newNames[kind], parent_id: parentId, ...(extra.start_date ? { start_date: extra.start_date } : {}) });
  return created.task.id;
}

/** Months (or years) on top, days / calendar weeks / months below. */
export function TimeScale({ timeline, zoom }: { timeline: Timeline; zoom: Zoom }) {
  const top: { x: number; label: string }[] = [];
  const bottom: { x: number; width: number; label: string }[] = [];
  const { dayWidth } = timeline;
  for (let day = timeline.firstDay; day < timeline.firstDay + timeline.days; day++) {
    const date = new Date(day * 86_400_000);
    const first = day === timeline.firstDay;
    const monthStart = date.getUTCDate() === 1;
    const x = xOf(timeline, day);
    if (zoom === 'month') {
      if (first || (monthStart && date.getUTCMonth() === 0)) top.push({ x, label: String(date.getUTCFullYear()) });
      if (monthStart) bottom.push({ x, width: 31 * dayWidth, label: t.gantt.monthsShort[date.getUTCMonth()] });
    } else {
      if (zoom === 'day') {
        // Days leave room above them: every week names its number and month.
        if (date.getUTCDay() === 1) top.push({ x, label: t.gantt.weekOf(isoWeek(day), t.gantt.monthsShort[date.getUTCMonth()], date.getUTCFullYear()) });
        bottom.push({ x, width: dayWidth, label: String(date.getUTCDate()) });
      }
      // A label right before the next month's would overlap it.
      else if (monthStart || (first && date.getUTCDate() < 22)) top.push({ x, label: `${t.gantt.months[date.getUTCMonth()]} ${date.getUTCFullYear()}` });
      if (zoom === 'week' && date.getUTCDay() === 1) bottom.push({ x, width: 7 * dayWidth, label: t.gantt.week(isoWeek(day)) });
    }
  }
  return (
    <div className="tk-plan__head tk-gantt__scale" style={{ height: HEAD }}>
      {top.map((mark) => (
        <span key={mark.x} className="tk-gantt__week" style={{ left: mark.x, whiteSpace: 'nowrap' }}>
          {mark.label}
        </span>
      ))}
      {bottom.map((mark) => (
        <span key={mark.x} className="tk-gantt__day" style={{ left: mark.x, width: mark.width, overflow: 'hidden' }}>
          {mark.label}
        </span>
      ))}
    </div>
  );
}

/** Shaded days without work and the line for today, behind the rows. */
export function Backdrop({ calendar, timeline }: { calendar: ScheduleData['calendar']; timeline: Timeline }) {
  const today = todayDay();
  return (
    <div className="tk-plan__back">
      {timeline.dayWidth >= 8 &&
        offRanges(calendar, timeline).map((range) => (
          <div key={range.day} className={'tk-gantt__off' + (range.holiday ? ' tk-gantt__off--holiday' : '')} style={{ left: xOf(timeline, range.day), width: range.length * timeline.dayWidth }} />
        ))}
      {today >= timeline.firstDay && today < timeline.firstDay + timeline.days && <div className="tk-gantt__today" style={{ left: xOf(timeline, today) }} />}
    </div>
  );
}

export function ZoomControls({ zoom, onZoom, onToday }: { zoom: Zoom; onZoom: (zoom: Zoom) => void; onToday: () => void }) {
  return (
    <div className="tk-row">
      <div className="tk-seg" role="group" aria-label={t.gantt.zoom}>
        {ZOOMS.map((option) => (
          <button key={option} aria-pressed={zoom === option} onClick={() => onZoom(option)}>
            {t.gantt.zooms[option]}
          </button>
        ))}
      </div>
      <button className="tk-btn" title={t.plan.todayHint} onClick={onToday}>
        <Icon name="calendar" />
        {t.plan.today}
      </button>
    </div>
  );
}

/** Takes the member's own last change back or makes it again; also Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z). */
export function UndoControls({ history, busy, onUndo, onRedo }: { history: History; busy: boolean; onUndo: () => void; onRedo: () => void }) {
  const { canUndo, canRedo } = useSyncExternalStore(history.subscribe, history.snapshot);
  const latest = useRef({ canUndo, canRedo, busy, onUndo, onRedo });
  latest.current = { canUndo, canRedo, busy, onUndo, onRedo };

  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      // In a field the browser's own undo of the typed text comes first.
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
      const letter = event.key.toLowerCase();
      const now = latest.current;
      if (letter === 'z' && !event.shiftKey && now.canUndo && !now.busy) now.onUndo();
      else if ((letter === 'y' || (letter === 'z' && event.shiftKey)) && now.canRedo && !now.busy) now.onRedo();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <div className="tk-row" style={{ gap: 'var(--space-1)' }}>
      <button className="tk-btn tk-btn--icon" disabled={!canUndo || busy} aria-label={t.plan.undo} title={t.plan.undoHint} onClick={onUndo}>
        <Icon name="undo" />
      </button>
      <button className="tk-btn tk-btn--icon" disabled={!canRedo || busy} aria-label={t.plan.redo} title={t.plan.redoHint} onClick={onRedo}>
        <Icon name="redo" />
      </button>
    </div>
  );
}

/**
 * Scrolling of a plan view: jumps to a day, moves the visible part by dragging empty space, and
 * changes the scale with Ctrl + wheel. `side`: width of the sticky row titles.
 */
export function usePlanScroll(scroller: RefObject<HTMLDivElement>, timeline: Timeline | null, side: number, zoom: Zoom, onZoom: (zoom: Zoom) => void) {
  const [panning, setPanning] = useState(false);
  const pan = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const ready = timeline !== null;
  const latest = useRef({ timeline, zoom, onZoom });
  latest.current = { timeline, zoom, onZoom };

  const toDay = (day: number) => {
    const current = latest.current.timeline;
    if (current && scroller.current) scroller.current.scrollLeft = Math.max(0, xOf(current, day) - 4 * current.dayWidth);
  };
  const toToday = () => toDay(todayDay());

  // Opens on today when the plan covers it, else at its beginning.
  useEffect(() => {
    const current = latest.current.timeline;
    const today = todayDay();
    if (current && today > current.firstDay && today < current.firstDay + current.days) toDay(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the plan has loaded
  }, [ready]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const index = ZOOMS.indexOf(latest.current.zoom) + (event.deltaY > 0 ? 1 : -1);
      if (index >= 0 && index < ZOOMS.length) latest.current.onZoom(ZOOMS[index]);
    };
    // Not passive: the browser's own zoom must not happen as well.
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [scroller, ready]);

  const panHandlers = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      // Touch scrolls by itself; bars and buttons stop the event before it gets here.
      if (event.button !== 0 || event.pointerType === 'touch' || !scroller.current) return;
      pan.current = { x: event.clientX, y: event.clientY, left: scroller.current.scrollLeft, top: scroller.current.scrollTop, moved: false };
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const start = pan.current;
      if (!start || !scroller.current) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (!start.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!start.moved) {
        start.moved = true;
        setPanning(true);
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      scroller.current.scrollLeft = start.left - dx;
      scroller.current.scrollTop = start.top - dy;
    },
    onPointerUp: () => {
      pan.current = null;
      setPanning(false);
    },
    onPointerCancel: () => {
      pan.current = null;
      setPanning(false);
    },
  };

  /** The day under a pointer position, for creating an entry where the user points. */
  const dayAt = (clientX: number): number | null => {
    const current = latest.current.timeline;
    const element = scroller.current;
    if (!current || !element) return null;
    const x = clientX - element.getBoundingClientRect().left + element.scrollLeft - side;
    return current.firstDay + Math.floor(x / current.dayWidth);
  };

  return { panning, panHandlers, toToday, dayAt };
}

/** A pointer drag on a bar. `x`/`y`: pointer position inside the chart area, for the rubber band of a link. */
export interface Drag {
  id: string;
  mode: 'move' | 'resize' | 'link';
  originX: number;
  originY: number;
  dx: number;
  dy: number;
  x: number;
  y: number;
  /** False until the pointer has moved far enough to mean a drag and not a click. */
  active: boolean;
  /** Link only: the entry under the pointer. */
  target: string | null;
  /** Link only: the end of the bar the link starts at. */
  edge: 'start' | 'end';
  /** Link only: the half of the target under the pointer. */
  side: 'start' | 'end';
  /** Move only: the row (`data-area`) under the pointer. */
  area: string | null;
}

/** Where a drag ended: for a link the two ends it joins, for a move the row under the pointer. */
export interface DropInfo {
  edge: 'start' | 'end';
  side: 'start' | 'end';
  area: string | null;
}

/**
 * Dragging bars: move, change the duration, link. A press that does not move is a click and
 * changes nothing. `onDrop` gets the whole days moved, or the entry the link was dropped on.
 */
export function useBarDrag(options: { enabled: boolean; dayWidth: number; area: RefObject<HTMLElement>; onDrop: (task: Task, mode: Drag['mode'], days: number, target: string | null, info: DropInfo) => void }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const moved = useRef(false);
  const under = (event: PointerEvent<HTMLElement>, own: string) => {
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const bar = element?.closest<HTMLElement>('[data-task]');
    const id = bar?.dataset.task;
    const box = bar?.getBoundingClientRect();
    return {
      target: id && id !== own ? id : null,
      side: box && event.clientX > box.left + box.width / 2 ? ('end' as const) : ('start' as const),
      area: element?.closest<HTMLElement>('[data-area]')?.dataset.area ?? null,
    };
  };

  return {
    drag,
    /** Whether the last press on a bar ended without dragging, so it counts as a click. */
    wasClick: () => !moved.current,
    /** Px a bar's left edge (`edge` "start") or right edge ("end") is shifted by while it is dragged. */
    shift(taskId: string, edge: 'start' | 'end'): number {
      if (!drag || !drag.active || drag.id !== taskId || drag.mode === 'link') return 0;
      if (drag.mode === 'resize' && edge === 'start') return 0;
      return Math.round(drag.dx / options.dayWidth) * options.dayWidth;
    },
    begin(event: PointerEvent<HTMLElement>, task: Task, mode: Drag['mode'], edge: 'start' | 'end' = 'end') {
      // Always stops here: a press on a bar must not start moving the visible part.
      event.stopPropagation();
      moved.current = false;
      if (!options.enabled || event.button !== 0) return;
      // A finger on a bar scrolls the plan or taps it; it must not move the bar by accident.
      // The grip at the end and the dots for links still work with a finger.
      if (event.pointerType === 'touch' && mode === 'move') return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ id: task.id, mode, originX: event.clientX, originY: event.clientY, dx: 0, dy: 0, x: 0, y: 0, active: false, target: null, edge, side: 'start', area: null });
    },
    handlers(task: Task) {
      return {
        onPointerMove: (event: PointerEvent<HTMLElement>) => {
          if (!drag || drag.id !== task.id) return;
          const dx = event.clientX - drag.originX;
          const box = options.area.current?.getBoundingClientRect();
          const dy = event.clientY - drag.originY;
          const active = drag.active || Math.abs(dx) > 4 || (drag.mode === 'move' && Math.abs(dy) > 8) || drag.mode === 'link';
          if (active) moved.current = true;
          const at = under(event, task.id);
          setDrag({ ...drag, dx, dy, active, x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0), target: drag.mode === 'link' ? at.target : null, side: at.side, area: drag.mode === 'move' ? at.area : null });
        },
        onPointerUp: (event: PointerEvent<HTMLElement>) => {
          if (!drag || drag.id !== task.id) return;
          const current = drag;
          setDrag(null);
          if (!current.active) return;
          const at = under(event, task.id);
          const info: DropInfo = { edge: current.edge, side: at.side, area: current.mode === 'move' ? at.area : null };
          if (current.mode === 'link') {
            if (at.target) options.onDrop(task, 'link', 0, at.target, info);
          } else {
            const days = Math.round(current.dx / options.dayWidth);
            if (days !== 0 || (info.area !== null && Math.abs(current.dy) > 8)) options.onDrop(task, current.mode, days, null, info);
          }
        },
        onPointerCancel: () => setDrag(null),
      };
    },
  };
}

/**
 * One entry of the plan: name, duration, start, trade, progress. Every control saves at once;
 * what the member may not change is shown as text.
 */
export function TaskDialog({
  data,
  task,
  trades,
  canEdit,
  busy,
  error,
  reportCount,
  change,
  patch,
  onLinks,
  onReports,
  onClose,
}: {
  data: ScheduleData;
  task: Task;
  trades: Trade[];
  canEdit: boolean;
  busy: boolean;
  error: string | null;
  reportCount: number;
  change: (action: () => Promise<unknown>) => void;
  patch: (task: Task, changes: TaskChanges) => void;
  onLinks: () => void;
  onReports: () => void;
  onClose: () => void;
}) {
  const dates = data.computed.tasks[task.id];
  const isGroup = task.kind === 'group';
  const reports = mayReport(data, task);
  const update = (changes: TaskChanges) => patch(task, changes);
  const progress = (progress_percent: number) => change(() => api('PATCH', `/tasks/${task.id}/progress`, { progress_percent }));
  const below = data.tasks.filter((other) => other.parent_id === task.id).length;
  const predecessors = data.dependencies.filter((dependency) => dependency.successor_id === task.id).length;
  const trade = trades.find((option) => option.id === task.trade_id);
  const overrun = dates?.deadline_overrun_days ?? 0;
  // The trade's usual waiting time is offered until one follows this task.
  const waits = data.dependencies.some((dependency) => dependency.predecessor_id === task.id && data.tasks.find((other) => other.id === dependency.successor_id)?.is_waiting);
  const offer = canEdit && task.kind === 'task' && !task.is_waiting && trade?.waiting_days && !waits ? trade : null;

  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const [asking, setAsking] = useState(false);

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="task-title" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="tk-modal" style={{ maxWidth: 520, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="task-title">
            {isGroup ? t.plan.area : t.schedule.kinds[task.kind]}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
          <ErrorMessage>{error}</ErrorMessage>
          <label className="tk-field">
            <span className="tk-label">{t.plan.name}</span>
            {canEdit ? <CommitInput className="tk-input" value={task.name} required maxLength={255} selectOnMount={task.name === t.schedule.newNames[task.kind] || task.name === t.plan.newArea} onCommit={(name) => update({ name: name.trim() })} /> : <strong>{task.name}</strong>}
          </label>
          {!isGroup && (
            <>
              <div className="tk-row" style={{ alignItems: 'flex-end' }}>
                {task.kind === 'task' && (
                  <label className="tk-field" style={{ width: 150 }}>
                    <span className="tk-label">{t.plan.duration}</span>
                    {canEdit ? (
                      <CommitInput className="tk-input" type="number" min={1} max={5000} required value={String(task.duration_days ?? 1)} onCommit={(value) => update({ duration_days: Number(value) })} />
                    ) : (
                      <span>
                        {task.duration_days} {t.schedule.workdays}
                      </span>
                    )}
                  </label>
                )}
                <label className="tk-field" style={{ flex: 1, minWidth: 160 }}>
                  <span className="tk-label" title={t.schedule.startHint}>
                    {task.is_contractual ? t.schedule.contractual : t.plan.start}
                  </span>
                  {canEdit ? (
                    <CommitInput className="tk-input" type="date" value={task.start_date ?? ''} onCommit={(value) => update({ start_date: value === '' ? null : value })} />
                  ) : (
                    <span>{task.start_date ? formatDate(task.start_date) : t.plan.startAuto}</span>
                  )}
                </label>
              </div>
              {task.kind === 'milestone' && canEdit && (
                <label className="tk-check" title={t.deadline.contractualHint}>
                  <input
                    type="checkbox"
                    checked={task.is_contractual}
                    disabled={busy}
                    onChange={(event) => {
                      // Read now: the controlled box snaps back before the request starts.
                      const is_contractual = event.target.checked;
                      update({ is_contractual });
                    }}
                  />
                  {t.schedule.contractual}
                </label>
              )}
              {task.kind === 'task' && (canEdit || task.is_waiting) && (
                <label className="tk-check" title={t.plan.waitingHint}>
                  <input
                    type="checkbox"
                    checked={task.is_waiting}
                    disabled={busy || !canEdit}
                    onChange={(event) => {
                      const is_waiting = event.target.checked;
                      update({ is_waiting });
                    }}
                  />
                  {t.plan.waiting}
                </label>
              )}
              <label className="tk-field">
                <span className="tk-label">{t.plan.trade}</span>
                {task.is_waiting ? (
                  <span className="tk-muted">{t.plan.waitingNoTrade}</span>
                ) : canEdit ? (
                  <select
                    className="tk-input"
                    value={task.trade_id ?? ''}
                    disabled={busy}
                    onChange={(event) => {
                      const trade_id = event.target.value === '' ? null : event.target.value;
                      update({ trade_id });
                    }}
                  >
                    <option value="">{t.schedule.noTrade}</option>
                    {trades.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span>{trade?.name ?? t.schedule.noTrade}</span>
                )}
              </label>
              {offer && (
                <div>
                  <button className="tk-btn" disabled={busy} title={t.plan.addWaitingHint(offer.name)} data-testid="add-waiting" onClick={() => change(() => api('POST', `/tasks/${task.id}/waiting`))}>
                    <Icon name="clock" />
                    {t.plan.addWaiting(offer.waiting_name ?? t.trades.waitingDefault, offer.waiting_days ?? 1)}
                  </button>
                </div>
              )}
              <div className="tk-field">
                <span className="tk-label">{t.progress.col}</span>
                {!reports ? (
                  <span>{task.kind === 'milestone' ? (task.progress_percent >= 100 ? t.progress.reached : t.progress.open) : `${task.progress_percent} %`}</span>
                ) : task.kind === 'milestone' ? (
                  <label className="tk-check">
                    <input
                      type="checkbox"
                      checked={task.progress_percent >= 100}
                      disabled={busy}
                      onChange={(event) => {
                        const reached = event.target.checked;
                        progress(reached ? 100 : 0);
                      }}
                    />
                    {t.progress.reached}
                  </label>
                ) : (
                  <div className="tk-row">
                    {[0, 25, 50, 75, 100].map((step) => (
                      <button key={step} className={'tk-btn' + (task.progress_percent === step ? ' tk-btn--primary' : '')} disabled={busy} onClick={() => progress(step)}>
                        {step} %
                      </button>
                    ))}
                    <CommitInput className="tk-input" style={{ width: 84 }} type="number" min={0} max={100} required aria-label={t.progress.label} value={String(task.progress_percent)} onCommit={(value) => progress(Number(value))} />
                  </div>
                )}
              </div>
            </>
          )}
          {dates?.early_start && dates.early_finish && (
            <p className="tk-row" style={{ margin: 0 }}>
              <span className="tk-mono">{task.kind === 'milestone' ? formatDate(dates.early_start) : t.plan.dates(formatDate(dates.early_start), formatDate(dates.early_finish))}</span>
              {isGroup ? (
                <span className="tk-badge">{data.progress[task.id] ?? 0} %</span>
              ) : overrun > 0 ? (
                <span className="tk-badge tk-badge--danger">{t.deadline.late(overrun)}</span>
              ) : dates.critical ? (
                <span className="tk-badge tk-badge--danger" title={t.schedule.criticalHint}>
                  {(dates.total_float_days ?? 0) < 0 ? t.schedule.negativeFloat(dates.total_float_days ?? 0) : t.schedule.critical}
                </span>
              ) : (
                dates.total_float_days !== null && <span className="tk-badge">{t.plan.float(dates.total_float_days)}</span>
              )}
            </p>
          )}
        </div>
        <div className="tk-modal__foot" style={{ justifyContent: 'space-between' }}>
          <div className="tk-row">
            {!isGroup && canEdit && (
              <button className="tk-btn" onClick={onLinks}>
                <Icon name="link" />
                {t.plan.links(predecessors)}
              </button>
            )}
            {!isGroup && (reports || reportCount > 0) && (
              <button className="tk-btn" onClick={onReports}>
                <Icon name="edit" />
                {reports ? t.plan.reports(reportCount) : t.plan.reportsRead(reportCount)}
              </button>
            )}
          </div>
          <div className="tk-row">
            {canEdit && (
              <button className="tk-textbtn tk-textbtn--danger" disabled={busy} onClick={() => setAsking(true)}>
                {t.schedule.remove}
              </button>
            )}
            <button className="tk-btn tk-btn--primary" onClick={onClose}>
              {t.common.close}
            </button>
          </div>
        </div>
        {asking && (
          <ConfirmDialog
            title={below > 0 ? t.schedule.confirmRemoveGroup(task.name, below) : t.plan.confirmRemove(task.name)}
            confirmLabel={t.schedule.remove}
            onCancel={() => setAsking(false)}
            onConfirm={() => {
              change(() => api('DELETE', `/tasks/${task.id}`));
              onClose();
            }}
          />
        )}
      </div>
    </div>
  );
}
