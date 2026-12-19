import { formatDay, parseDay } from '@takto/scheduling';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Task, TaskKind } from '../api';
import { CommitInput } from '../components/CommitInput';
import { ErrorMessage, Icon } from '../components/ui';
import { formatDate, t } from '../i18n/de';
import { linkPath, nextWorkingDay, timelineFor, workingDaysBetween, xOf, type Box } from '../lib/gantt';
import { buildRows, filterTasks, type TaskFilter } from '../lib/taskTree';
import { DependencyDialog } from './DependencyDialog';
import { Backdrop, createTask, DAY_WIDTH, HEAD, isNarrow, TaskDialog, TimeScale, UndoControls, useBarDrag, usePlan, usePlanScroll, ZoomControls, type Zoom } from './PlanShared';
import { ReportDialog, reportCounts, useReports } from './ReportDialog';
import { BaselineBar, DeadlineBanner, mayReport } from './ScheduleTools';

/** Matches --row-h, set on the container so rows and bars always agree. */
const ROW = 40;
const SIDE_WIDE = 480;
const COLUMNS_WIDE = 'minmax(0, 1fr) 56px 78px 78px 32px';
/** On a phone the list shows the name only; the rest is in the entry's dialog. */
const SIDE_NARROW = 150;
const COLUMNS_NARROW = 'minmax(0, 1fr) 28px';
const MILESTONE = 9;
/** Rough width of one letter of a bar's label, to decide whether the name fits inside. */
const LETTER = 6.4;

/**
 * Gantt chart of a schedule: the list of entries with their dates on the left, one bar per row
 * on the right. All dates come from the engine on the server; dragging only sends a new start
 * date, duration or link and then reloads.
 */
