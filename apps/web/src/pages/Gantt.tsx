import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDay, parseDay } from '@takto/scheduling';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { api, ApiError, type ScheduleData, type Task, type Trade } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { isoWeek, linkPath, nextWorkingDay, offRanges, timelineFor, workingDaysBetween, xOf, type Box } from '../lib/gantt';
import { buildRows, filterTasks, type TaskFilter } from '../lib/taskTree';
import { DependencyDialog } from './DependencyDialog';
import { BaselineBar, DeadlineBanner } from './ScheduleTools';

type Zoom = 'day' | 'week' | 'month';
const DAY_WIDTH: Record<Zoom, number> = { day: 28, week: 12, month: 4 };
/** Matches --row-h of the UI kit; set on the container so both always agree. */
const ROW = 36;
const HEAD = 44;
const MILESTONE = 9;

/** A pointer drag on a bar. `x`/`y`: pointer position inside the chart, for the rubber band of a link. */
interface Drag {
  id: string;
  mode: 'move' | 'resize' | 'link';
  originX: number;
  dx: number;
  x: number;
  y: number;
}

function todayDay(): number {
  const now = new Date();
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);
}

/**
 * Gantt chart of a schedule. All dates come from the engine on the server; dragging only sends
 * a new start date, duration or link and then reloads.
 */
