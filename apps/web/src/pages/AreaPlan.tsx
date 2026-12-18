import { formatDay, parseDay } from '@takto/scheduling';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Task } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { formatDate, t } from '../i18n/de';
import { buildAreas, cardStatus, weeklyLoad, type AreaRow, type CardStatus } from '../lib/areaPlan';
import { isoWeek, linkPathAt, nextWorkingDay, timelineFor, workingDaysBetween, xOf, type Anchor } from '../lib/gantt';
import { buildRows, filterTasks, type TaskFilter } from '../lib/taskTree';
import { DependencyDialog } from './DependencyDialog';
import { Backdrop, createTask, DAY_WIDTH, HEAD, isNarrow, TaskDialog, TimeScale, todayDay, UndoControls, useBarDrag, usePlan, usePlanScroll, useStored, ZoomControls, type Zoom } from './PlanShared';
import { ReportDialog, reportCounts, useReports } from './ReportDialog';
import { DeadlineBanner, mayReport } from './ScheduleTools';

const SIDE_WIDE = 240;
const SIDE_NARROW = 132;
/** Height of one line of cards inside a row, and the space above the first. */
const LANE = 38;
const PAD = 6;
/** Height of a card, and of the head line of a row: the bar over the whole area and the milestones. */
const CARD = 30;
const HEADLINE = 32;
/** A row is never lower than its two lines of text. */
const ROW_MIN = 52;
const LOAD = 96;

const COLOR_MODES = ['trade', 'status', 'variance'] as const;
type ColorMode = (typeof COLOR_MODES)[number];
const ON_OFF = ['on', 'off'] as const;
/** Areas that hold further areas stand out, the outermost most. */
function headClass(row: AreaRow, part: 'row' | 'lane'): string {
  return row.hasAreas ? ` tk-plan__${part}--head-${Math.min(row.depth, 2)}` : '';
}

const STATUS_COLOR: Record<CardStatus, string> = { done: 'var(--ok)', running: 'var(--info)', late: 'var(--danger)', open: 'var(--ink-muted)' };

/**
 * The plan by location: one row per area (a group such as a building section or a floor), the
 * tasks in it side by side on the time axis, coloured by trade, status or against the baseline.
 * Areas can be closed; an area that holds further areas shows a bar over its whole time. Arrows
 * follow the dependencies across rows. Dates come from the engine on the server; dragging only
 * sends a new start date, duration or link.
 */
