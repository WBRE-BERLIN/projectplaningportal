import { formatDay, parseDay, weekday } from '@takto/scheduling';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { allows, api, type Dependency, type DependencyType, type NewEntry, type NewLink, type Task } from '../api';
import { ConfirmDialog } from '../components/Confirm';
import { ErrorMessage, Icon } from '../components/ui';
import { formatDate, formatDayMonth, t } from '../i18n/de';
import { buildAreas, cardStatus, weeklyLoad, type AreaRow, type CardStatus } from '../lib/areaPlan';
import { isoWeek, linkPathAt, nextWorkingDay, offRanges, timelineFor, workingDaysBetween, xOf, type Anchor } from '../lib/gantt';
import { isLocal, withTheirWaits } from '../lib/localPlan';
import { latestReports, STAND_COLOR, standOf, STANDS } from '../lib/stand';
import { buildRows, filterTasks, isFiltering, rowDropTarget, type TaskFilter } from '../lib/taskTree';
import { COLOR_MODES, EntryPanel, FilterPanel, type ColorMode, type Draft } from './BoardPanel';
import { BoardScale, ClosureDialog, HoverCard, LinkEditor, Menu, PlanBar, Popover, SCALE_HEIGHT, ShortcutsDialog, ZOOM_MAX, ZOOM_MIN, ZoomSlider, type MenuEntry } from './BoardParts';
import { SequencesDialog, VersionsDialog } from './PlanExtras';
import { isNarrow, todayDay, useBarDrag, usePlan, usePlanScroll, useStored } from './PlanShared';
import { ReportDialog, reportCounts, useReports } from './ReportDialog';
import { DeadlineBanner, mayReport } from './ScheduleTools';

const SIDE_WIDE = 300;
const SIDE_NARROW = 132;
/** Height of one line of cards inside a row, of a card, and of the line that carries the milestones. */
const LANE = 46;
const CARD = 38;
const HEADLINE = 38;
const PAD = 5;
const ROW_MIN = 48;
const LOAD = 104;

const ON_OFF = ['on', 'off'] as const;
const LOAD_MODES = ['count', 'workers'] as const;
const STATUS_COLOR: Record<CardStatus, string> = { done: 'var(--ok)', running: 'var(--info)', late: 'var(--danger)', open: 'var(--ink-muted)' };
const LINK_TYPE: Record<string, DependencyType> = { 'end-start': 'FS', 'end-end': 'FF', 'start-start': 'SS', 'start-end': 'SF' };

/** What was copied or cut: entries with their links, or whole rows. Kept while the page is open. */
let clipboard: { tasks: Task[]; links: Dependency[]; starts: Record<string, number>; rows: boolean; cut: boolean; scheduleId: string } | null = null;

function inField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]') !== null;
}

interface Props {
  scheduleId: string;
  title: string;
  canEdit: boolean;
  userId: string;
  filter: TaskFilter;
  onFilter: (filter: TaskFilter) => void;
  baselineId: string | null;
  onBaseline: (id: string | null) => void;
  /** Entries of "Mehr" that belong to the project, below those of the board. */
  more: MenuEntry[];
  /** Shown on the right of the bar, e.g. who else has the plan open. */
  right?: ReactNode;
  /** The schedule is a variant: the board gets a red frame. */
  planning: boolean;
  onPlanning: () => void;
  onLeavePlanning: () => void;
  /** Reloads the project, after its calendar changed. */
  onProjectChanged: () => Promise<unknown>;
  /** An entry to select and scroll to, asked for from outside (plan check); `n` makes each ask a new one. */
  showTask?: { id: string; n: number } | null;
}

/**
 * The plan as a board: one row per area, the tasks in it as cards on the time axis, milestones as
 * flags on the head line of their row. A click selects and opens the panel on the right, a double
 * click on a free spot starts a new entry, a right click opens the menu of what is under the
 * pointer. Dates come from the engine; the board only sends what the member changed.
 */