export function Gantt({ scheduleId, canEdit, filter, baselineId, onBaseline }: { scheduleId: string; canEdit: boolean; filter: TaskFilter; baselineId: string | null; onBaseline: (id: string | null) => void }) {
  const client = useQueryClient();
  const key = ['schedule', scheduleId];
  const schedule = useQuery({
    queryKey: [...key, baselineId ?? ''],
    queryFn: () => api<ScheduleData>('GET', `/schedules/${scheduleId}${baselineId ? `?baseline=${baselineId}` : ''}`),
    // Keeps the plan on screen while another baseline loads.
    placeholderData: (previous) => previous,
  });
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades ?? [];
  const [zoom, setZoom] = useState<Zoom>('day');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lanes = useRef<HTMLDivElement>(null);

  const reload = () => client.invalidateQueries({ queryKey: key });
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => {
      await action();
      await reload();
    },
    onMutate: () => setError(null),
    onError: (e) => {
      setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      void reload();
    },
  });

  if (schedule.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (schedule.isError) return <ErrorMessage>{errorText(schedule.error instanceof ApiError ? schedule.error.code : 'unknown')}</ErrorMessage>;

  const { tasks, dependencies, computed, calendar, project, baseline, progress } = schedule.data;
  if (tasks.length === 0) {
    return (
      <div className="tk-card">
        <div className="tk-empty">
          <h2 className="tk-h">{t.schedule.emptyTitle}</h2>
          <p>{t.gantt.empty}</p>
        </div>
      </div>
    );
  }

  // A filter shows its matches even inside collapsed groups.
  const visible = filterTasks(tasks, computed.tasks, filter);
  const rows = buildRows(tasks, visible ? new Set() : collapsed, visible);
  const numbers = new Map(buildRows(tasks).map((row) => [row.task.id, row.number]));
  const rowOf = new Map(rows.map((row, index) => [row.task.id, index]));
  const tradeOf = new Map(trades.map((trade) => [trade.id, trade]));
  const dayWidth = DAY_WIDTH[zoom];
  const timeline = timelineFor(project.start_date, [...Object.values(computed.tasks), ...Object.values(baseline?.tasks ?? {})].flatMap((dates) => [dates?.early_start ?? null, dates?.early_finish ?? null]), dayWidth);
  const width = timeline.days * dayWidth;
  const height = rows.length * ROW;
  const linkingTask = tasks.find((task) => task.id === linking) ?? null;

  /** Where a row's bar sits, including what is being dragged right now. */
  function boxOf(task: Task): Box | null {
    const dates = computed.tasks[task.id];
    const row = rowOf.get(task.id);
    const start = dates?.early_start ? parseDay(dates.early_start) : null;
    const finish = dates?.early_finish ? parseDay(dates.early_finish) : null;
    if (row === undefined || start === null || finish === null) return null;
    const snapped = drag && drag.id === task.id && drag.mode !== 'link' ? Math.round(drag.dx / dayWidth) * dayWidth : 0;
    if (task.kind === 'milestone') {
      // Pushed by a predecessor, a milestone marks the end of its day; with its own date, the beginning.
      const pushed = task.start_date !== dates?.early_start && dependencies.some((dependency) => dependency.successor_id === task.id);
      const center = xOf(timeline, start + (pushed ? 1 : 0)) + snapped;
      return { x1: center - MILESTONE, x2: center + MILESTONE, row };
    }
    const x1 = xOf(timeline, start) + (drag?.mode === 'move' ? snapped : 0);
    const x2 = xOf(timeline, finish + 1) + snapped;
    return { x1, x2: Math.max(x2, x1 + dayWidth), row };
  }

  const boxes = new Map<string, Box>();
  for (const row of rows) {
    const box = boxOf(row.task);
    if (box) boxes.set(row.task.id, box);
  }

  function moveTo(task: Task, day: number) {
    run.mutate(() => api('PATCH', `/tasks/${task.id}`, { start_date: formatDay(day) }));
  }

  function resizeTo(task: Task, startDay: number, endDay: number) {
    const duration_days = workingDaysBetween(calendar, startDay, endDay);
    if (duration_days !== task.duration_days) run.mutate(() => api('PATCH', `/tasks/${task.id}`, { duration_days }));
  }

  function link(predecessor: string, successor: string) {
    run.mutate(() => api('POST', `/schedules/${scheduleId}/dependencies`, { predecessor_id: predecessor, successor_id: successor }));
  }

  function pointerDown(event: PointerEvent<HTMLElement>, task: Task, mode: Drag['mode']) {
    if (!canEdit || run.isPending || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(task.id);
    setDrag({ id: task.id, mode, originX: event.clientX, dx: 0, x: 0, y: 0 });
  }

  function pointerMove(event: PointerEvent<HTMLElement>) {
    if (!drag) return;
    const area = lanes.current?.getBoundingClientRect();
    setDrag({ ...drag, dx: event.clientX - drag.originX, x: event.clientX - (area?.left ?? 0), y: event.clientY - (area?.top ?? 0) });
  }

  function pointerUp(event: PointerEvent<HTMLElement>, task: Task) {
    if (!drag) return;
    const current = drag;
    setDrag(null);
    const dates = computed.tasks[task.id];
    const start = dates?.early_start ? parseDay(dates.early_start) : null;
    const finish = dates?.early_finish ? parseDay(dates.early_finish) : null;
    const delta = Math.round(current.dx / dayWidth);
    if (current.mode === 'link') {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-task]')?.dataset.task;
      if (target && target !== task.id) link(task.id, target);
    } else if (delta !== 0 && start !== null && finish !== null) {
      if (current.mode === 'move') moveTo(task, start + delta);
      else resizeTo(task, start, finish + delta);
    }
  }

  function keyDown(event: KeyboardEvent<HTMLElement>, task: Task) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (canEdit) setLinking(task.id);
      return;
    }
    if (!canEdit || run.isPending || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    const dates = computed.tasks[task.id];
    const start = dates?.early_start ? parseDay(dates.early_start) : null;
    if (start === null) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    if (event.shiftKey) {
      const duration_days = (task.duration_days ?? 1) + step;
      if (task.kind === 'task' && duration_days >= 1) run.mutate(() => api('PATCH', `/tasks/${task.id}`, { duration_days }));
    } else {
      moveTo(task, nextWorkingDay(calendar, start, step));
    }
  }

  function toggle(id: string) {
    setCollapsed((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  // Scale: months (or years) on top, days / calendar weeks / months below.
  const top: { x: number; label: string }[] = [];
  const bottom: { x: number; width: number; label: string }[] = [];
  for (let day = timeline.firstDay; day < timeline.firstDay + timeline.days; day++) {
    const date = new Date(day * 86_400_000);
    const first = day === timeline.firstDay;
    const monthStart = date.getUTCDate() === 1;
    const x = xOf(timeline, day);
    if (zoom === 'month') {
      if (first || (monthStart && date.getUTCMonth() === 0)) top.push({ x, label: String(date.getUTCFullYear()) });
      if (monthStart) bottom.push({ x, width: 31 * dayWidth, label: t.gantt.monthsShort[date.getUTCMonth()] });
    } else {
      // A label right before the next month's would overlap it.
      if (monthStart || (first && date.getUTCDate() < 22)) top.push({ x, label: `${t.gantt.months[date.getUTCMonth()]} ${date.getUTCFullYear()}` });
      if (zoom === 'day') bottom.push({ x, width: dayWidth, label: String(date.getUTCDate()) });
      else if (date.getUTCDay() === 1) bottom.push({ x, width: 7 * dayWidth, label: t.gantt.week(isoWeek(day)) });
    }
  }

  const today = todayDay();
  const usedTrades = trades.filter((trade) => tasks.some((task) => task.trade_id === trade.id));
  const dragSource = drag?.mode === 'link' ? boxes.get(drag.id) : undefined;

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-3)' }}>
      <div className="tk-row tk-row--between">
        <div className="tk-seg" role="group" aria-label={t.gantt.zoom}>
          {(['day', 'week', 'month'] as const).map((option) => (
            <button key={option} aria-pressed={zoom === option} onClick={() => setZoom(option)}>
              {t.gantt.zooms[option]}
            </button>
          ))}
        </div>
        {computed.project_finish && <span className="tk-badge tk-badge--brand">{t.schedule.projectFinish(formatDate(computed.project_finish))}</span>}
      </div>
      <BaselineBar schedule={schedule.data} onSelect={onBaseline} run={(action) => run.mutate(action)} />
      <ErrorMessage>{linking ? null : error}</ErrorMessage>
      <ErrorMessage>{computed.ok ? null : t.schedule.calcFailed}</ErrorMessage>
      <DeadlineBanner schedule={schedule.data} />
      {rows.length === 0 && <p className="tk-muted">{t.schedule.noMatch}</p>}
      <div className="tk-gantt" style={{ ['--row-h' as string]: `${ROW}px`, ['--day-w' as string]: `${dayWidth}px` }}>
        <div className="tk-gantt__list">
          <div className="tk-gantt__head tk-gantt__cols" style={{ gridTemplateColumns: '1fr', height: HEAD }}>
            <span className="tk-overline">{t.schedule.colName}</span>
          </div>
          {rows.map((row) => {
            const { task } = row;
            const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
            const isGroup = task.kind === 'group';
            return (
              <div
                key={task.id}
                className={'tk-gantt__row tk-gantt__cols' + (isGroup ? ' tk-gantt__row--group' : '')}
                style={{ gridTemplateColumns: '1fr', paddingLeft: `calc(var(--space-2) + ${row.depth} * var(--space-4))` }}
                aria-selected={selected === task.id}
                onClick={() => setSelected(task.id)}
              >
                <span className="tk-gantt__name" style={{ ['--c' as string]: trade ? `var(--trade-${trade.color})` : undefined }} title={task.name}>
                  {isGroup ? (
                    <button
                      className="tk-btn tk-btn--icon tk-btn--ghost"
                      style={{ height: 24, width: 24, flex: 'none' }}
                      aria-label={`${collapsed.has(task.id) ? t.schedule.expand : t.schedule.collapse}: ${row.number} ${task.name}`}
                      aria-expanded={!collapsed.has(task.id)}
                      onClick={() => toggle(task.id)}
                    >
                      <Icon name={collapsed.has(task.id) ? 'right' : 'down'} />
                    </button>
                  ) : null}
                  <span className="tk-mono tk-muted">{row.number}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{task.name}</span>
                </span>
              </div>
            );
          })}
        </div>
        <div className="tk-gantt__chart" style={{ overflowX: 'auto' }} data-testid="gantt-chart">
          <div style={{ width, position: 'relative' }}>
            <div className="tk-gantt__head tk-gantt__scale" style={{ height: HEAD }}>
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
            <div ref={lanes} style={{ position: 'relative', height }}>
              {dayWidth >= 8 &&
                offRanges(calendar, timeline).map((range) => (
                  <div
                    key={range.day}
                    className={'tk-gantt__off' + (range.holiday ? ' tk-gantt__off--holiday' : '')}
                    style={{ left: xOf(timeline, range.day), width: range.length * dayWidth }}
                  />
                ))}
              {rows.map((row) => (
                <div key={row.task.id} className="tk-gantt__lane" style={{ background: selected === row.task.id ? 'var(--brand-soft)' : undefined, opacity: selected === row.task.id ? 0.6 : undefined }} />
              ))}
              {today >= timeline.firstDay && today < timeline.firstDay + timeline.days && <div className="tk-gantt__today" style={{ left: xOf(timeline, today) }} />}
              <svg className="tk-gantt__links" width={width} height={height} aria-hidden="true">
                {dependencies.map((dependency) => {
                  const from = boxes.get(dependency.predecessor_id);
                  const to = boxes.get(dependency.successor_id);
                  if (!from || !to) return null;
                  const critical = computed.tasks[dependency.predecessor_id]?.critical && computed.tasks[dependency.successor_id]?.critical;
                  const { path, head } = linkPath(dependency.type, from, to, ROW);
                  return (
                    <g key={dependency.id}>
                      <path d={path} className={critical ? 'crit' : undefined} />
                      <polygon points={head} className={'head' + (critical ? ' crit' : '')} />
                    </g>
                  );
                })}
                {drag?.mode === 'link' && dragSource && <path d={`M${dragSource.x2} ${dragSource.row * ROW + ROW / 2}L${drag.x} ${drag.y}`} strokeDasharray="4 3" />}
              </svg>
              {baseline &&
                rows.map((row, index) => {
                  // The frozen dates as a thin bar below the current one.
                  const frozen = baseline.tasks[row.task.id];
                  const start = frozen?.early_start ? parseDay(frozen.early_start) : null;
                  const finish = frozen?.early_finish ? parseDay(frozen.early_finish) : null;
                  if (!frozen?.early_start || !frozen.early_finish || start === null || finish === null || row.task.kind === 'group') return null;
                  const left = xOf(timeline, start);
                  const label = t.baseline.barLabel(row.task.name, formatDate(frozen.early_start), formatDate(frozen.early_finish));
                  return (
                    <div
                      key={row.task.id}
                      className="tk-bar tk-bar--baseline"
                      data-baseline={row.task.id}
                      style={{ left, width: row.task.kind === 'milestone' ? 6 : Math.max(xOf(timeline, finish + 1) - left, 4), top: index * ROW + 30, marginLeft: row.task.kind === 'milestone' ? -3 : 0 }}
                      title={label}
                    />
                  );
                })}
              {rows.map((row) => {
                const { task } = row;
                const box = boxes.get(task.id);
                const dates = computed.tasks[task.id];
                if (!box || !dates?.early_start || !dates.early_finish) return null;
                const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
                const top = box.row * ROW;
                const color = trade ? `var(--trade-${trade.color})` : 'var(--ink-muted)';
                const editable = canEdit && task.kind !== 'group';
                const handlers = editable
                  ? {
                      onPointerMove: pointerMove,
                      onPointerUp: (event: PointerEvent<HTMLElement>) => pointerUp(event, task),
                      onPointerCancel: () => setDrag(null),
                    }
                  : {};
                const common = {
                  'data-task': task.kind === 'group' ? undefined : task.id,
                  tabIndex: 0,
                  role: 'button' as const,
                  onClick: () => setSelected(task.id),
                  onDoubleClick: () => editable && setLinking(task.id),
                  onKeyDown: (event: KeyboardEvent<HTMLElement>) => task.kind !== 'group' && keyDown(event, task),
                  ...handlers,
                };

                if (task.kind === 'milestone') {
                  const center = (box.x1 + box.x2) / 2;
                  const overrun = dates.deadline_overrun_days ?? 0;
                  const contractDay = overrun > 0 && task.start_date ? parseDay(task.start_date) : null;
                  return (
                    <div key={task.id}>
                      {contractDay !== null && task.start_date && (
                        <div
                          className="tk-gantt__deadline"
                          style={{ left: xOf(timeline, contractDay), top, width: Math.max(0, center - xOf(timeline, contractDay)) }}
                          title={t.deadline.marker(task.name, formatDate(task.start_date))}
                        />
                      )}
                      <div
                        {...common}
                        className={'tk-ms' + (task.is_contractual ? ' tk-ms--contract' : '') + (overrun > 0 ? ' tk-ms--late' : '') + (selected === task.id ? ' tk-bar--selected' : '')}
                        style={{ left: center, top: top + 9, cursor: editable ? 'grab' : undefined, touchAction: 'none', background: trade ? color : undefined }}
                        aria-label={t.gantt.milestoneLabel(task.name, formatDate(dates.early_start)) + (overrun > 0 ? ` · ${t.deadline.late(overrun)}` : '')}
                        title={t.gantt.milestoneLabel(task.name, formatDate(dates.early_start)) + (overrun > 0 ? ` · ${t.deadline.late(overrun)}` : '')}
                        onPointerDown={(event) => pointerDown(event, task, 'move')}
                      />
                      <span className="tk-ms__label" style={{ left: box.x2 + 8, top: top + 10 }}>
                        {task.name}
                        {overrun > 0 && <span style={{ color: 'var(--danger)' }}> · {t.deadline.late(overrun)}</span>}
                      </span>
                    </div>
                  );
                }

                const label = t.gantt.barLabel(task.name, formatDate(dates.early_start), formatDate(dates.early_finish));
                if (task.kind === 'group') {
                  return (
                    <div
                      key={task.id}
                      {...common}
                      className="tk-bar tk-bar--group"
                      style={{ left: box.x1, width: box.x2 - box.x1, top: top + 13 }}
                      aria-label={label}
                      title={label}
                    />
                  );
                }
                return (
                  <div
                    key={task.id}
                    {...common}
                    className={'tk-bar' + (dates.critical ? ' tk-bar--critical' : '') + (selected === task.id ? ' tk-bar--selected' : '')}
                    style={{ left: box.x1, width: box.x2 - box.x1, top: top + 7, ['--c' as string]: color, cursor: editable ? 'grab' : undefined, touchAction: 'none', overflow: 'visible' }}
                    aria-label={label}
                    title={label + (trade ? ` · ${trade.name}` : '') + ` · ${progress[task.id] ?? 0} %`}
                    onPointerDown={(event) => pointerDown(event, task, 'move')}
                  >
                    {(progress[task.id] ?? 0) > 0 && <i className="tk-bar__fill" style={{ width: `${progress[task.id]}%`, borderRadius: 'inherit', pointerEvents: 'none' }} />}
                    <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none' }}>{dayWidth >= 8 ? task.name : ''}</span>
                    {/* The handles capture the pointer; move and release bubble to the bar's handlers. */}
                    {editable && (
                      <>
                        <span
                          data-handle="resize"
                          style={{ position: 'absolute', top: 0, right: 0, width: 8, height: '100%', cursor: 'ew-resize' }}
                          onPointerDown={(event) => pointerDown(event, task, 'resize')}
                        />
                        <span
                          data-handle="link"
                          title={t.gantt.linkFrom(task.name)}
                          style={{
                            position: 'absolute',
                            top: 5,
                            right: -16,
                            width: 12,
                            height: 12,
                            borderRadius: '50%',
                            background: 'var(--surface)',
                            border: '2px solid var(--ink-muted)',
                            cursor: 'crosshair',
                            display: selected === task.id ? 'block' : 'none',
                          }}
                          onPointerDown={(event) => pointerDown(event, task, 'link')}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="tk-legend">
        {usedTrades.map((trade) => (
          <span key={trade.id}>
            <i style={{ ['--c' as string]: `var(--trade-${trade.color})` }} />
            {trade.name}
          </span>
        ))}
        {baseline && (
          <span>
            <i style={{ ['--c' as string]: 'var(--baseline)', height: 4 }} />
            {t.baseline.legend}
          </span>
        )}
        <span>
          <i style={{ ['--c' as string]: 'var(--critical)' }} />
          {t.gantt.legendCritical}
        </span>
        <span>
          <i style={{ ['--c' as string]: 'var(--surface-sunken)', border: '1px solid var(--line)' }} />
          {t.gantt.legendOff}
        </span>
        <span>
          <i style={{ ['--c' as string]: 'var(--warn-soft)', border: '1px solid var(--line)' }} />
          {t.gantt.legendHoliday}
        </span>
      </div>
      {canEdit && <p className="tk-caption" style={{ margin: 0 }}>{t.gantt.help}</p>}
      {linkingTask && (
        <DependencyDialog
          task={linkingTask}
          tasks={tasks}
          dependencies={dependencies}
          numbers={numbers}
          scheduleId={scheduleId}
          error={error}
          busy={run.isPending}
          run={(action) => run.mutate(action)}
          onClose={() => {
            setLinking(null);
            setError(null);
          }}
        />
      )}
    </div>
  );
}