export function Gantt({ scheduleId, canEdit, filter, baselineId, onBaseline, userId }: { scheduleId: string; canEdit: boolean; filter: TaskFilter; baselineId: string | null; onBaseline: (id: string | null) => void; userId: string }) {
  const { schedule, trades, error, setError, busy, change, patch, link, history, undo, redo } = usePlan(scheduleId, baselineId);
  const reports = useReports(scheduleId).data ?? [];
  const [zoom, setZoom] = useState<Zoom>('day');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'task' | 'links' | 'reports'>('task');
  const narrow = isNarrow();
  const SIDE = narrow ? SIDE_NARROW : SIDE_WIDE;
  const COLUMNS = narrow ? COLUMNS_NARROW : COLUMNS_WIDE;
  const scroller = useRef<HTMLDivElement>(null);
  // The entry the member asked to be shown (from the warning about a contractual date).
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    scroller.current?.querySelector(`[data-task="${flash}"]`)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    const timer = window.setTimeout(() => setFlash(null), 2500);
    return () => window.clearTimeout(timer);
  }, [flash]);
  const area = useRef<HTMLDivElement>(null);

  const data = schedule.data;
  const dayWidth = DAY_WIDTH[zoom];
  const timeline = data
    ? timelineFor(
        data.project.start_date,
        [...Object.values(data.computed.tasks), ...Object.values(data.baseline?.tasks ?? {})].flatMap((dates) => [dates?.early_start ?? null, dates?.early_finish ?? null]),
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
      const dates = data?.computed.tasks[task.id];
      const start = parseDay(dates?.early_start ?? '');
      const finish = parseDay(dates?.early_finish ?? '');
      if (!data) return;
      if (mode === 'link') {
        if (target) link(task.id, target);
      } else if (start !== null && finish !== null) {
        if (mode === 'move') patch(task, { start_date: formatDay(start + days) });
        else {
          const duration_days = workingDaysBetween(data.calendar, start, finish + days);
          if (duration_days !== task.duration_days) patch(task, { duration_days });
        }
      }
    },
  });

  if (schedule.isPending || !data || !timeline) return schedule.isError ? <ErrorMessage>{t.errors.unknown}</ErrorMessage> : <p className="tk-muted">{t.common.loading}</p>;

  const { tasks, dependencies, computed, calendar, baseline, progress } = data;
  // A filter shows its matches even inside collapsed groups.
  const visible = filterTasks(tasks, computed.tasks, filter);
  const rows = buildRows(tasks, visible ? new Set() : collapsed, visible);
  const numbers = new Map(buildRows(tasks).map((row) => [row.task.id, row.number]));
  const rowOf = new Map(rows.map((row, index) => [row.task.id, index]));
  const tradeOf = new Map(trades.map((trade) => [trade.id, trade]));
  const counts = reportCounts(reports);
  const width = timeline.days * dayWidth;
  const height = rows.length * ROW;
  const openTask = tasks.find((task) => task.id === open) ?? null;
  const selectedTask = tasks.find((task) => task.id === selected) ?? null;
  // New entries go into the selected group, or next to the selected entry, or to the top level.
  const insertParent = selectedTask ? (selectedTask.kind === 'group' ? selectedTask.id : selectedTask.parent_id) : null;
  const insertGroup = tasks.find((task) => task.id === insertParent) ?? null;

  function show(id: string, which: 'task' | 'links' | 'reports' = 'task') {
    setError(null);
    setDialog(which);
    setOpen(id);
  }

  function add(kind: TaskKind) {
    change(async () => {
      const id = await createTask(scheduleId, kind, insertParent);
      if (insertParent) setCollapsed((old) => new Set([...old].filter((other) => other !== insertParent)));
      setSelected(id);
      show(id);
    });
  }

  const update = (task: Task, changes: Partial<Pick<Task, 'name' | 'duration_days'>>) => patch(task, changes);

  /** Where a row's bar sits, including what is being dragged right now. */
  function boxOf(task: Task): Box | null {
    const dates = computed.tasks[task.id];
    const row = rowOf.get(task.id);
    const start = parseDay(dates?.early_start ?? '');
    const finish = parseDay(dates?.early_finish ?? '');
    if (row === undefined || start === null || finish === null) return null;
    if (task.kind === 'milestone') {
      // Pushed by a predecessor, a milestone marks the end of its day; with its own date, the beginning.
      const pushed = task.start_date !== dates?.early_start && dependencies.some((dependency) => dependency.successor_id === task.id);
      const center = xOf(timeline as NonNullable<typeof timeline>, start + (pushed ? 1 : 0)) + dragging.shift(task.id, 'end');
      return { x1: center - MILESTONE, x2: center + MILESTONE, row };
    }
    const x1 = xOf(timeline as NonNullable<typeof timeline>, start) + dragging.shift(task.id, 'start');
    const x2 = xOf(timeline as NonNullable<typeof timeline>, finish + 1) + dragging.shift(task.id, 'end');
    return { x1, x2: Math.max(x2, x1 + dayWidth), row };
  }

  const boxes = new Map<string, Box>();
  for (const row of rows) {
    const box = boxOf(row.task);
    if (box) boxes.set(row.task.id, box);
  }

  function keyDown(event: KeyboardEvent<HTMLElement>, task: Task) {
    if (event.key === 'Enter') {
      event.preventDefault();
      show(task.id);
      return;
    }
    const start = parseDay(computed.tasks[task.id]?.early_start ?? '');
    if (!canEdit || task.kind === 'group' || start === null || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    if (event.shiftKey) {
      const duration_days = (task.duration_days ?? 1) + step;
      if (task.kind === 'task' && duration_days >= 1) update(task, { duration_days });
    } else {
      patch(task, { start_date: formatDay(nextWorkingDay(calendar, start, step)) });
    }
  }

  function toggle(id: string) {
    setCollapsed((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const addButtons = canEdit && (
    <div className="tk-row">
      <button className="tk-btn tk-btn--primary" disabled={busy} onClick={() => add('task')}>
        <Icon name="plus" />
        {t.schedule.addTask}
      </button>
      <button className="tk-btn" disabled={busy} onClick={() => add('group')}>
        <Icon name="folder" />
        {t.schedule.addGroup}
      </button>
      <button className="tk-btn" disabled={busy} onClick={() => add('milestone')}>
        <Icon name="diamond" />
        {t.schedule.addMilestone}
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
        <DependencyDialog task={openTask} tasks={tasks} dependencies={dependencies} numbers={numbers} scheduleId={scheduleId} error={error} busy={busy} run={change} onClose={() => setDialog('task')} />
      )}
      {dialog === 'reports' && <ReportDialog scheduleId={scheduleId} task={openTask} canReport={mayReport(data, openTask)} canDelete={data.access.can_plan} userId={userId} onClose={() => setDialog('task')} />}
    </>
  );

  if (tasks.length === 0) {
    return (
      <div className="tk-card">
        <ErrorMessage>{error}</ErrorMessage>
        <div className="tk-empty">
          <h2 className="tk-h">{t.schedule.emptyTitle}</h2>
          <p>{canEdit ? t.schedule.emptyText : t.schedule.emptyTextReader}</p>
          {addButtons}
        </div>
      </div>
    );
  }

  const usedTrades = trades.filter((trade) => tasks.some((task) => task.trade_id === trade.id));
  const source = dragging.drag?.mode === 'link' ? boxes.get(dragging.drag.id) : undefined;

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-3)' }}>
      <div className="tk-row tk-row--between">
        <div className="tk-row">
          {addButtons}
          {canEdit && <UndoControls history={history} busy={busy} onUndo={undo} onRedo={redo} />}
          <ZoomControls zoom={zoom} onZoom={setZoom} onToday={scroll.toToday} />
        </div>
        <span className="tk-row">
          {insertGroup && canEdit && <span className="tk-caption">{t.schedule.insertHint(insertGroup.name)}</span>}
          {computed.project_finish && <span className="tk-badge tk-badge--brand">{t.schedule.projectFinish(formatDate(computed.project_finish))}</span>}
        </span>
      </div>
      <BaselineBar schedule={data} onSelect={onBaseline} run={change} />
      <ErrorMessage>{open ? null : error}</ErrorMessage>
      <ErrorMessage>{computed.ok ? null : t.schedule.calcFailed}</ErrorMessage>
      <DeadlineBanner
        schedule={data}
        onShow={(task) => {
          const above = new Set<string>();
          for (let parent = task.parent_id; parent; parent = tasks.find((other) => other.id === parent)?.parent_id ?? null) above.add(parent);
          setCollapsed((old) => new Set([...old].filter((id) => !above.has(id))));
          setFlash(task.id);
        }}
      />
      {rows.length === 0 && <p className="tk-muted">{t.schedule.noMatch}</p>}
      <div ref={scroller} className={'tk-plan' + (scroll.panning ? ' tk-plan--pan' : '')} style={{ ['--row-h' as string]: `${ROW}px`, ['--day-w' as string]: `${dayWidth}px` }} data-testid="gantt-chart">
        <div className="tk-plan__inner">
          <div className="tk-plan__side" style={{ width: SIDE }}>
            <div className="tk-plan__head" style={{ height: HEAD, gridTemplateColumns: COLUMNS, overflow: 'hidden' }}>
              <span className="tk-overline">{t.schedule.colName}</span>
              {!narrow && (
                <>
                  <span className="tk-overline" title={t.schedule.workdaysLong}>
                    {t.schedule.colDuration}
                  </span>
                  <span className="tk-overline">{t.schedule.colStart}</span>
                  <span className="tk-overline">{t.schedule.colFinish}</span>
                </>
              )}
              <span />
            </div>
            {rows.map((row) => {
              const { task } = row;
              const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
              const isGroup = task.kind === 'group';
              const dates = computed.tasks[task.id];
              return (
                <div key={task.id} className={'tk-plan__row' + (isGroup ? ` tk-plan__row--group tk-plan__row--level-${Math.min(row.depth, 2)}` : '')} style={{ height: ROW, gridTemplateColumns: COLUMNS, overflow: 'hidden', columnGap: narrow ? 0 : undefined }} aria-selected={selected === task.id} onClick={() => setSelected(task.id)}>
                  <span className="tk-gantt__name" style={{ ['--c' as string]: trade ? `var(--trade-${trade.color})` : undefined, paddingLeft: `calc(${row.depth} * var(--space-4))` }} title={task.name}>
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
                    {canEdit && !narrow ? (
                      <CommitInput className="tk-plan__cell" aria-label={`${t.plan.name}: ${row.number}`} value={task.name} required maxLength={255} onCommit={(name) => update(task, { name: name.trim() })} />
                    ) : (
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{task.name}</span>
                    )}
                  </span>
                  {narrow ? null : task.kind === 'task' && canEdit ? (
                    <CommitInput className="tk-plan__cell tk-mono" type="number" min={1} max={5000} required aria-label={`${t.plan.duration}: ${row.number} ${task.name}`} value={String(task.duration_days ?? 1)} onCommit={(value) => update(task, { duration_days: Number(value) })} />
                  ) : (
                    <span className="tk-mono tk-muted">{task.kind === 'task' ? task.duration_days : ''}</span>
                  )}
                  {!narrow && (
                    <>
                      <span className="tk-mono" style={{ fontSize: 12 }}>
                        {dates?.early_start ? formatDate(dates.early_start) : ''}
                      </span>
                      <span className="tk-mono" style={{ fontSize: 12 }}>
                        {dates?.early_finish && task.kind !== 'milestone' ? formatDate(dates.early_finish) : ''}
                      </span>
                    </>
                  )}
                  <button className="tk-btn tk-btn--icon tk-btn--ghost" style={{ height: 28, width: 28 }} aria-label={t.plan.edit(task.name)} title={t.plan.edit(task.name)} onClick={() => show(task.id)}>
                    <Icon name="edit" />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="tk-plan__main" style={{ width }} {...scroll.panHandlers}>
            <TimeScale timeline={timeline} zoom={zoom} />
            <div ref={area} style={{ position: 'relative', height }}>
              <Backdrop calendar={calendar} timeline={timeline} />
              {rows.map((row) => (
                <div key={row.task.id} className={'tk-plan__lane' + (row.task.kind === 'group' ? ` tk-plan__lane--group tk-plan__lane--level-${Math.min(row.depth, 2)}` : '')} style={{ height: ROW }} aria-selected={selected === row.task.id} />
              ))}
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
                {dragging.drag?.mode === 'link' && source && <path d={`M${source.x2} ${source.row * ROW + ROW / 2}L${dragging.drag.x} ${dragging.drag.y}`} strokeDasharray="4 3" />}
              </svg>
              {baseline &&
                rows.map((row, index) => {
                  // The frozen dates as a thin bar below the current one.
                  const frozen = baseline.tasks[row.task.id];
                  const start = parseDay(frozen?.early_start ?? '');
                  const finish = parseDay(frozen?.early_finish ?? '');
                  if (!frozen?.early_start || !frozen.early_finish || start === null || finish === null || row.task.kind === 'group') return null;
                  const left = xOf(timeline, start);
                  return (
                    <div
                      key={row.task.id}
                      className="tk-bar tk-bar--baseline"
                      data-baseline={row.task.id}
                      style={{ left, width: row.task.kind === 'milestone' ? 6 : Math.max(xOf(timeline, finish + 1) - left, 4), top: index * ROW + 33, marginLeft: row.task.kind === 'milestone' ? -3 : 0 }}
                      title={t.baseline.barLabel(row.task.name, formatDate(frozen.early_start), formatDate(frozen.early_finish))}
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
                const isSelected = selected === task.id;
                const isTarget = dragging.drag?.target === task.id;
                const common = {
                  'data-task': task.kind === 'group' ? undefined : task.id,
                  tabIndex: 0,
                  role: 'button' as const,
                  onClick: () => setSelected(task.id),
                  onDoubleClick: () => show(task.id),
                  onKeyDown: (event: KeyboardEvent<HTMLElement>) => keyDown(event, task),
                  onPointerDown: (event: PointerEvent<HTMLElement>) => (editable ? dragging.begin(event, task, 'move') : event.stopPropagation()),
                  ...(editable ? dragging.handlers(task) : {}),
                };

                if (task.kind === 'milestone') {
                  const center = (box.x1 + box.x2) / 2;
                  const overrun = dates.deadline_overrun_days ?? 0;
                  const contractDay = overrun > 0 ? parseDay(task.start_date ?? '') : null;
                  const label = t.gantt.milestoneLabel(task.name, formatDate(dates.early_start)) + (overrun > 0 ? ` · ${t.deadline.late(overrun)}` : '');
                  return (
                    <div key={task.id}>
                      {contractDay !== null && task.start_date && (
                        <div className="tk-gantt__deadline" style={{ left: xOf(timeline, contractDay), top, width: Math.max(0, center - xOf(timeline, contractDay)) }} title={t.deadline.marker(task.name, formatDate(task.start_date))} />
                      )}
                      <div
                        {...common}
                        className={'tk-ms' + (task.is_contractual ? ' tk-ms--contract' : '') + (overrun > 0 ? ' tk-ms--late' : '') + (isSelected ? ' tk-bar--selected' : '') + (isTarget || flash === task.id ? ' tk-bar--target' : '')}
                        style={{ left: center, top: top + 11, cursor: editable ? 'grab' : undefined, touchAction: 'none', background: trade ? color : undefined }}
                        aria-label={label}
                        title={label}
                      />
                      <span className="tk-ms__label" style={{ left: box.x2 + 8, top: top + 12, pointerEvents: 'none' }}>
                        {task.name}
                        {overrun > 0 && <span style={{ color: 'var(--danger)' }}> · {t.deadline.late(overrun)}</span>}
                      </span>
                    </div>
                  );
                }

                const label = t.gantt.barLabel(task.name, formatDate(dates.early_start), formatDate(dates.early_finish));
                if (task.kind === 'group') {
                  return <div key={task.id} {...common} className="tk-bar tk-bar--group" style={{ left: box.x1, width: box.x2 - box.x1, top: top + 15 }} aria-label={label} title={label} />;
                }
                const barWidth = box.x2 - box.x1;
                const fits = barWidth >= task.name.length * LETTER + 12;
                const done = progress[task.id] ?? 0;
                return (
                  <div
                    key={task.id}
                    {...common}
                    className={'tk-bar tk-bar--over' + (task.is_waiting ? ' tk-bar--wait' : '') + (dates.critical ? ' tk-bar--critical' : '') + (isSelected ? ' tk-bar--selected' : '') + (isTarget || flash === task.id ? ' tk-bar--target' : '')}
                    style={{ left: box.x1, width: barWidth, top: top + 9, ['--c' as string]: color, cursor: editable ? 'grab' : undefined, touchAction: 'none' }}
                    aria-label={label}
                    title={label + (trade ? ` · ${trade.name}` : '') + ` · ${done} %`}
                  >
                    {done > 0 && <i className="tk-bar__fill" style={{ width: `${done}%`, borderRadius: 'inherit', pointerEvents: 'none' }} />}
                    {fits ? <span className="tk-bar__text">{task.name}</span> : <span className="tk-bar__after">{task.name}</span>}
                    {/* The handles capture the pointer; move and release bubble to the bar's handlers. */}
                    {editable && (
                      <>
                        <span className="tk-bar__grip" data-handle="resize" title={t.plan.gripHint} onPointerDown={(event) => dragging.begin(event, task, 'resize')} />
                        <span className="tk-bar__link" data-handle="link" title={t.gantt.linkFrom(task.name)} onPointerDown={(event) => dragging.begin(event, task, 'link')} />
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
      {canEdit && (
        <p className="tk-caption" style={{ margin: 0 }}>
          {t.gantt.help}
        </p>
      )}
      {dialogs}
    </div>
  );
}