export function Board({ scheduleId, title, canEdit, userId, filter, onFilter, baselineId, onBaseline, more, right, planning, onPlanning, onLeavePlanning, onProjectChanged, showTask }: Props) {
  const plan = usePlan(scheduleId, baselineId);
  const client = useQueryClient();
  const { schedule, trades, error, setError, busy, change, patch, patchMany, link, create, remove, changeLink, unlink, moveTo, history, undo, redo, act, removeTasks, restoreTasks } = plan;
  const reports = useReports(scheduleId).data ?? [];
  const { canUndo, canRedo } = useSyncExternalStore(history.subscribe, history.snapshot);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [colorMode, setColorMode] = useStored<ColorMode>('takto.plan.color', 'trade', COLOR_MODES);
  const [arrows, setArrows] = useStored('takto.plan.arrows', 'on', ON_OFF);
  const [load, setLoad] = useStored('takto.plan.load', 'off', ON_OFF);
  const [loadMode, setLoadMode] = useStored('takto.plan.loadMode', 'count', LOAD_MODES);
  const [dayWidth, setDayWidth] = useState(() => {
    const stored = Number(window.localStorage?.getItem('takto.plan.dayWidth'));
    return stored >= ZOOM_MIN && stored <= ZOOM_MAX ? stored : 30;
  });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [rowSel, setRowSel] = useState<string | null>(null);
  const [panel, setPanel] = useState<'entry' | 'filter' | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
  const [linkPop, setLinkPop] = useState<{ id: string; x: number; y: number } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [rowDrop, setRowDrop] = useState<{ id: string; left: number; width: number; y: number } | null>(null);
  const [tip, setTip] = useState<{ id: string; x: number; top: number; bottom: number } | null>(null);
  const tipTimer = useRef<number | undefined>(undefined);
  const hideTip = () => {
    window.clearTimeout(tipTimer.current);
    setTip(null);
  };
  const [dayLine, setDayLine] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; text: string; label: string; run: () => void } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'reports' | 'versions' | 'sequences' | 'keys' | { closure: 'pause' | 'info' | 'work'; day: string }>(null);
  const [seqTarget, setSeqTarget] = useState<{ parentId: string | null; day: string } | null>(null);
  const [frame, setFrame] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [spot, setSpot] = useState<{ row: string; day: number; lane: number } | null>(null);
  const [legendAt, setLegendAt] = useState<{ x: number; y: number } | null>(null);
  const SIDE = isNarrow() ? SIDE_NARROW : SIDE_WIDE;
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const lanes = useRef<ReadonlyMap<string, number>>(new Map());
  const gesture = useRef<{ kind: 'pan' | 'frame'; x: number; y: number; left: number; top: number; moved: boolean; add: boolean } | null>(null);
  const space = useRef(false);
  const hover = useRef<{ row: string; day: number } | null>(null);
  const zoomAnchor = useRef<number | null>(null);

  // Asked for from outside (plan check): select the entry and scroll to it.
  useEffect(() => {
    if (!showTask) return;
    setSelected(new Set([showTask.id]));
    setRowSel(null);
    setDraft(null);
    setEditing(false);
    setPanel('entry');
    setFlash(showTask.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per ask
  }, [showTask?.n]);
  useEffect(() => {
    if (!flash) return;
    scroller.current?.querySelector(`[data-task="${flash}"]`)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    const timer = window.setTimeout(() => setFlash(null), 2500);
    return () => window.clearTimeout(timer);
  }, [flash]);

  // The panel takes room on the right: what it is about must not end up behind it.
  const shown = draft ? `${draft.parent}/${draft.start}` : selected.size === 1 ? [...selected][0] : '';
  useEffect(() => {
    const element = scroller.current;
    const target = element?.querySelector<HTMLElement>(draft ? '[data-testid="draft"]' : '.is-selected');
    if (!element || !target || panel !== 'entry') return;
    const box = target.getBoundingClientRect();
    const view = element.getBoundingClientRect();
    if (box.right > view.right - 24) element.scrollBy({ left: Math.min(box.right - view.right + 48, box.left - view.left - SIDE - 24), behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the panel opens or its entry changes
  }, [panel, shown]);

  const data = schedule.data;
  const timeline = data
    ? timelineFor(
        data.project.start_date,
        [...Object.values(data.computed.tasks).flatMap((dates) => [dates.early_start, dates.early_finish]), draft?.start ?? null],
        dayWidth,
      )
    : null;

  /** Changes the scale and keeps the middle of what is visible where it is. */
  const zoomTo = (next: number) => {
    const width = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(next)));
    const element = scroller.current;
    if (width === dayWidth) return;
    if (element && timeline) zoomAnchor.current = timeline.firstDay + (element.scrollLeft + (element.clientWidth - SIDE) / 2) / dayWidth;
    setDayWidth(width);
    try {
      window.localStorage.setItem('takto.plan.dayWidth', String(width));
    } catch {
      // Private mode: the scale then holds until the page is left.
    }
  };
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && timeline && zoomAnchor.current !== null) element.scrollLeft = (zoomAnchor.current - timeline.firstDay) * dayWidth - (element.clientWidth - SIDE) / 2;
    zoomAnchor.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only after the scale changed
  }, [dayWidth]);
  // usePlanScroll steps through three named scales; here Ctrl + wheel changes the width of a day.
  const scroll = usePlanScroll(scroller, timeline, SIDE, 'week', (step) => zoomTo(step === 'day' ? dayWidth * 1.25 + 1 : dayWidth / 1.25));

  const dragging = useBarDrag({
    enabled: canEdit,
    dayWidth,
    area,
    onDrop: (task, mode, days, target, info) => {
      if (!data || isLocal(task.id)) return;
      if (mode === 'link') {
        if (target && !isLocal(target)) link(task.id, target, LINK_TYPE[`${info.edge}-${info.side}`]);
        return;
      }
      const startOf = (id: string) => parseDay(data.computed.tasks[id]?.early_start ?? '');
      const start = startOf(task.id);
      const finish = parseDay(data.computed.tasks[task.id]?.early_finish ?? '');
      if (start === null || finish === null) return;
      if (mode === 'resize') {
        const duration_days = workingDaysBetween(data.calendar, start, finish + days);
        if (duration_days !== task.duration_days) patch(task, { duration_days });
        return;
      }
      const group = selected.has(task.id) && selected.size > 1 ? data.tasks.filter((other) => selected.has(other.id) && !isLocal(other.id)) : [task];
      // Into another row: only a single entry, and a task never onto the row of the events.
      const own = task.parent_id ?? (task.kind === 'milestone' ? 'events' : 'none');
      if (group.length === 1 && info.area && info.area !== own && !(task.kind === 'task' && info.area === 'events')) {
        const parent = info.area === 'events' || info.area === 'none' ? null : info.area;
        if (parent !== task.parent_id) {
          moveTo(task, parent, days !== 0 ? formatDay(start + days) : undefined);
          return;
        }
      }
      if (days === 0) return;
      patchMany(
        group.flatMap((other) => {
          const from = startOf(other.id);
          return from === null ? [] : [[other, { start_date: formatDay(from + days) }] as [Task, { start_date: string }]];
        }),
      );
    },
  });

  // The latest of everything the keyboard needs, without binding the listener anew on every render.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !inField(event.target)) space.current = true;
      keys.current(event);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space') space.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  if (schedule.isPending || !data || !timeline) return schedule.isError ? <ErrorMessage>{t.errors.unknown}</ErrorMessage> : <p className="tk-muted">{t.common.loading}</p>;

  const { tasks, computed, calendar, progress, baseline, dependencies } = data;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visible = filterTasks(tasks, computed.tasks, filter);
  const built = buildAreas(tasks, computed.tasks, visible, collapsed, lanes.current);
  const emptyRow = (key: 'events' | 'none'): AreaRow => ({ key, kind: key === 'events' ? 'events' : 'loose', id: null, group: null, depth: 0, number: '', hasAreas: false, collapsed: false, span: null, items: [], lanes: 1, marks: [] });
  // The row of the events is always there for those who plan: it is where a milestone without an area goes.
  let rows: AreaRow[] = canEdit && visible === null && built[0]?.kind !== 'events' ? [emptyRow('events'), ...built] : built;
  // A new entry without an area needs its row before it exists.
  if (draft && draft.parent === null && draft.kind === 'task' && !rows.some((row) => row.key === 'none')) rows = [...rows.filter((row) => row.kind === 'events'), emptyRow('none'), ...rows.filter((row) => row.kind !== 'events')];
  lanes.current = new Map([...lanes.current, ...rows.flatMap((row) => row.items.map((item) => [item.task.id, item.lane] as const))]);
  const today = todayDay();
  const tradeOf = new Map(trades.map((trade) => [trade.id, trade]));
  const treeRows = new Map(buildRows(tasks).map((row) => [row.task.id, row]));
  const rowKeyOf = (task: Task) => task.parent_id ?? (task.kind === 'milestone' ? 'events' : 'none');
  const draftRow = draft ? (draft.parent ?? (draft.kind === 'milestone' ? 'events' : 'none')) : null;

  // Where every row and every card sits, so arrows, the frame and the outline of a new entry can be placed.
  const layout = new Map<string, { top: number; height: number; cards: number; bar: boolean }>();
  const anchors = new Map<string, Anchor>();
  let total = 0;
  for (const row of rows) {
    const bar = row.span !== null && (row.hasAreas || row.collapsed);
    const head = bar || row.marks.length > 0 || row.kind === 'events' || (draftRow === row.key && draft?.kind === 'milestone');
    const cards = PAD + (head ? HEADLINE : 0);
    const drafting = draftRow === row.key && draft?.kind === 'task';
    const needsLanes = row.items.length > 0 || !head || drafting;
    // The outline of a new task gets a line of its own below the cards.
    const height = Math.max(ROW_MIN, cards + (needsLanes && !row.collapsed ? (row.lanes + (drafting && row.items.length > 0 ? 1 : 0)) * LANE : 0) + PAD);
    layout.set(row.key, { top: total, height, cards, bar });
    for (const item of row.marks) {
      const center = xOf(timeline, item.start) + dayWidth / 2 + dragging.shift(item.task.id, 'end');
      anchors.set(item.task.id, { x1: center - 11, x2: center + 11, y: total + PAD + HEADLINE / 2 });
    }
    for (const item of row.items) {
      const x1 = xOf(timeline, item.start) + dragging.shift(item.task.id, 'start');
      anchors.set(item.task.id, { x1, x2: Math.max(xOf(timeline, item.finish + 1) + dragging.shift(item.task.id, 'end'), x1 + dayWidth), y: total + cards + item.lane * LANE + CARD / 2 });
    }
    total += height;
  }
  const dragSource = dragging.drag?.mode === 'link' ? anchors.get(dragging.drag.id) : undefined;
  const width = timeline.days * dayWidth;
  const counts = reportCounts(reports);
  const latest = latestReports(reports);
  const standFor = (task: Task) => standOf(progress[task.id] ?? 0, latest.get(task.id));
  const single = selected.size === 1 ? (byId.get([...selected][0]) ?? null) : null;
  const chosen = tasks.filter((task) => selected.has(task.id));
  const focusSet = focus ? new Set([focus, ...dependencies.flatMap((dependency) => (dependency.predecessor_id === focus ? [dependency.successor_id] : dependency.successor_id === focus ? [dependency.predecessor_id] : []))]) : null;
  const popLink = linkPop ? dependencies.find((dependency) => dependency.id === linkPop.id) : undefined;

  const paint = (task: Task, start: number, finish: number): string => {
    if (colorMode === 'status') return task.is_waiting ? 'var(--ink-muted)' : STAND_COLOR[standFor(task)];
    if (colorMode === 'variance') {
      const days = baseline?.tasks[task.id]?.finish_variance_days;
      return days === null || days === undefined ? 'var(--ink-muted)' : days > 0 ? 'var(--danger)' : days === 0 ? 'var(--ok)' : 'var(--info)';
    }
    const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
    return trade ? `var(--trade-${trade.color})` : 'var(--ink-muted)';
  };

  // ── What the member can do ────────────────────────────────────────────────


  function select(ids: string[], openPanel = false) {
    setSelected(new Set(ids));
    setRowSel(null);
    setDraft(null);
    setEditing(false);
    setError(null);
    if (openPanel && ids.length === 1) setPanel('entry');
    else if (panel === 'entry') setPanel(null);
  }
  function closePanel() {
    setPanel(null);
    setDraft(null);
    setEditing(false);
  }
  function startDraft(kind: 'task' | 'milestone', rowKey: string, day: number) {
    if (!canEdit) return;
    const parent = rowKey === 'events' || rowKey === 'none' ? null : rowKey;
    // Zoomed out, a new task covers the working week it was placed in.
    const coarse = dayWidth < 18 && kind === 'task';
    const start = coarse ? day - (weekday(day) - 1) : day;
    setMenu(null);
    setSelected(new Set());
    setEditing(false);
    setError(null);
    setDraft({ kind, parent, start: formatDay(start), duration: coarse ? 5 : 1 });
    setPanel('entry');
  }
  function visibleDay(): number {
    const element = scroller.current;
    return element ? timeline!.firstDay + Math.floor((element.scrollLeft + (element.clientWidth - SIDE) / 3) / dayWidth) : today;
  }
  function removeEntries(ids: string[]) {
    const picked = ids.filter((id) => !isLocal(id));
    if (picked.length === 0) return;
    // A waiting time goes with the work it follows.
    remove(withTheirWaits(picked, tasks, dependencies));
    setSelected(new Set());
    if (panel === 'entry') closePanel();
  }
  function shiftSelection(step: 1 | -1, resize: boolean) {
    const list = chosen.filter((task) => !isLocal(task.id));
    if (resize) {
      patchMany(list.filter((task) => task.kind === 'task' && (task.duration_days ?? 1) + step >= 1).map((task) => [task, { duration_days: (task.duration_days ?? 1) + step }]));
      return;
    }
    patchMany(
      list.flatMap((task) => {
        const start = parseDay(computed.tasks[task.id]?.early_start ?? '');
        return start === null ? [] : [[task, { start_date: formatDay(nextWorkingDay(calendar, start, step)) }] as [Task, { start_date: string }]];
      }),
    );
  }

  /** The entries of a copy, with their links, shifted by `shift` days and put into `parent` (or where they were). */
  function copies(list: Task[], links: Dependency[], starts: Record<string, number>, shift: number, parent: string | null | undefined): { entries: NewEntry[]; links: NewLink[] } {
    const ids = new Set(list.map((task) => task.id));
    const inner = links.filter((dependency) => ids.has(dependency.predecessor_id) && ids.has(dependency.successor_id));
    const follows = new Set(inner.map((dependency) => dependency.successor_id));
    return {
      entries: list.map((task) => ({
        ref: task.id,
        parent: task.parent_id !== null && ids.has(task.parent_id) ? task.parent_id : parent === undefined ? task.parent_id : parent,
        kind: task.kind,
        name: task.name,
        // What follows another copied entry keeps following it; the rest holds its place.
        start_date: task.kind === 'group' || follows.has(task.id) || starts[task.id] === undefined ? null : formatDay(starts[task.id] + shift),
        duration_days: task.kind === 'task' ? (task.duration_days ?? 1) : undefined,
        is_contractual: task.is_contractual,
        is_waiting: task.is_waiting,
        trade_id: task.trade_id,
        color: task.color,
        workers: task.workers,
        steps: (task.steps ?? []).map((step) => ({ text: step.text, done: false })),
      })),
      links: inner.map((dependency) => ({ predecessor: dependency.predecessor_id, successor: dependency.successor_id, type: dependency.type, lag_days: dependency.lag_days })),
    };
  }
  function startsOf(list: Task[]): Record<string, number> {
    return Object.fromEntries(list.flatMap((task) => {
      const start = parseDay(computed.tasks[task.id]?.early_start ?? '');
      return start === null ? [] : [[task.id, start]];
    }));
  }
  function below(id: string): Task[] {
    return tasks.filter((task) => {
      for (let parent = task.parent_id; parent; parent = byId.get(parent)?.parent_id ?? null) if (parent === id) return true;
      return false;
    });
  }
  function copy(cut: boolean) {
    if (selected.size > 0) {
      clipboard = { tasks: chosen, links: dependencies, starts: startsOf(chosen), rows: false, cut, scheduleId };
    } else if (rowSel && byId.has(rowSel)) {
      const list = [byId.get(rowSel)!, ...below(rowSel)];
      clipboard = { tasks: list, links: dependencies, starts: startsOf(list), rows: true, cut, scheduleId };
    }
  }
  function paste() {
    if (!clipboard || !canEdit) return;
    const clip = clipboard;
    if (clip.rows) {
      const root = clip.tasks[0];
      const target = rowSel && byId.has(rowSel) ? byId.get(rowSel)! : null;
      const made = copies(clip.tasks, clip.links, clip.starts, 0, undefined);
      made.entries[0] = { ...made.entries[0], parent: target ? target.parent_id : root.parent_id };
      create(made.entries, made.links, (ids) => {
        if (target) change(() => api('POST', `/tasks/${ids[root.id]}/move`, { parent_id: target.parent_id, position: target.position + 1 }));
        setRowSel(ids[root.id]);
      });
    } else {
      // Under the pointer if it is over a row, else where the originals are.
      const at = hover.current && hover.current.row !== 'events' ? hover.current : null;
      const first = Math.min(...Object.values(clip.starts));
      const shift = at && Number.isFinite(first) ? at.day - first : 0;
      const made = copies(clip.tasks, clip.links, clip.starts, shift, at ? (at.row === 'none' ? null : at.row) : rowSel && byId.has(rowSel) ? rowSel : undefined);
      create(made.entries, made.links, (ids) => select(Object.values(ids)));
    }
    if (clip.cut && clip.scheduleId === scheduleId) {
      remove(clip.rows ? [clip.tasks[0].id] : clip.tasks.map((task) => task.id));
      clipboard = null;
    }
  }
  function duplicate() {
    if (selected.size > 0) {
      const made = copies(chosen, dependencies, startsOf(chosen), 0, undefined);
      create(made.entries, made.links, (ids) => select(Object.values(ids)));
    } else if (rowSel && byId.has(rowSel)) duplicateRow(byId.get(rowSel)!);
  }

  // ── Rows ──────────────────────────────────────────────────────────────────

  function addRow(parent: string | null, position: number | null, name = t.plan.newArea) {
    create([{ ref: 'row', parent, kind: 'group', name }], [], (ids) => {
      if (position !== null) change(() => api('POST', `/tasks/${ids.row}/move`, { parent_id: parent, position }));
      setRowSel(ids.row);
      setRenaming(ids.row);
    });
  }
  function duplicateRow(group: Task) {
    const list = [group, ...below(group.id)];
    const made = copies(list, dependencies, startsOf(list), 0, undefined);
    made.entries[0] = { ...made.entries[0], parent: group.parent_id, name: t.board.copyOf(group.name) };
    create(made.entries, made.links, (ids) => {
      change(() => api('POST', `/tasks/${ids[group.id]}/move`, { parent_id: group.parent_id, position: group.position + 1 }));
      setRowSel(ids[group.id]);
    });
  }
  /** A new level above the row: the row goes into a new area that takes its place. */
  function indentRow(group: Task) {
    const index = treeRows.get(group.id)?.index ?? group.position;
    create([{ ref: 'level', parent: group.parent_id, kind: 'group', name: t.board.newLevel }], [], (ids) => {
      // The new level and the move are one step: taking it back puts the row where it was and removes the level.
      act(
        async () => {
          await api('POST', `/tasks/${ids.level}/move`, { parent_id: group.parent_id, position: index });
          await api('POST', `/tasks/${group.id}/move`, { parent_id: ids.level, position: 0 });
        },
        () => api('POST', `/tasks/${group.id}/move`, { parent_id: group.parent_id, position: index }),
        2,
      );
      setRowSel(ids.level);
      setRenaming(ids.level);
    });
  }
  /** Takes a level out: what is in the row moves up to where the row was, then the row goes. */
  function outdentRow(group: Task) {
    const children = tasks.filter((task) => task.parent_id === group.id).sort((a, b) => a.position - b.position);
    const index = treeRows.get(group.id)?.index ?? group.position;
    act(
      async () => {
        let position = index;
        for (const child of children) await api('POST', `/tasks/${child.id}/move`, { parent_id: group.parent_id, position: ++position });
        await removeTasks([group.id]);
      },
      async () => {
        await restoreTasks([group.id]);
        await api('POST', `/tasks/${group.id}/move`, { parent_id: group.parent_id, position: index });
        for (const [at, child] of children.entries()) await api('POST', `/tasks/${child.id}/move`, { parent_id: group.id, position: at });
      },
    );
    setRowSel(null);
  }
  function deleteRow(group: Task) {
    const count = below(group.id).length;
    const run = () => {
      remove([group.id]);
      setRowSel(null);
      setConfirm(null);
    };
    if (count === 0) run();
    else setConfirm({ title: t.board.deleteRowTitle(group.name), text: t.board.deleteRowText(count), label: t.board.deleteRowYes, run });
  }
  function moveRow(group: Task, step: 1 | -1) {
    const row = treeRows.get(group.id);
    if (!row) return;
    const position = row.index + step;
    if (position < 0 || position >= row.siblings.length) return;
    placeRow(group, group.parent_id, position);
  }
  /** Puts a row somewhere else among the rows; can be taken back. */
  function placeRow(group: Task, parent_id: string | null, position: number) {
    const index = treeRows.get(group.id)?.index ?? group.position;
    act(
      () => api('POST', `/tasks/${group.id}/move`, { parent_id, position }),
      () => api('POST', `/tasks/${group.id}/move`, { parent_id: group.parent_id, position: index }),
    );
  }
  /** Dragging a row by its name: a line shows where it lands (upper or lower half of the row under the pointer; the lower half of an open level puts it inside). */
  function beginRowDrag(event: ReactPointerEvent<HTMLElement>, group: Task) {
    if (!canEdit || event.button !== 0 || renaming || visible !== null || (event.target as HTMLElement).closest('button, input')) return;
    const startY = event.clientY;
    let target: { parent_id: string | null; position: number } | null = null;
    let active = false;
    const onMove = (move: PointerEvent) => {
      if (!active && Math.abs(move.clientY - startY) < 6) return;
      active = true;
      const element = (document.elementFromPoint(move.clientX, move.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-row]');
      const row = element ? rows.find((other) => other.key === element.dataset.row) : undefined;
      target = null;
      if (element && row?.group) {
        const box = element.getBoundingClientRect();
        const lower = move.clientY > box.top + box.height / 2;
        const where = !lower ? 'before' : row.hasAreas && !row.collapsed ? 'into' : 'after';
        target = rowDropTarget(tasks, group.id, row.group.id, where);
        if (target) {
          setRowDrop({ id: group.id, left: box.left + (where === 'into' ? 28 : 0), width: box.width - (where === 'into' ? 28 : 0), y: lower ? box.bottom : box.top });
          return;
        }
      }
      setRowDrop({ id: group.id, left: 0, width: 0, y: 0 });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setRowDrop(null);
      if (active && target) placeRow(group, target.parent_id, target.position);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }
  function jump(row: AreaRow, end: 'first' | 'last') {
    const element = scroller.current;
    const days = [...row.items, ...row.marks].map((item) => (end === 'first' ? item.start : item.finish));
    const day = days.length > 0 ? (end === 'first' ? Math.min(...days) : Math.max(...days)) : row.span ? (end === 'first' ? row.span.start : row.span.finish) : null;
    if (element && day !== null) element.scrollTo({ left: Math.max(0, xOf(timeline!, day) - (element.clientWidth - SIDE) / 2), behavior: 'smooth' });
  }
  function toggle(row: AreaRow, wholeLevel: boolean) {
    if (!row.group) return;
    const ids = wholeLevel ? rows.filter((other) => other.group && other.depth === row.depth).map((other) => other.key) : [row.key];
    setCollapsed((old) => (row.collapsed ? new Set([...old].filter((id) => !ids.includes(id))) : new Set([...old, ...ids])));
  }

  // ── Menus ─────────────────────────────────────────────────────────────────

  function rowMenu(row: AreaRow): MenuEntry[] {
    const group = row.group;
    const day = visibleDay();
    const entries: MenuEntry[] = [];
    if (row.kind !== 'events') entries.push({ label: t.board.addTask, icon: 'plus', onClick: () => startDraft('task', row.key, day) });
    entries.push({ label: t.board.addMilestone, icon: 'diamond', onClick: () => startDraft('milestone', row.key, day) });
    if (row.kind !== 'events') {
      entries.push({
        label: t.board.insertSequence,
        icon: 'layers',
        onClick: () => {
          setSeqTarget({ parentId: row.id, day: formatDay(day) });
          setDialog('sequences');
        },
      });
    }
    entries.push('sep', { label: t.board.rowBelow, icon: 'plus', onClick: () => addRow(group ? group.parent_id : null, group ? group.position + 1 : null) });
    if (group) {
      const hasContent = tasks.some((task) => task.parent_id === group.id);
      entries.push(
        { label: t.board.rowInside, icon: 'indent', onClick: () => addRow(group.id, null) },
        'sep',
        { label: t.board.indentRow, icon: 'indent', disabled: row.depth >= 3, onClick: () => indentRow(group) },
        { label: t.board.outdentRow, icon: 'outdent', disabled: !hasContent, onClick: () => outdentRow(group) },
        { label: t.board.moveUp, icon: 'up', onClick: () => moveRow(group, -1) },
        { label: t.board.moveDown, icon: 'down', onClick: () => moveRow(group, 1) },
        'sep',
        { label: t.board.duplicate, icon: 'copy', keys: t.board.k.duplicate, onClick: () => duplicateRow(group) },
        {
          label: t.board.copy,
          icon: 'copy',
          keys: t.board.k.copy,
          onClick: () => {
            const list = [group, ...below(group.id)];
            clipboard = { tasks: list, links: dependencies, starts: startsOf(list), rows: true, cut: false, scheduleId };
          },
        },
        { label: t.board.pasteBelow, icon: 'paste', keys: t.board.k.paste, disabled: !clipboard, onClick: paste },
        'sep',
        { label: t.board.toFirst, icon: 'left', onClick: () => jump(row, 'first') },
        { label: t.board.toLast, icon: 'right', onClick: () => jump(row, 'last') },
        'sep',
        { label: t.board.rename, icon: 'edit', keys: 'E', onClick: () => setRenaming(group.id) },
        { label: t.schedule.remove, danger: true, keys: t.board.k.del, onClick: () => deleteRow(group) },
      );
    } else if (clipboard) entries.push({ label: t.board.paste, icon: 'paste', keys: t.board.k.paste, onClick: paste });
    return entries;
  }
  function cardMenu(task: Task): MenuEntry[] {
    const ids = selected.has(task.id) ? [...selected] : [task.id];
    const list = tasks.filter((other) => ids.includes(other.id));
    const links = dependencies.filter((dependency) => ids.includes(dependency.predecessor_id) || ids.includes(dependency.successor_id));
    return [
      { label: t.board.open, icon: 'eye', keys: '↵', disabled: ids.length > 1, onClick: () => select([task.id], true) },
      {
        label: t.board.edit,
        icon: 'edit',
        keys: 'E',
        disabled: ids.length > 1 || !canEdit,
        onClick: () => {
          select([task.id], true);
          setEditing(true);
        },
      },
      {
        label: t.board.reportShort,
        icon: 'flag',
        disabled: ids.length > 1 || !mayReport(data!, task),
        onClick: () => {
          select([task.id]);
          setDialog('reports');
        },
      },
      { label: t.board.showLinks, icon: 'link', disabled: ids.length > 1, onClick: () => setFocus(task.id) },
      'sep',
      { label: t.board.duplicate, icon: 'copy', keys: t.board.k.duplicate, disabled: !canEdit, onClick: () => {
          const made = copies(list, dependencies, startsOf(list), 0, undefined);
          create(made.entries, made.links, (made_ids) => select(Object.values(made_ids)));
        },
      },
      { label: t.board.copy, icon: 'copy', keys: t.board.k.copy, onClick: () => (clipboard = { tasks: list, links: dependencies, starts: startsOf(list), rows: false, cut: false, scheduleId }) },
      { label: t.board.cut, icon: 'cut', keys: t.board.k.cut, disabled: !canEdit, onClick: () => (clipboard = { tasks: list, links: dependencies, starts: startsOf(list), rows: false, cut: true, scheduleId }) },
      'sep',
      {
        label: t.board.makeSequence,
        icon: 'layers',
        disabled: !canEdit || list.filter((other) => other.kind === 'task').length < 2,
        onClick: () => {
          setSelected(new Set(ids));
          setSeqTarget(null);
          setDialog('sequences');
        },
      },
      { label: t.board.unlinkAll, icon: 'link', disabled: !canEdit || links.length === 0, onClick: () => unlink(links) },
      'sep',
      { label: t.schedule.remove, danger: true, keys: t.board.k.del, disabled: !canEdit, onClick: () => removeEntries(ids) },
    ];
  }
  function spotMenu(row: AreaRow, day: number): MenuEntry[] {
    const entries: MenuEntry[] = [];
    if (row.kind !== 'events') entries.push({ label: t.board.addTask, icon: 'plus', keys: t.board.k.dbl, onClick: () => startDraft('task', row.key, day) });
    entries.push({ label: t.board.addMilestone, icon: 'diamond', onClick: () => startDraft('milestone', row.key, day) });
    if (row.kind !== 'events') {
      entries.push({
        label: t.board.insertSequence,
        icon: 'layers',
        onClick: () => {
          setSeqTarget({ parentId: row.id, day: formatDay(day) });
          setDialog('sequences');
        },
      });
      if (clipboard && !clipboard.rows) {
        entries.push('sep', {
          label: t.board.pasteHere,
          icon: 'paste',
          keys: t.board.k.paste,
          onClick: () => {
            hover.current = { row: row.key, day };
            paste();
          },
        });
      }
    }
    return entries;
  }
  function dayMenu(day: number): MenuEntry[] {
    const iso = formatDay(day);
    const entries: MenuEntry[] = [{ label: dayLine === day ? t.board.dayLineOff : t.board.dayLineOn(formatDate(iso)), icon: 'target', onClick: () => setDayLine(dayLine === day ? null : day) }];
    if (data!.access.can_plan) entries.push('sep', { label: t.board.pauseAdd, icon: 'pause', onClick: () => setDialog({ closure: 'pause', day: iso }) }, { label: t.board.workAdd, icon: 'calendar', onClick: () => setDialog({ closure: 'work', day: iso }) }, { label: t.board.infoAdd, icon: 'info', onClick: () => setDialog({ closure: 'info', day: iso }) });
    return entries;
  }
  const boardMore: MenuEntry[] = [
    { heading: t.board.menuPlan },
    { label: t.board.loadToggle, checked: load === 'on', keys: 'R', onClick: () => setLoad(load === 'on' ? 'off' : 'on') },
    { label: t.plan.arrows, checked: arrows === 'on', onClick: () => setArrows(arrows === 'on' ? 'off' : 'on') },
    { label: t.board.restore, icon: 'history', onClick: () => setDialog('versions') },
    {
      label: t.board.sequences,
      icon: 'layers',
      onClick: () => {
        setSeqTarget(null);
        setDialog('sequences');
      },
    },
    ...(data.access.can_plan ? [{ label: planning ? t.board.planningLeave : t.board.planningEnter, icon: 'edit' as const, onClick: planning ? onLeavePlanning : onPlanning }] : []),
    { label: t.board.shortcuts, icon: 'keyboard', keys: '?', onClick: () => setDialog('keys') },
    'sep',
    ...more,
  ];

  // ── Keyboard ──────────────────────────────────────────────────────────────

  keys.current = (event) => {
    if (inField(event.target) || document.querySelector('.tk-overlay, .tk-ctx')) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const done = () => event.preventDefault();
    if (mod && !event.altKey) {
      if (key === 'z' && !event.shiftKey && canUndo && !busy) undo();
      else if ((key === 'y' || (key === 'z' && event.shiftKey)) && canRedo && !busy) redo();
      else if (key === 'a') setSelected(new Set(rows.flatMap((row) => [...row.items, ...row.marks].map((item) => item.task.id))));
      else if (key === 'c' && (selected.size > 0 || rowSel)) copy(false);
      else if (key === 'x' && canEdit && (selected.size > 0 || rowSel)) copy(true);
      else if (key === 'v' && canEdit && clipboard) paste();
      else if (key === 'd' && canEdit && (selected.size > 0 || rowSel)) duplicate();
      else return;
      done();
      return;
    }
    if (event.altKey) return;
    if (key === 'Escape') {
      if (linkPop) setLinkPop(null);
      else if (panel) closePanel();
      else if (selected.size > 0 || rowSel || focus) {
        setSelected(new Set());
        setRowSel(null);
        setFocus(null);
      } else return;
    } else if (key === 'f') setPanel(panel === 'filter' ? null : 'filter');
    else if (key === 'r') setLoad(load === 'on' ? 'off' : 'on');
    else if (key === 'h') scroll.toToday();
    else if (key === '?') setDialog('keys');
    else if (key === '1' || key === '2' || key === '3') setColorMode(COLOR_MODES[Number(key) - 1]);
    else if (key === '+' || key === '-') zoomTo(key === '+' ? dayWidth * 1.3 + 1 : dayWidth / 1.3);
    else if (key === 'Enter' && single) setPanel('entry');
    else if (key === 'e' && canEdit && single && single.kind !== 'group') {
      setPanel('entry');
      setEditing(true);
    } else if (key === 'e' && canEdit && rowSel && byId.has(rowSel)) setRenaming(rowSel);
    else if ((key === 'Delete' || key === 'Backspace') && canEdit && selected.size > 0) removeEntries([...selected]);
    else if ((key === 'Delete' || key === 'Backspace') && canEdit && rowSel && byId.has(rowSel)) deleteRow(byId.get(rowSel)!);
    else if ((key === 'ArrowLeft' || key === 'ArrowRight') && canEdit && selected.size > 0) shiftSelection(key === 'ArrowRight' ? 1 : -1, event.shiftKey);
    else return;
    done();
  };

  // ── Pointer on free space: a frame selects, the middle button (or Space) moves the view ──

  const pointer = {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      const element = scroller.current;
      if (event.pointerType === 'touch' || !element || (event.button !== 0 && event.button !== 1)) return;
      const pan = event.button === 1 || space.current;
      if (pan) event.preventDefault();
      gesture.current = { kind: pan ? 'pan' : 'frame', x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop, moved: false, add: event.ctrlKey || event.metaKey || event.shiftKey };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      const start = gesture.current;
      const element = scroller.current;
      const box = area.current?.getBoundingClientRect();
      if (!start || !element || !box) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (!start.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      if (!start.moved) {
        start.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        setMenu(null);
      }
      if (start.kind === 'pan') {
        element.scrollLeft = start.left - dx;
        element.scrollTop = start.top - dy;
      } else {
                setFrame({ x0: start.x - box.left, y0: start.y - box.top, x1: event.clientX - box.left, y1: event.clientY - box.top });
      }
    },
    onPointerUp: () => {
      const start = gesture.current;
      gesture.current = null;
      if (!start?.moved || start.kind !== 'frame' || !frame) {
        setFrame(null);
        return;
      }
      const left = Math.min(frame.x0, frame.x1);
      const rightEdge = Math.max(frame.x0, frame.x1);
      const top = Math.min(frame.y0, frame.y1);
      const bottom = Math.max(frame.y0, frame.y1);
      const hit = [...anchors].filter(([, box]) => box.x2 >= left && box.x1 <= rightEdge && box.y + CARD / 2 >= top && box.y - CARD / 2 <= bottom).map(([id]) => id);
      setFrame(null);
      setSelected(new Set(start.add ? [...selected, ...hit] : hit));
      setRowSel(null);
      if (panel === 'entry') closePanel();
    },
    onPointerCancel: () => {
      gesture.current = null;
      setFrame(null);
    },
  };

  const usedTrades = trades.filter((trade) => tasks.some((task) => task.trade_id === trade.id));
  const weeks = Math.floor(timeline.days / 7);
  const weekly =
    load === 'on'
      ? weeklyLoad(
          tasks
            .filter((task) => task.kind === 'task' && !task.is_waiting && (visible === null || visible.has(task.id)))
            .flatMap((task) => {
              const start = parseDay(computed.tasks[task.id]?.early_start ?? '');
              const finish = parseDay(computed.tasks[task.id]?.early_finish ?? '');
              return start === null || finish === null ? [] : [{ start, finish, weight: loadMode === 'workers' ? (task.workers ?? 0) : 1 }];
            }),
          timeline.firstDay,
          weeks,
        )
      : null;
  const closures = data.project.closures ?? [];
  const panelTask = draft ? null : single;
  const showPanel = panel === 'filter' || (panel === 'entry' && (draft !== null || panelTask !== null));

  return (
    <div className={'tk-pb' + (planning ? ' tk-pb--planning' : '')} data-testid="board">
      <PlanBar
        title={title}
        planning={planning}
        onLeavePlanning={onLeavePlanning}
        more={boardMore}
        hint={
          <>
            <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.legend} title={t.board.legend} data-testid="legend" onClick={(event) => setLegendAt(legendAt ? null : { x: event.currentTarget.getBoundingClientRect().left, y: event.currentTarget.getBoundingClientRect().bottom + 4 })}>
              <Icon name="info" />
            </button>
            {computed.project_finish && <span className="tk-caption tk-pb__finish">{t.schedule.projectFinish(formatDate(computed.project_finish))}</span>}
          </>
        }
        left={
          canEdit && (
            <div className="tk-row" style={{ gap: 0, flexWrap: 'nowrap' }}>
              <button className="tk-btn tk-btn--icon tk-btn--ghost" disabled={!canUndo || busy} aria-label={t.plan.undo} title={t.plan.undoHint} data-testid="undo" onClick={undo}>
                <Icon name="undo" />
              </button>
              <button className="tk-btn tk-btn--icon tk-btn--ghost" disabled={!canRedo || busy} aria-label={t.plan.redo} title={t.plan.redoHint} data-testid="redo" onClick={redo}>
                <Icon name="redo" />
              </button>
            </div>
          )
        }
        center={
          <button className={'tk-btn' + (panel === 'filter' || isFiltering(filter) ? ' tk-btn--primary' : '')} title={t.board.keyHint('F')} data-testid="filter" onClick={() => setPanel(panel === 'filter' ? null : 'filter')}>
            <Icon name="filter" />
            {t.board.filter}
            {isFiltering(filter) && ' •'}
          </button>
        }
        right={
          <>
            {right}
            <ZoomSlider value={dayWidth} onChange={zoomTo} />
          </>
        }
      />
      <ErrorMessage>{panel === 'entry' ? null : error}</ErrorMessage>
      <ErrorMessage>{computed.ok ? null : t.schedule.calcFailed}</ErrorMessage>
      <DeadlineBanner
        schedule={data}
        onShow={(task) => {
          const above = new Set<string>();
          for (let parent = task.parent_id; parent; parent = byId.get(parent)?.parent_id ?? null) above.add(parent);
          setCollapsed((old) => new Set([...old].filter((id) => !above.has(id))));
          setFlash(task.id);
        }}
      />
      <div className="tk-pb__body">
        <div ref={scroller} className={'tk-pb__scroll' + (focusSet ? ' tk-pb--focus' : '') + (dayWidth >= 12 ? ' tk-pb--days' : ' tk-pb--weeks')} style={{ ['--day-w' as string]: `${dayWidth}px` }} data-testid="area-plan">
          <div className="tk-plan__inner">
            <div className="tk-pb__side" style={{ width: SIDE }}>
              <div className="tk-pb__corner" style={{ height: SCALE_HEIGHT }}>
                <button className="tk-btn" title={t.plan.todayHint} data-testid="today" onClick={scroll.toToday}>
                  {t.plan.today}
                </button>
                {canEdit && (
                  <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.addRow} title={t.board.addRow} data-testid="add-row" onClick={() => addRow(null, null)}>
                    <Icon name="plus" />
                  </button>
                )}
              </div>
              {rows.map((row) => {
                const place = layout.get(row.key);
                const group = row.group;
                const level = row.kind === 'events' ? ' tk-pb__row--events' : row.hasAreas ? ` tk-pb__row--head-${Math.min(row.depth, 2)}` : ' tk-pb__row--leaf';
                return (
                  <div
                    key={row.key}
                    className={'tk-pb__row' + level + (rowDrop && group && rowDrop.id === group.id ? ' is-dragged' : '')}
                    onPointerDown={(event) => group && beginRowDrag(event, group)}
                    style={{ height: place?.height, paddingLeft: 10 + row.depth * 18 }}
                    data-row={row.key}
                    aria-selected={rowSel === row.key}
                    onClick={() => {
                      setRowSel(row.key);
                      setSelected(new Set());
                      if (panel === 'entry') closePanel();
                    }}
                    onDoubleClick={() => canEdit && group && setRenaming(group.id)}
                    onContextMenu={(event) => {
                      if (!canEdit) return;
                      event.preventDefault();
                      setRowSel(row.key);
                      setMenu({ x: event.clientX, y: event.clientY, entries: rowMenu(row) });
                    }}
                  >
                    {group ? (
                      <button
                        className="tk-pb__fold"
                        aria-label={`${row.collapsed ? t.schedule.expand : t.schedule.collapse}: ${group.name}`}
                        aria-expanded={!row.collapsed}
                        title={t.board.foldHint}
                        disabled={visible !== null}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle(row, event.altKey);
                        }}
                      >
                        <Icon name={row.collapsed ? 'right' : 'down'} />
                      </button>
                    ) : (
                      <span className="tk-pb__fold" />
                    )}
                    <div className="tk-pb__name">
                      {group && renaming === group.id ? (
                        <input
                          className="tk-input"
                          autoFocus
                          defaultValue={group.name}
                          maxLength={255}
                          aria-label={t.board.rename}
                          data-testid="row-name"
                          onFocus={(event) => event.currentTarget.select()}
                          onClick={(event) => event.stopPropagation()}
                          onBlur={(event) => {
                            const name = event.currentTarget.value.trim();
                            setRenaming(null);
                            if (name !== '' && name !== group.name) patch(group, { name });
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                            if (event.key === 'Escape') {
                              event.currentTarget.value = group.name;
                              event.currentTarget.blur();
                            }
                          }}
                        />
                      ) : (
                        <>
                          <strong title={group?.name}>{group ? group.name : row.kind === 'events' ? t.board.projectRow : t.plan.noArea}</strong>
                          {group && row.span && (row.hasAreas || row.collapsed) && (
                            <span className="tk-pb__meta">
                              {t.plan.span(formatDayMonth(formatDay(row.span.start)), formatDayMonth(formatDay(row.span.finish)))} · {progress[group.id] ?? 0} %
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    {canEdit && (
                      <span className="tk-pb__acts">
                        <button
                          className="tk-pb__act"
                          aria-label={row.kind === 'events' ? t.board.addMilestone : t.plan.addIn(group?.name ?? t.plan.noArea)}
                          title={row.kind === 'events' || row.hasAreas ? t.board.addMilestone : t.board.addTask}
                          data-testid={`add-in-${row.key}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            startDraft(row.kind === 'events' || row.hasAreas ? 'milestone' : 'task', row.key, visibleDay());
                          }}
                        >
                          <Icon name="plus" />
                        </button>
                        <button
                          className="tk-pb__act"
                          aria-label={t.board.rowMenu}
                          title={t.board.rowMenu}
                          onClick={(event) => {
                            event.stopPropagation();
                            const box = event.currentTarget.getBoundingClientRect();
                            setRowSel(row.key);
                            setMenu({ x: box.left, y: box.bottom + 2, entries: rowMenu(row) });
                          }}
                        >
                          <Icon name="more" />
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
              {weekly && (
                <div className="tk-pb__load tk-pb__load--side" style={{ height: LOAD }}>
                  <strong data-testid="load-peak">{t.board.loadPeak(weekly.peak)}</strong>
                  <label className="tk-caption">
                    {t.board.loadShow}{' '}
                    <select className="tk-pb__pick" value={loadMode} onChange={(event) => setLoadMode(event.target.value as (typeof LOAD_MODES)[number])}>
                      <option value="count">{t.board.loadCount}</option>
                      <option value="workers">{t.board.loadWorkers}</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
            <div className={'tk-pb__main' + (frame ? ' tk-pb__main--frame' : '')} style={{ width }} {...pointer}>
              <BoardScale timeline={timeline} today={today} dayLine={dayLine} onDay={(day, x, y) => setMenu({ x, y: y + 8, entries: dayMenu(day) })} />
              <div ref={area} style={{ position: 'relative' }}>
                <div className="tk-plan__back">
                  {dayWidth >= 6 && offRanges(calendar, timeline).map((range) => <div key={range.day} className={'tk-pb__off' + (range.holiday ? ' tk-pb__off--holiday' : '')} style={{ left: xOf(timeline, range.day), width: range.length * dayWidth }} />)}
                  {closures.map((closure) => {
                    const from = parseDay(closure.start_date);
                    const to = parseDay(closure.end_date);
                    if (from === null || to === null) return null;
                    return (
                      <div key={closure.id} className={'tk-pb__period tk-pb__period--' + closure.kind} style={{ left: xOf(timeline, from), width: (to - from + 1) * dayWidth }} title={closure.name}>
                        <span>{closure.name}</span>
                      </div>
                    );
                  })}
                  {today >= timeline.firstDay && today < timeline.firstDay + timeline.days && <div className="tk-pb__today" style={{ left: xOf(timeline, today) + dayWidth / 2 }} />}
                  {dayLine !== null && <div className="tk-pb__dayline" style={{ left: xOf(timeline, dayLine) + dayWidth / 2 }} data-testid="day-line" />}
                </div>
                {rows.map((row) => {
                  const place = layout.get(row.key);
                  const cards = place?.cards ?? PAD;
                  const level = row.kind === 'events' ? ' tk-pb__lane--events' : row.hasAreas ? ` tk-pb__lane--head-${Math.min(row.depth, 2)}` : '';
                  const dropHere = dragging.drag?.mode === 'move' && dragging.drag.active && dragging.drag.area === row.key && rowKeyOf(byId.get(dragging.drag.id) ?? tasks[0]) !== row.key;
                  return (
                    <div
                      key={row.key}
                      className={'tk-pb__lane' + level + (dropHere ? ' tk-pb__lane--drop' : '')}
                      data-area={row.key}
                      aria-selected={rowSel === row.key}
                      style={{ height: place?.height }}
                      onPointerMove={(event) => {
                        const day = event.target === event.currentTarget && !dragging.drag && !gesture.current?.moved && event.pointerType !== 'touch' ? scroll.dayAt(event.clientX) : null;
                        hover.current = day === null ? null : { row: row.key, day };
                        if (day === null || !canEdit || row.collapsed || draft) {
                          if (spot) setSpot(null);
                          return;
                        }
                        const y = event.clientY - event.currentTarget.getBoundingClientRect().top - cards;
                        const lane = row.kind === 'events' || row.hasAreas ? -1 : Math.max(0, Math.min(row.lanes - 1, Math.floor(y / LANE)));
                        if (!spot || spot.row !== row.key || spot.day !== day || spot.lane !== lane) setSpot({ row: row.key, day, lane });
                      }}
                      onPointerLeave={() => {
                        hover.current = null;
                        if (spot) setSpot(null);
                      }}
                      onClick={(event) => {
                        if (event.target !== event.currentTarget) return;
                        const day = scroll.dayAt(event.clientX);
                        if (day === null) return;
                        if (draft) {
                          // A click elsewhere moves the outline of the new entry there.
                          if (canEdit) setDraft({ ...draft, parent: row.key === 'events' || row.key === 'none' ? null : row.key, start: formatDay(day) });
                          return;
                        }
                        if (selected.size > 0 || panel === 'entry' || focus) {
                          setSelected(new Set());
                          setFocus(null);
                          closePanel();
                          return;
                        }
                        setRowSel(row.key);
                        if (canEdit && !row.collapsed) setMenu({ x: event.clientX + 6, y: event.clientY + 6, entries: spotMenu(row, day) });
                      }}
                      onDoubleClick={(event) => {
                        const day = scroll.dayAt(event.clientX);
                        if (canEdit && !row.collapsed && event.target === event.currentTarget && day !== null) startDraft(row.kind === 'events' || row.hasAreas ? 'milestone' : 'task', row.key, day);
                      }}
                      onContextMenu={(event) => {
                        if (event.target !== event.currentTarget || !canEdit) return;
                        event.preventDefault();
                        const day = scroll.dayAt(event.clientX);
                        if (day !== null) setMenu({ x: event.clientX, y: event.clientY, entries: spotMenu(row, day) });
                      }}
                    >
                      {spot && spot.row === row.key && !menu && !draft && (
                        <div className="tk-pb__spot" data-testid="spot" style={spot.lane < 0 ? { left: xOf(timeline, spot.day) + dayWidth / 2 - 13, width: 26, top: PAD + 4, height: 30 } : { left: xOf(timeline, spot.day), width: Math.max(dayWidth, 26), top: cards + spot.lane * LANE, height: CARD }} title={t.plan.spotHint}>
                          <Icon name="plus" />
                        </div>
                      )}
                      {draft && draftRow === row.key && (
                        <div
                          className={'tk-pb__draft' + (draft.kind === 'milestone' ? ' tk-pb__draft--ms' : '')}
                          data-testid="draft"
                          style={
                            draft.kind === 'milestone'
                              ? { left: xOf(timeline, parseDay(draft.start) ?? today) + dayWidth / 2 - 13, width: 26, top: PAD + 4, height: 30 }
                              : { left: xOf(timeline, parseDay(draft.start) ?? today), width: Math.max(dayWidth, draft.duration * dayWidth), top: cards + (row.items.length > 0 ? row.lanes : 0) * LANE, height: CARD }
                          }
                        />
                      )}
                      {place?.bar && row.span && <div className="tk-pb__sum" data-sum={row.id} style={{ left: xOf(timeline, row.span.start), width: xOf(timeline, row.span.finish + 1) - xOf(timeline, row.span.start), top: PAD + HEADLINE / 2 - 3 }} />}
                      {[...row.marks, ...row.items].map((item) => {
                        const { task } = item;
                        const dates = computed.tasks[task.id];
                        const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
                        const count = counts[task.id] ?? 0;
                        const isSelected = selected.has(task.id);
                        const isTarget = dragging.drag?.mode === 'link' && dragging.drag.target === task.id;
                        const dim = focusSet !== null && !focusSet.has(task.id);
                        const local = isLocal(task.id);
                        const common = {
                          'data-task': task.id,
                          tabIndex: 0,
                          role: 'button' as const,
                          'aria-pressed': isSelected,
                          onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
                            if (event.button === 1) return;
                            hideTip();
                            dragging.begin(event, task, 'move');
                          },
                          ...dragging.handlers(task),
                          onClick: (event: React.MouseEvent) => {
                            if (!dragging.wasClick() || local) return;
                            if (event.ctrlKey || event.metaKey || event.shiftKey) {
                              const next = new Set(selected);
                              if (next.has(task.id)) next.delete(task.id);
                              else next.add(task.id);
                              setSelected(next);
                              setRowSel(null);
                              if (next.size !== 1 && panel === 'entry') closePanel();
                            } else select([task.id], true);
                          },
                          onDoubleClick: () => setFocus(focus === task.id ? null : task.id),
                          onMouseEnter: (event: React.MouseEvent<HTMLElement>) => {
                            const box = event.currentTarget.getBoundingClientRect();
                            window.clearTimeout(tipTimer.current);
                            tipTimer.current = window.setTimeout(() => setTip({ id: task.id, x: Math.max(box.left, 8), top: box.top, bottom: box.bottom }), 450);
                          },
                          onMouseLeave: hideTip,
                          onContextMenu: (event: React.MouseEvent) => {
                            event.preventDefault();
                            if (local) return;
                            if (!selected.has(task.id)) setSelected(new Set([task.id]));
                            setMenu({ x: event.clientX, y: event.clientY, entries: cardMenu(task) });
                          },
                          onKeyDown: (event: React.KeyboardEvent) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              select([task.id], true);
                            }
                          },
                        };
                        const state = (isSelected ? ' is-selected' : '') + (isTarget || flash === task.id ? ' is-target' : '') + (dim ? ' is-dim' : '') + (local ? ' is-local' : '');
                        const dots = canEdit && !local && (
                          <>
                            <span className="tk-dot tk-dot--start" data-handle="link-start" title={t.board.dotStart} onPointerDown={(event) => dragging.begin(event, task, 'link', 'start')} />
                            <span className="tk-dot tk-dot--end" data-handle="link" title={t.board.dotEnd} onPointerDown={(event) => dragging.begin(event, task, 'link', 'end')} />
                          </>
                        );
                        if (task.kind === 'milestone') {
                          const overrun = dates?.deadline_overrun_days ?? 0;
                          const center = xOf(timeline, item.start) + dayWidth / 2 + dragging.shift(task.id, 'end');
                          const date = formatDate(dates?.early_start ?? '');
                          const color = task.color ? `var(--trade-${task.color})` : trade ? `var(--trade-${trade.color})` : 'var(--ms)';
                          const label = t.gantt.milestoneLabel(task.name, date) + (task.is_contractual ? ` · ${t.plan.fixed}` : '') + (overrun > 0 ? ` · ${t.deadline.late(overrun)}` : '') + (task.is_end ? ` · ${t.board.end}` : '');
                          return (
                            <div key={task.id} {...common} className={'tk-flag' + (overrun > 0 ? ' tk-flag--late' : '') + (task.progress_percent >= 100 ? ' tk-flag--done' : '') + state} style={{ left: center, top: PAD + 4, ['--c' as string]: color, cursor: canEdit ? 'grab' : 'pointer', touchAction: 'none' }} aria-label={label} title={label}>
                              <i className="tk-flag__gem" />
                              <span className="tk-flag__tag">
                                <b>
                                  {task.is_contractual && <Icon name="lock" />}
                                  {formatDayMonth(dates?.early_start ?? '')}
                                </b>
                                <span>{task.name}</span>
                              </span>
                              {dots}
                            </div>
                          );
                        }
                        const box = anchors.get(task.id);
                        const left = box?.x1 ?? 0;
                        const done = progress[task.id] ?? 0;
                        const color = paint(task, item.start, item.finish);
                        const cardWidth = (box?.x2 ?? left) - left;
                        const status = cardStatus(done, item.start, item.finish, today);
                        const sub = [task.is_waiting ? t.plan.legendWaiting : trade?.name, `${task.duration_days ?? 1} ${t.schedule.workdays}`, task.workers ? t.board.workersShort(task.workers) : null, done > 0 ? `${done} %` : null].filter(Boolean).join(' · ');
                        const stand = standFor(task);
                        return (
                          <div
                            key={task.id}
                            {...common}
                            className={'tk-task' + (task.is_waiting ? ' tk-task--wait' : '') + (dates?.critical ? ' tk-task--critical' : '') + (done >= 100 ? ' tk-task--done' : '') + (cardWidth < 60 ? ' tk-task--tiny' : '') + state}
                            style={{ left, width: cardWidth, top: cards + item.lane * LANE, height: CARD, ['--c' as string]: color, cursor: canEdit ? 'grab' : 'pointer', touchAction: 'none' }}
                            aria-label={t.gantt.barLabel(task.name, formatDate(dates?.early_start ?? ''), formatDate(dates?.early_finish ?? ''))}
                          >
                            {done > 0 && <i className="tk-task__fill" style={{ width: `${Math.min(100, done)}%` }} />}
                            <span className="tk-task__text">
                              <b>{task.name}</b>
                              <span>{sub}</span>
                            </span>
                            <span className="tk-task__icons">
                              {task.start_date && <Icon name="lock" />}
                              {task.sequence_id && <Icon name="layers" />}
                              {done >= 100 && <Icon name="check" />}
                            </span>
                            {count > 0 && (
                              <i className={'tk-bar__flag' + (stand === 'delay' || stand === 'disruption' ? ' tk-bar__flag--warn' : '')}>{stand === 'delay' || stand === 'disruption' ? '!' : count}</i>
                            )}
                            {canEdit && !local && <span className="tk-task__grip" data-handle="resize" title={t.plan.gripHint} onPointerDown={(event) => dragging.begin(event, task, 'resize')} />}
                            {dots}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
                {(arrows === 'on' || dragSource || focusSet) && (
                  <svg className="tk-pb__links" width={width} height={total} data-testid="area-links">
                    {dependencies.map((dependency) => {
                      const from = anchors.get(dependency.predecessor_id);
                      const to = anchors.get(dependency.successor_id);
                      const inFocus = focusSet !== null && (dependency.predecessor_id === focus || dependency.successor_id === focus);
                      if (!from || !to || (arrows !== 'on' && !inFocus)) return null;
                      const critical = computed.tasks[dependency.predecessor_id]?.critical && computed.tasks[dependency.successor_id]?.critical;
                      const { path, head } = linkPathAt(dependency.type, from, to, LANE / 2);
                      const active = linkPop?.id === dependency.id || inFocus;
                      return (
                        <g key={dependency.id} className={(critical ? 'crit' : '') + (active ? ' active' : '') + (focusSet && !inFocus ? ' dim' : '')}>
                          <path d={path} />
                          <polygon points={head} />
                          <path
                            d={path}
                            className="hit"
                            data-link={dependency.id}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation();
                              setLinkPop({ id: dependency.id, x: event.clientX + 8, y: event.clientY + 8 });
                            }}
                          />
                        </g>
                      );
                    })}
                    {dragSource && dragging.drag && <path className="band" d={`M${dragging.drag.edge === 'start' ? dragSource.x1 : dragSource.x2} ${dragSource.y}L${dragging.drag.x} ${dragging.drag.y}`} />}
                  </svg>
                )}
                {dragSource &&
                  dragging.drag &&
                  (() => {
                    const { drag } = dragging;
                    const target = drag.target ? byId.get(drag.target) : undefined;
                    const type = target && drag.side ? LINK_TYPE[`${drag.edge}-${drag.side}`] : undefined;
                    const known = target && dependencies.some((dependency) => (dependency.predecessor_id === drag.id && dependency.successor_id === target.id) || (dependency.predecessor_id === target.id && dependency.successor_id === drag.id));
                    const valid = Boolean(target && type && !known && target.kind !== 'group');
                    return (
                      <div className={'tk-linktip' + (valid ? ' tk-linktip--ok' : '')} style={{ left: drag.x + 18, top: drag.y + 14 }} data-testid="link-tip">
                        <dl>
                          <dt>{t.board.linkFrom}</dt>
                          <dd>{byId.get(drag.id)?.name}</dd>
                          <dt>{t.board.linkTo}</dt>
                          <dd>{target?.name ?? '–'}</dd>
                        </dl>
                        {valid && type && <span className="tk-caption">{t.dependencies.typeNames[type]}</span>}
                        <i>
                          <Icon name={valid ? 'check' : 'x'} />
                          {valid ? t.board.linkValid : t.board.linkInvalid}
                        </i>
                      </div>
                    );
                  })()}
                {frame && <div className="tk-pb__frame" style={{ left: Math.min(frame.x0, frame.x1), top: Math.min(frame.y0, frame.y1), width: Math.abs(frame.x1 - frame.x0), height: Math.abs(frame.y1 - frame.y0) }} />}
                {tasks.length === 0 && (
                  <div className="tk-pb__empty">
                    <h2 className="tk-h">{t.plan.emptyTitle}</h2>
                    <p>{canEdit ? t.board.emptyText : t.schedule.emptyTextReader}</p>
                    {canEdit && (
                      <button className="tk-btn tk-btn--primary" onPointerDown={(event) => event.stopPropagation()} onClick={() => addRow(null, null)}>
                        <Icon name="plus" />
                        {t.board.addRow}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {weekly && (
                <div className="tk-pb__load" style={{ height: LOAD }} data-testid="load">
                  <svg width={width} height={LOAD} role="img" aria-label={t.board.loadPeak(weekly.peak)}>
                    {weekly.counts.map((count, week) => {
                      const x = week * 7 * dayWidth;
                      const bar = weekly.peak === 0 ? 0 : Math.round((count / weekly.peak) * (LOAD - 30));
                      return (
                        <g key={week}>
                          <title>{t.board.loadWeek(isoWeek(timeline.firstDay + week * 7), count, loadMode === 'workers')}</title>
                          <rect x={x + 1} y={LOAD - bar} width={Math.max(1, 7 * dayWidth - 2)} height={bar} className={count === weekly.peak && count > 0 ? 'peak' : undefined} />
                          {count > 0 && 7 * dayWidth >= 24 && (
                            <text x={x + (7 * dayWidth) / 2} y={LOAD - bar - 6} textAnchor="middle">
                              {count}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </div>
          </div>
        </div>
        {showPanel &&
          (panel === 'filter' ? (
            <FilterPanel data={data} trades={trades} filter={filter} onFilter={onFilter} colorMode={colorMode} onColorMode={setColorMode} arrows={arrows === 'on'} onArrows={(on) => setArrows(on ? 'on' : 'off')} onBaseline={onBaseline} change={change} onClose={() => setPanel(null)} />
          ) : (
            <EntryPanel
              data={data}
              trades={trades}
              task={panelTask}
              draft={draft}
              editing={editing}
              canEdit={canEdit || (!!panelTask && panelTask.kind !== 'group' && allows(data.access, panelTask.kind === 'milestone' ? 'milestones.edit' : 'tasks.edit', panelTask))}
              busy={busy}
              error={error}
              reportCount={panelTask ? (counts[panelTask.id] ?? 0) : 0}
              report={panelTask ? latest.get(panelTask.id) : undefined}
              highlight={panelTask !== null && focus === panelTask.id}
              onHighlight={(on) => setFocus(on && panelTask ? panelTask.id : null)}
              onCheck={(task, accept) =>
                change(async () => {
                  // Confirming is a report of its own, so the history shows who checked. Rejecting sets the work back a little and names rework.
                  await api('POST', `/tasks/${task.id}/reports`, accept ? { state: 'on_track', progress_percent: 100, text: t.board.checkAccepted } : { state: 'delay', reason: 'rework', progress_percent: task.kind === 'milestone' ? 0 : 90, text: t.board.checkRejected });
                  await client.invalidateQueries({ queryKey: ['reports', scheduleId] });
                })
              }
              patch={patch}
              change={change}
              link={link}
              changeLink={changeLink}
              unlink={unlink}
              onRemove={removeEntries}
              onSuggest={(task, suggestion) =>
                create(
                  [{ ref: 'next', parent: task.parent_id, kind: 'task', name: suggestion.name, duration_days: Math.max(1, suggestion.duration_days), is_waiting: suggestion.is_waiting, trade_id: suggestion.is_waiting ? null : suggestion.trade_id }],
                  [{ predecessor: task.id, successor: 'next', type: suggestion.link_type, lag_days: suggestion.lag_days }],
                  (ids) => {
                    setSelected(new Set([ids.next]));
                    setFlash(ids.next);
                  },
                )
              }
              onReports={() => setDialog('reports')}
              onSelect={(id) => {
                select([id], true);
                setFlash(id);
              }}
              onEdit={setEditing}
              onDraft={setDraft}
              onCreate={(entry) => {
                closePanel();
                create([{ ref: 'new', ...entry }], [], (ids) => setSelected(new Set([ids.new])));
              }}
              onClose={closePanel}
            />
          ))}
      </div>
      {selected.size > 1 && (
        <div className="tk-pb__selbar" role="toolbar" aria-label={t.board.selection(selected.size)} data-testid="selbar">
          <strong>{t.board.selection(selected.size)}</strong>
          <button
            className="tk-btn"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              const list = chosen.filter((task) => task.kind === 'task' && mayReport(data, task));
              setMenu({ x: box.left, y: box.top - 200, entries: [{ heading: t.board.reportAll }, ...[0, 25, 50, 75, 100].map((step) => ({ label: `${step} %`, onClick: () => change(async () => { for (const task of list) await api('PATCH', `/tasks/${task.id}/progress`, { progress_percent: step }); }) }))] });
            }}
          >
            <Icon name="flag" />
            {t.board.reportShort}
          </button>
          {canEdit && (
            <>
              <button
                className="tk-btn"
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  const list = chosen.filter((task) => task.kind !== 'group' && !task.is_waiting);
                  setMenu({ x: box.left, y: Math.max(8, box.top - 40 - trades.length * 32), entries: [{ heading: t.board.setTrade }, { label: t.schedule.noTrade, onClick: () => patchMany(list.map((task) => [task, { trade_id: null }])) }, ...trades.map((trade) => ({ label: trade.name, onClick: () => patchMany(list.map((task) => [task, { trade_id: trade.id }])) }))] });
                }}
              >
                <Icon name="edit" />
                {t.plan.trade}
              </button>
              <button className="tk-btn" title={t.board.k.copy} onClick={() => copy(false)}>
                <Icon name="copy" />
                {t.board.copy}
              </button>
              <button className="tk-btn" title={t.board.k.cut} onClick={() => copy(true)}>
                <Icon name="cut" />
                {t.board.cut}
              </button>
              <button
                className="tk-btn"
                disabled={chosen.filter((task) => task.kind === 'task').length < 2}
                data-testid="sel-sequence"
                onClick={() => {
                  setSeqTarget(null);
                  setDialog('sequences');
                }}
              >
                <Icon name="layers" />
                {t.board.makeSequence}
              </button>
              <button className="tk-textbtn" data-testid="sel-unlink" onClick={() => unlink(dependencies.filter((dependency) => selected.has(dependency.predecessor_id) || selected.has(dependency.successor_id)))}>
                {t.board.unlinkAll}
              </button>
              <button className="tk-textbtn tk-textbtn--danger" data-testid="sel-delete" onClick={() => removeEntries([...selected])}>
                {t.schedule.remove}
              </button>
            </>
          )}
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.deselect} title={t.board.deselect} onClick={() => setSelected(new Set())}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {menu && <Menu x={menu.x} y={menu.y} entries={menu.entries} onClose={() => setMenu(null)} />}
      {linkPop && popLink && (
        <Popover x={linkPop.x} y={linkPop.y} title={t.board.link} onClose={() => setLinkPop(null)}>
          <p className="tk-caption" style={{ margin: 0 }}>
            {t.dependencies.sentence(popLink.type, popLink.lag_days, byId.get(popLink.successor_id)?.name ?? '', byId.get(popLink.predecessor_id)?.name ?? '')}
          </p>
          <LinkEditor
            dependency={popLink}
            other={byId.get(popLink.successor_id)}
            label={`${byId.get(popLink.predecessor_id)?.name ?? ''} →`}
            canEdit={canEdit && !isLocal(popLink.id)}
            onChange={(changes) => changeLink(popLink, changes)}
            onRemove={() => {
              unlink([popLink]);
              setLinkPop(null);
            }}
          />
        </Popover>
      )}
      {tip &&
        !dragging.drag &&
        !menu &&
        (() => {
          const task = byId.get(tip.id);
          if (!task) return null;
          return <HoverCard task={task} trade={task.trade_id ? tradeOf.get(task.trade_id) : undefined} dates={computed.tasks[task.id]} done={progress[task.id] ?? 0} stand={standFor(task)} variance={baseline ? (baseline.tasks[task.id]?.finish_variance_days ?? null) : undefined} x={tip.x} top={tip.top} bottom={tip.bottom} />;
        })()}
      {rowDrop && rowDrop.width > 0 && <div className="tk-pb__dropline" style={{ left: rowDrop.left, width: rowDrop.width, top: rowDrop.y - 1 }} />}
      {legendAt && (
        <Popover x={legendAt.x} y={legendAt.y} title={t.board.legend} onClose={() => setLegendAt(null)}>
          <div className="tk-standlegend">
            {STANDS.map((stand) => (
              <div key={stand}>
                <i style={{ background: STAND_COLOR[stand] }} />
                <span>
                  <b>{t.board.stands[stand]}</b>
                  <span className="tk-caption">{t.board.standHints[stand]}</span>
                </span>
              </div>
            ))}
          </div>
          <span className="tk-overline">{t.board.legendColors}</span>
          <div className="tk-legend" style={{ flexDirection: 'column', gap: 'var(--space-2)' }}>
            {colorMode === 'trade' &&
              usedTrades.map((trade) => (
                <span key={trade.id}>
                  <i style={{ ['--c' as string]: `var(--trade-${trade.color})` }} />
                  {trade.name}
                </span>
              ))}
            {colorMode === 'variance' &&
              (
                [
                  ['later', 'var(--danger)'],
                  ['onPlan', 'var(--ok)'],
                  ['earlier', 'var(--info)'],
                  ['none', 'var(--ink-muted)'],
                ] as const
              ).map(([key, color]) => (
                <span key={key}>
                  <i style={{ ['--c' as string]: color }} />
                  {t.plan.variances[key]}
                </span>
              ))}
            <span>
              <i className="tk-task--wait" style={{ ['--c' as string]: 'var(--ink-muted)' }} />
              {t.plan.legendWaiting}
            </span>
            <span>
              <i style={{ ['--c' as string]: 'var(--critical)' }} />
              {t.gantt.legendCritical}
            </span>
            <span>
              <i className="tk-pb__period--pause" style={{ position: 'static' }} />
              {t.board.legendPause}
            </span>
            <span>
              <i className="tk-pb__period--info" style={{ position: 'static' }} />
              {t.board.legendInfo}
            </span>
            <span>
              <i className="tk-pb__period--work" style={{ position: 'static' }} />
              {t.board.legendWork}
            </span>
          </div>
        </Popover>
      )}
      {confirm && (
        <ConfirmDialog title={confirm.title} confirmLabel={confirm.label} onConfirm={confirm.run} onCancel={() => setConfirm(null)}>
          <p style={{ margin: 0 }}>{confirm.text}</p>
        </ConfirmDialog>
      )}
      {dialog === 'reports' && single && <ReportDialog scheduleId={scheduleId} task={single} canReport={mayReport(data, single)} canDelete={data.access.can_plan} userId={userId} onClose={() => setDialog(null)} />}
      {dialog === 'versions' && <VersionsDialog scheduleId={scheduleId} canEdit={canEdit} onClose={() => setDialog(null)} />}
      {dialog === 'sequences' && <SequencesDialog scheduleId={scheduleId} data={data} trades={trades} canPlan={data.access.can_plan} canEdit={canEdit} selection={chosen.filter((task) => task.kind === 'task').map((task) => task.id)} target={seqTarget} onClose={() => setDialog(null)} />}
      {dialog === 'keys' && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {dialog !== null && typeof dialog === 'object' && <ClosureDialog projectId={data.project.id} kind={dialog.closure} day={dialog.day} existing={closures} onClose={() => setDialog(null)} onSaved={onProjectChanged} />}
    </div>
  );
}