export function AreaPlan({ scheduleId, canEdit, filter, userId, baselineId }: { scheduleId: string; canEdit: boolean; filter: TaskFilter; userId: string; baselineId: string | null }) {
  const { schedule, trades, error, setError, busy, change, patch, link, history, undo, redo } = usePlan(scheduleId, baselineId);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [colorMode, setColorMode] = useStored<ColorMode>('takto.plan.color', 'trade', COLOR_MODES);
  const [arrows, setArrows] = useStored('takto.plan.arrows', 'on', ON_OFF);
  const [load, setLoad] = useStored('takto.plan.load', 'off', ON_OFF);
  const reports = useReports(scheduleId).data ?? [];
  const [zoom, setZoom] = useState<Zoom>('day');
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'task' | 'links' | 'reports'>('task');
  const SIDE = isNarrow() ? SIDE_NARROW : SIDE_WIDE;
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const lanes = useRef<ReadonlyMap<string, number>>(new Map());
  // Where a double click would create an entry: the row, the day and the line under the pointer.
  // The entry the member asked to be shown (from the warning about a contractual date).
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    scroller.current?.querySelector(`[data-task="${flash}"]`)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    const timer = window.setTimeout(() => setFlash(null), 2500);
    return () => window.clearTimeout(timer);
  }, [flash]);
  const [spot, setSpot] = useState<{ row: string; day: number; lane: number } | null>(null);

  const data = schedule.data;
  const dayWidth = DAY_WIDTH[zoom];
  const timeline = data
    ? timelineFor(
        data.project.start_date,
        Object.values(data.computed.tasks).flatMap((dates) => [dates.early_start, dates.early_finish]),
        dayWidth,
      )
    : null;
  const scroll = usePlanScroll(scroller, timeline, SIDE, zoom, setZoom);
  const dragging = useBarDrag({
    // Not held back while a change is being saved: the next drag can begin at once.
    enabled: canEdit,
    dayWidth,
    area,
    onDrop: (task, mode, days, target) => {
      if (mode === 'link') {
        if (target) link(task.id, target);
        return;
      }
      const dates = data?.computed.tasks[task.id];
      if (!data || !dates?.early_start || !dates.early_finish) return;
      const start = parseDay(dates.early_start);
      const finish = parseDay(dates.early_finish);
      if (start === null || finish === null) return;
      if (mode === 'move') patch(task, { start_date: formatDay(start + days) });
      else if (mode === 'resize') {
        const duration_days = workingDaysBetween(data.calendar, start, finish + days);
        if (duration_days !== task.duration_days) patch(task, { duration_days });
      }
    },
  });

  if (schedule.isPending || !data || !timeline) return schedule.isError ? <ErrorMessage>{t.errors.unknown}</ErrorMessage> : <p className="tk-muted">{t.common.loading}</p>;

  const { tasks, computed, calendar, progress, baseline, dependencies } = data;
  const visible = filterTasks(tasks, computed.tasks, filter);
  const built = buildAreas(tasks, computed.tasks, visible, collapsed, lanes.current);
  // Without a filter the row "events" is always there: it is where a milestone without an area is added.
  const rows: AreaRow[] =
    canEdit && visible === null && built[0]?.kind !== 'events'
      ? [{ key: 'events', kind: 'events', id: null, group: null, depth: 0, number: '', hasAreas: false, collapsed: false, span: null, items: [], lanes: 1, marks: [] }, ...built]
      : built;
  // Remembered so that an entry stays on its line when something next to it moves.
  lanes.current = new Map([...lanes.current, ...rows.flatMap((row) => row.items.map((item) => [item.task.id, item.lane] as const))]);
  const today = todayDay();

  // Where every row and every card sits, so the arrows can run between rows.
  const layout = new Map<string, { top: number; height: number; cards: number; bar: boolean }>();
  const anchors = new Map<string, Anchor>();
  let total = 0;
  for (const row of rows) {
    const bar = row.span !== null && (row.hasAreas || row.collapsed);
    // The head line carries the bar over the whole area and the milestones.
    const head = bar || row.marks.length > 0;
    const cards = PAD + (head ? HEADLINE : 0);
    const height = Math.max(ROW_MIN, cards + (row.items.length > 0 || !head ? row.lanes * LANE : 0) + PAD);
    layout.set(row.key, { top: total, height, cards, bar });
    for (const item of row.marks) {
      const center = xOf(timeline, item.start) + dayWidth / 2 + dragging.shift(item.task.id, 'end');
      anchors.set(item.task.id, { x1: center - 12, x2: center + 12, y: total + PAD + HEADLINE / 2 });
    }
    for (const item of row.items) {
      const x1 = xOf(timeline, item.start) + dragging.shift(item.task.id, 'start');
      anchors.set(item.task.id, { x1, x2: Math.max(xOf(timeline, item.finish + 1) + dragging.shift(item.task.id, 'end'), x1 + dayWidth), y: total + cards + item.lane * LANE + CARD / 2 });
    }
    total += height;
  }
  const source = dragging.drag?.mode === 'link' ? anchors.get(dragging.drag.id) : undefined;

  /** The colour of a card in the chosen colouring; `plain`: one of the status colours, with their text colour. */
  const paint = (task: Task, start: number, finish: number): { color: string; plain: boolean } => {
    // A waiting time has no progress to report, so it is never behind.
    if (colorMode === 'status' && task.is_waiting) return { color: 'var(--ink-muted)', plain: true };
    if (colorMode === 'status') return { color: STATUS_COLOR[cardStatus(progress[task.id] ?? 0, start, finish, today)], plain: true };
    if (colorMode === 'variance') {
      const days = baseline?.tasks[task.id]?.finish_variance_days;
      return { color: days === null || days === undefined ? 'var(--ink-muted)' : days > 0 ? 'var(--danger)' : days === 0 ? 'var(--ok)' : 'var(--info)', plain: true };
    }
    const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
    return { color: trade ? `var(--trade-${trade.color})` : 'var(--ink-muted)', plain: false };
  };

  const weeks = Math.floor(timeline.days / 7);
  const weekly =
    load === 'on'
      ? weeklyLoad(
          tasks
            .filter((task) => task.kind === 'task' && !task.is_waiting && (visible === null || visible.has(task.id)))
            .flatMap((task) => {
              const start = parseDay(computed.tasks[task.id]?.early_start ?? '');
              const finish = parseDay(computed.tasks[task.id]?.early_finish ?? '');
              return start === null || finish === null ? [] : [{ start, finish }];
            }),
          timeline.firstDay,
          weeks,
        )
      : null;
  const tradeOf = new Map(trades.map((trade) => [trade.id, trade]));
  const counts = reportCounts(reports);
  const disrupted = new Set<string>();
  // Reports come newest first: an entry counts as disrupted while its latest report names a reason.
  for (const report of [...reports].reverse()) {
    if (report.reason) disrupted.add(report.task_id);
    else disrupted.delete(report.task_id);
  }
  const openTask = tasks.find((task) => task.id === open) ?? null;
  const numbers = new Map(buildRows(tasks).map((row) => [row.task.id, row.number]));
  const width = timeline.days * dayWidth;

  function show(id: string) {
    setError(null);
    setDialog('task');
    setOpen(id);
  }

  function add(kind: 'task' | 'group' | 'milestone', parentId: string | null, startDay?: number) {
    change(async () => {
      const id = await createTask(scheduleId, kind, parentId, {
        name: kind === 'group' ? t.plan.newArea : undefined,
        start_date: startDay === undefined ? undefined : formatDay(startDay),
      });
      show(id);
    });
  }

  function keyDown(event: KeyboardEvent<HTMLElement>, task: Task) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      show(task.id);
      return;
    }
    const start = parseDay(computed.tasks[task.id]?.early_start ?? '');
    if (!canEdit || start === null || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    if (event.shiftKey) {
      const duration_days = (task.duration_days ?? 1) + step;
      if (task.kind === 'task' && duration_days >= 1) patch(task, { duration_days });
    } else {
      patch(task, { start_date: formatDay(nextWorkingDay(calendar, start, step)) });
    }
  }

  const addButtons = canEdit && (
    <div className="tk-row">
      <button className="tk-btn tk-btn--primary" disabled={busy} onClick={() => add('group', null)}>
        <Icon name="plus" />
        {t.plan.addArea}
      </button>
      <button className="tk-btn" disabled={busy} onClick={() => add('task', null)}>
        <Icon name="plus" />
        {t.schedule.addTask}
      </button>
    </div>
  );

  const dialogs = openTask && (
    <>
      {dialog === 'task' && (
        <TaskDialog
          data={data}
          task={openTask}
          trades={trades}
          canEdit={canEdit}
          busy={busy}
          error={error}
          reportCount={counts[openTask.id] ?? 0}
          change={change}
          patch={patch}
          onLinks={() => setDialog('links')}
          onReports={() => setDialog('reports')}
          onClose={() => setOpen(null)}
        />
      )}
      {dialog === 'links' && (
        <DependencyDialog task={openTask} tasks={tasks} dependencies={data.dependencies} numbers={numbers} scheduleId={scheduleId} error={error} busy={busy} run={change} onClose={() => setDialog('task')} />
      )}
      {dialog === 'reports' && <ReportDialog scheduleId={scheduleId} task={openTask} canReport={mayReport(data, openTask)} canDelete={data.access.can_plan} userId={userId} onClose={() => setDialog('task')} />}
    </>
  );

  if (tasks.length === 0) {
    return (
      <div className="tk-card">
        <ErrorMessage>{error}</ErrorMessage>
        <div className="tk-empty">
          <h2 className="tk-h">{t.plan.emptyTitle}</h2>
          <p>{canEdit ? t.plan.emptyText : t.schedule.emptyTextReader}</p>
          {addButtons}
        </div>
      </div>
    );
  }

  const usedTrades = trades.filter((trade) => tasks.some((task) => task.trade_id === trade.id));

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-3)' }}>
      <div className="tk-row tk-row--between">
        <div className="tk-row">
          {addButtons}
          {canEdit && <UndoControls history={history} busy={busy} onUndo={undo} onRedo={redo} />}
          <ZoomControls zoom={zoom} onZoom={setZoom} onToday={scroll.toToday} />
        </div>
        {computed.project_finish && <span className="tk-badge tk-badge--brand">{t.schedule.projectFinish(formatDate(computed.project_finish))}</span>}
      </div>
      <div className="tk-row">
        <span className="tk-caption">{t.plan.colorBy}</span>
        <div className="tk-seg" role="group" aria-label={t.plan.colorBy}>
          {COLOR_MODES.map((mode) => (
            <button key={mode} aria-pressed={colorMode === mode} onClick={() => setColorMode(mode)}>
              {t.plan.colorModes[mode]}
            </button>
          ))}
        </div>
        <label className="tk-check" title={t.plan.arrowsHint}>
          <input type="checkbox" checked={arrows === 'on'} onChange={(event) => setArrows(event.target.checked ? 'on' : 'off')} />
          {t.plan.arrows}
        </label>
        <label className="tk-check" title={t.plan.loadHint}>
          <input type="checkbox" checked={load === 'on'} onChange={(event) => setLoad(event.target.checked ? 'on' : 'off')} />
          {t.plan.load}
        </label>
      </div>
      {colorMode === 'variance' && !baseline && <p className="tk-muted" style={{ margin: 0 }}>{t.plan.noBaseline}</p>}
      <ErrorMessage>{open ? null : error}</ErrorMessage>
      <ErrorMessage>{computed.ok ? null : t.schedule.calcFailed}</ErrorMessage>
      <DeadlineBanner
        schedule={data}
        onShow={(task) => {
          // Open every area above it, so the entry is on screen.
          const above = new Set<string>();
          for (let parent = task.parent_id; parent; parent = tasks.find((other) => other.id === parent)?.parent_id ?? null) above.add(parent);
          setCollapsed((old) => new Set([...old].filter((id) => !above.has(id))));
          setFlash(task.id);
        }}
      />
      {rows.length === 0 && <p className="tk-muted">{t.schedule.noMatch}</p>}
      <div ref={scroller} className={'tk-plan' + (scroll.panning ? ' tk-plan--pan' : '')} style={{ ['--day-w' as string]: `${dayWidth}px` }} data-testid="area-plan">
        <div className="tk-plan__inner">
          <div className="tk-plan__side" style={{ width: SIDE }}>
            <div className="tk-plan__head" style={{ height: HEAD }}>
              <span className="tk-overline">{t.plan.area}</span>
            </div>
            {rows.map((row) => {
              const place = layout.get(row.key);
              const group = row.group;
              return (
                <div
                  key={row.key}
                  className={'tk-plan__row' + (group ? ' tk-plan__row--group' : '') + headClass(row, 'row')}
                  style={{ height: place?.height, gridTemplateColumns: 'auto minmax(0, 1fr) auto', gap: 'var(--space-1)', paddingLeft: `calc(var(--space-2) + ${row.depth} * var(--space-3))` }}
                >
                  {group ? (
                    <button
                      className="tk-btn tk-btn--icon tk-btn--ghost"
                      aria-label={`${row.collapsed ? t.schedule.expand : t.schedule.collapse}: ${group.name}`}
                      aria-expanded={!row.collapsed}
                      // A filter opens every area, so there is nothing to close.
                      disabled={visible !== null}
                      onClick={() => setCollapsed((old) => (old.has(group.id) ? new Set([...old].filter((id) => id !== group.id)) : new Set([...old, group.id])))}
                    >
                      <Icon name={row.collapsed ? 'right' : 'down'} />
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="tk-plan__area">
                    {group ? (
                      <button
                        className="tk-btn tk-btn--ghost"
                        style={{ justifyContent: 'flex-start', padding: '0 var(--space-1)', minWidth: 0, maxWidth: '100%', height: 24, minHeight: 0 }}
                        title={t.plan.edit(group.name)}
                        aria-label={t.plan.edit(group.name)}
                        onClick={() => show(group.id)}
                      >
                        <strong>{group.name}</strong>
                      </button>
                    ) : (
                      <strong className={row.kind === 'events' ? undefined : 'tk-muted'} style={{ padding: '0 var(--space-1)' }}>
                        {row.kind === 'events' ? t.plan.events : t.plan.noArea}
                      </strong>
                    )}
                    <span className="tk-caption" style={{ padding: '0 var(--space-1)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {place?.bar && row.span ? t.plan.span(formatDate(formatDay(row.span.start)), formatDate(formatDay(row.span.finish))) : row.kind === 'events' ? t.plan.eventCount(row.marks.length) : t.plan.count(row.items.length)}
                      {group && row.span ? ` · ${progress[group.id] ?? 0} %` : ''}
                    </span>
                  </div>
                  {canEdit &&
                    (row.kind === 'events' ? (
                      <button className="tk-btn tk-btn--icon tk-btn--ghost" disabled={busy} aria-label={t.plan.addEvent} title={t.plan.addEvent} onClick={() => add('milestone', null)}>
                        <Icon name="plus" />
                      </button>
                    ) : (
                      <button className="tk-btn tk-btn--icon tk-btn--ghost" disabled={busy} aria-label={t.plan.addIn(group?.name ?? t.plan.noArea)} title={t.plan.addIn(group?.name ?? t.plan.noArea)} onClick={() => add('task', row.id)}>
                        <Icon name="plus" />
                      </button>
                    ))}
                </div>
              );
            })}
            {weekly && (
              <div className="tk-plan__load tk-plan__load--side" style={{ height: LOAD }}>
                <strong>{t.plan.loadTitle}</strong>
                <span className="tk-caption" data-testid="load-peak">
                  {t.plan.loadPeak(weekly.peak)}
                </span>
              </div>
            )}
          </div>
          <div className="tk-plan__main" style={{ width }} {...scroll.panHandlers}>
            <TimeScale timeline={timeline} zoom={zoom} />
            <div ref={area} style={{ position: 'relative' }}>
              <Backdrop calendar={calendar} timeline={timeline} />
              {(arrows === 'on' || source) && (
                <svg className="tk-gantt__links" width={width} height={total} aria-hidden="true" data-testid="area-links">
                  {arrows === 'on' &&
                    dependencies.map((dependency) => {
                      const from = anchors.get(dependency.predecessor_id);
                      const to = anchors.get(dependency.successor_id);
                      if (!from || !to) return null;
                      // Cards that follow each other directly on one line need no arrow.
                      if (dependency.type === 'FS' && from.y === to.y && to.x1 >= from.x2 && to.x1 - from.x2 < 20) return null;
                      const critical = computed.tasks[dependency.predecessor_id]?.critical && computed.tasks[dependency.successor_id]?.critical;
                      const { path, head } = linkPathAt(dependency.type, from, to, LANE / 2);
                      return (
                        <g key={dependency.id}>
                          <path d={path} className={critical ? 'crit' : undefined} />
                          <polygon points={head} className={'head' + (critical ? ' crit' : '')} />
                        </g>
                      );
                    })}
                  {source && dragging.drag && <path d={`M${source.x2} ${source.y}L${dragging.drag.x} ${dragging.drag.y}`} strokeDasharray="4 3" />}
                </svg>
              )}
              {rows.map((row) => {
                const place = layout.get(row.key);
                const cards = place?.cards ?? PAD;
                return (
                  <div
                    key={row.key}
                    className={'tk-plan__lane' + headClass(row, 'lane')}
                    data-area={row.key}
                    style={{ height: place?.height }}
                    onPointerMove={(event) => {
                      // Only over free space, and not while something is dragged or the view is moved.
                      const day = event.target === event.currentTarget && canEdit && row.kind !== 'events' && !row.collapsed && !dragging.drag && !scroll.panning && event.pointerType !== 'touch' ? scroll.dayAt(event.clientX) : null;
                      if (day === null) {
                        if (spot) setSpot(null);
                        return;
                      }
                      const y = event.clientY - event.currentTarget.getBoundingClientRect().top - cards;
                      const lane = Math.max(0, Math.min(row.lanes - 1, Math.floor(y / LANE)));
                      const key = row.key;
                      if (!spot || spot.row !== key || spot.day !== day || spot.lane !== lane) setSpot({ row: key, day, lane });
                    }}
                    onPointerLeave={() => spot && setSpot(null)}
                    onDoubleClick={(event) => {
                      const day = scroll.dayAt(event.clientX);
                      if (canEdit && !busy && row.kind !== 'events' && !row.collapsed && event.target === event.currentTarget && day !== null) add('task', row.id, day);
                    }}
                  >
                    {spot && spot.row === (row.key) && (
                      <div className="tk-plan__spot" data-testid="spot" style={{ left: xOf(timeline, spot.day), width: Math.max(dayWidth, 26), top: cards + spot.lane * LANE }} title={t.plan.spotHint}>
                        <Icon name="plus" />
                      </div>
                    )}
                    {place?.bar && row.span && (
                      <div className="tk-plan__sum" data-sum={row.id} style={{ left: xOf(timeline, row.span.start), width: xOf(timeline, row.span.finish + 1) - xOf(timeline, row.span.start), top: PAD + HEADLINE / 2 - 3 }} />
                    )}
                    {[...row.marks, ...row.items].map((item) => {
                      const { task } = item;
                      const dates = computed.tasks[task.id];
                      const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
                      const top = task.kind === 'milestone' ? PAD + 1 : cards + item.lane * LANE;
                      const count = counts[task.id] ?? 0;
                      const isTarget = dragging.drag?.mode === 'link' && dragging.drag.target === task.id;
                      const common = {
                        'data-task': task.id,
                        tabIndex: 0,
                        role: 'button' as const,
                        onKeyDown: (event: KeyboardEvent<HTMLElement>) => keyDown(event, task),
                        onPointerDown: (event: React.PointerEvent<HTMLElement>) => dragging.begin(event, task, 'move'),
                        ...dragging.handlers(task),
                        // A press that moved was a drag; only a plain click opens the entry.
                        onClick: () => dragging.wasClick() && show(task.id),
                      };
                      const flag = count > 0 && (
                        <i className={'tk-bar__flag' + (disrupted.has(task.id) ? ' tk-bar__flag--warn' : '')} title={disrupted.has(task.id) ? t.plan.disrupted : t.plan.reportsRead(count)}>
                          {disrupted.has(task.id) ? '!' : count}
                        </i>
                      );
                      if (task.kind === 'milestone') {
                        const overrun = dates?.deadline_overrun_days ?? 0;
                        const center = xOf(timeline, item.start) + dayWidth / 2 + dragging.shift(task.id, 'end');
                        const date = formatDate(dates?.early_start ?? '');
                        const label = t.gantt.milestoneLabel(task.name, date) + (task.is_contractual ? ` · ${t.plan.fixed}` : '') + (overrun > 0 ? ` · ${t.deadline.late(overrun)}` : '');
                        return (
                          <div key={task.id}>
                            <div
                              {...common}
                              className={'tk-ms' + (task.is_contractual ? ' tk-ms--contract' : '') + (overrun > 0 ? ' tk-ms--late' : '') + (isTarget || flash === task.id ? ' tk-bar--target' : '')}
                              style={{ left: center, top: top + 6, cursor: canEdit ? 'grab' : 'pointer', touchAction: 'none', background: trade ? `var(--trade-${trade.color})` : undefined }}
                              aria-label={label}
                              title={label}
                            />
                            <span className={'tk-ms__label tk-ms__tag' + (overrun > 0 ? ' tk-ms__tag--late' : '')} style={{ left: center + 15, top: top + 4, pointerEvents: 'none' }}>
                              {task.is_contractual && <Icon name="lock" />}
                              {date.slice(0, 6)} {task.name}
                              {overrun > 0 && <span style={{ color: 'var(--danger)' }}> · {t.deadline.late(overrun)}</span>}
                            </span>
                          </div>
                        );
                      }
                      const box = anchors.get(task.id);
                      const left = box?.x1 ?? 0;
                      const done = progress[task.id] ?? 0;
                      const { color, plain } = paint(task, item.start, item.finish);
                      const label = t.gantt.barLabel(task.name, formatDate(dates?.early_start ?? ''), formatDate(dates?.early_finish ?? ''));
                      const detail = task.is_waiting ? t.plan.legendWaiting : colorMode === 'status' ? t.plan.statuses[cardStatus(done, item.start, item.finish, today)] : trade?.name;
                      return (
                        <div
                          key={task.id}
                          {...common}
                          className={'tk-bar tk-bar--card tk-bar--over' + (task.is_waiting ? ' tk-bar--wait' : '') + (plain ? ' tk-bar--status' : '') + (dates?.critical ? ' tk-bar--critical' : '') + (isTarget || flash === task.id ? ' tk-bar--target' : '')}
                          style={{ left, width: (box?.x2 ?? left) - left, top, ['--c' as string]: color, cursor: canEdit ? 'grab' : 'pointer', touchAction: 'none' }}
                          aria-label={label}
                          title={label + (detail ? ` · ${detail}` : '') + ` · ${done} %`}
                        >
                          {done > 0 && <i className="tk-bar__fill" style={{ width: `${done}%`, borderRadius: 'inherit', pointerEvents: 'none' }} />}
                          <span className="tk-bar__text">{task.name}</span>
                          {flag}
                          {/* The handles capture the pointer; move and release bubble to the card's handlers. */}
                          {canEdit && (
                            <>
                              <span className="tk-bar__grip" data-handle="resize" title={t.plan.gripHint} onPointerDown={(event) => dragging.begin(event, task, 'resize')} />
                              <span className="tk-bar__link" data-handle="link" title={t.gantt.linkFrom(task.name)} onPointerDown={(event) => dragging.begin(event, task, 'link')} />
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {weekly && (
              <div className="tk-plan__load" style={{ height: LOAD }} data-testid="load">
                <svg width={width} height={LOAD} role="img" aria-label={`${t.plan.loadTitle}, ${t.plan.loadPeak(weekly.peak)}`}>
                  {weekly.counts.map((count, week) => {
                    const x = week * 7 * dayWidth;
                    const bar = weekly.peak === 0 ? 0 : Math.round((count / weekly.peak) * (LOAD - 30));
                    return (
                      <g key={week}>
                        <title>{t.plan.loadWeek(isoWeek(timeline.firstDay + week * 7), count)}</title>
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
      <div className="tk-legend">
        {colorMode === 'trade' &&
          usedTrades.map((trade) => (
            <span key={trade.id}>
              <i style={{ ['--c' as string]: `var(--trade-${trade.color})` }} />
              {trade.name}
            </span>
          ))}
        {colorMode === 'status' &&
          (['done', 'running', 'late', 'open'] as const).map((status) => (
            <span key={status}>
              <i style={{ ['--c' as string]: STATUS_COLOR[status] }} />
              {t.plan.statuses[status]}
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
        {tasks.some((task) => task.is_waiting) && (
          <span>
            <i className="tk-bar--wait" style={{ ['--c' as string]: 'var(--ink-muted)' }} />
            {t.plan.legendWaiting}
          </span>
        )}
        <span>
          <i style={{ ['--c' as string]: 'var(--critical)' }} />
          {t.gantt.legendCritical}
        </span>
        <span>
          <i style={{ ['--c' as string]: 'var(--warn-soft)', border: '1px solid var(--line)' }} />
          {t.gantt.legendHoliday}
        </span>
      </div>
      {canEdit && (
        <p className="tk-caption" style={{ margin: 0 }}>
          {t.plan.help}
        </p>
      )}
      {dialogs}
    </div>
  );
}
