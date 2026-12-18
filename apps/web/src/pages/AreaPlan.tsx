import { formatDay, parseDay } from '@takto/scheduling';
import { useRef, useState, type KeyboardEvent } from 'react';
import { api, type Task } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { formatDate, t } from '../i18n/de';
import { buildAreas } from '../lib/areaPlan';
import { nextWorkingDay, timelineFor, workingDaysBetween, xOf } from '../lib/gantt';
import { buildRows, filterTasks, type TaskFilter } from '../lib/taskTree';
import { DependencyDialog } from './DependencyDialog';
import { Backdrop, createTask, DAY_WIDTH, HEAD, isNarrow, TaskDialog, TimeScale, useBarDrag, usePlan, usePlanScroll, ZoomControls, type Zoom } from './PlanShared';
import { ReportDialog, reportCounts, useReports } from './ReportDialog';
import { DeadlineBanner, mayReport } from './ScheduleTools';

const SIDE_WIDE = 240;
const SIDE_NARROW = 132;
/** Height of one line of cards inside a row, and the space above the first. */
const LANE = 38;
const PAD = 6;

/**
 * The plan by location: one row per area (a group such as a building section or a floor), the
 * tasks in it side by side on the time axis, coloured by trade. Dates come from the engine on
 * the server; dragging only sends a new start date or duration.
 */
export function AreaPlan({ scheduleId, canEdit, filter, userId }: { scheduleId: string; canEdit: boolean; filter: TaskFilter; userId: string }) {
  const { schedule, trades, error, setError, busy, change } = usePlan(scheduleId);
  const reports = useReports(scheduleId).data ?? [];
  const [zoom, setZoom] = useState<Zoom>('day');
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'task' | 'links' | 'reports'>('task');
  const SIDE = isNarrow() ? SIDE_NARROW : SIDE_WIDE;
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);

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
    enabled: canEdit && !busy,
    dayWidth,
    area,
    onDrop: (task, mode, days) => {
      const dates = data?.computed.tasks[task.id];
      if (!data || !dates?.early_start || !dates.early_finish) return;
      const start = parseDay(dates.early_start);
      const finish = parseDay(dates.early_finish);
      if (start === null || finish === null) return;
      if (mode === 'move') change(() => api('PATCH', `/tasks/${task.id}`, { start_date: formatDay(start + days) }));
      else if (mode === 'resize') {
        const duration_days = workingDaysBetween(data.calendar, start, finish + days);
        if (duration_days !== task.duration_days) change(() => api('PATCH', `/tasks/${task.id}`, { duration_days }));
      }
    },
  });

  if (schedule.isPending || !data || !timeline) return schedule.isError ? <ErrorMessage>{t.errors.unknown}</ErrorMessage> : <p className="tk-muted">{t.common.loading}</p>;

  const { tasks, computed, calendar, progress } = data;
  const visible = filterTasks(tasks, computed.tasks, filter);
  const rows = buildAreas(tasks, computed.tasks, visible);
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

  function add(kind: 'task' | 'group', parentId: string | null, startDay?: number) {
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
    if (!canEdit || busy || start === null || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    if (event.shiftKey) {
      const duration_days = (task.duration_days ?? 1) + step;
      if (task.kind === 'task' && duration_days >= 1) change(() => api('PATCH', `/tasks/${task.id}`, { duration_days }));
    } else {
      change(() => api('PATCH', `/tasks/${task.id}`, { start_date: formatDay(nextWorkingDay(calendar, start, step)) }));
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
          <ZoomControls zoom={zoom} onZoom={setZoom} onToday={scroll.toToday} />
        </div>
        {computed.project_finish && <span className="tk-badge tk-badge--brand">{t.schedule.projectFinish(formatDate(computed.project_finish))}</span>}
      </div>
      <ErrorMessage>{open ? null : error}</ErrorMessage>
      <ErrorMessage>{computed.ok ? null : t.schedule.calcFailed}</ErrorMessage>
      <DeadlineBanner schedule={data} />
      {rows.length === 0 && <p className="tk-muted">{t.schedule.noMatch}</p>}
      <div ref={scroller} className={'tk-plan' + (scroll.panning ? ' tk-plan--pan' : '')} style={{ ['--day-w' as string]: `${dayWidth}px` }} data-testid="area-plan">
        <div className="tk-plan__inner">
          <div className="tk-plan__side" style={{ width: SIDE }}>
            <div className="tk-plan__head" style={{ height: HEAD }}>
              <span className="tk-overline">{t.plan.area}</span>
            </div>
            {rows.map((row) => (
              <div key={row.id ?? 'none'} className={'tk-plan__row' + (row.group ? ' tk-plan__row--group' : '')} style={{ height: row.lanes * LANE + 2 * PAD, gridTemplateColumns: 'minmax(0, 1fr) auto', paddingLeft: `calc(var(--space-3) + ${row.depth} * var(--space-4))` }}>
                <div className="tk-plan__area">
                  {row.group ? (
                    <button
                      className="tk-btn tk-btn--ghost"
                      style={{ justifyContent: 'flex-start', padding: '0 var(--space-1)', minWidth: 0, maxWidth: '100%' }}
                      title={t.plan.edit(row.group.name)}
                      aria-label={t.plan.edit(row.group.name)}
                      onClick={() => row.group && show(row.group.id)}
                    >
                      <strong>{row.group.name}</strong>
                    </button>
                  ) : (
                    <strong className="tk-muted" style={{ padding: '0 var(--space-1)' }}>
                      {t.plan.noArea}
                    </strong>
                  )}
                  <span className="tk-caption" style={{ padding: '0 var(--space-1)' }}>
                    {t.plan.count(row.items.length)}
                    {row.group && row.items.length > 0 ? ` · ${progress[row.group.id] ?? 0} %` : ''}
                  </span>
                </div>
                {canEdit && (
                  <button className="tk-btn tk-btn--icon tk-btn--ghost" disabled={busy} aria-label={t.plan.addIn(row.group?.name ?? t.plan.noArea)} title={t.plan.addIn(row.group?.name ?? t.plan.noArea)} onClick={() => add('task', row.id)}>
                    <Icon name="plus" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="tk-plan__main" style={{ width }} {...scroll.panHandlers}>
            <TimeScale timeline={timeline} zoom={zoom} />
            <div ref={area} style={{ position: 'relative' }}>
              <Backdrop calendar={calendar} timeline={timeline} />
              {rows.map((row) => (
                <div
                  key={row.id ?? 'none'}
                  className="tk-plan__lane"
                  data-area={row.id ?? 'none'}
                  style={{ height: row.lanes * LANE + 2 * PAD }}
                  onDoubleClick={(event) => {
                    const day = scroll.dayAt(event.clientX);
                    if (canEdit && !busy && event.target === event.currentTarget && day !== null) add('task', row.id, day);
                  }}
                >
                  {row.items.map((item) => {
                    const { task } = item;
                    const dates = computed.tasks[task.id];
                    const trade = task.trade_id ? tradeOf.get(task.trade_id) : undefined;
                    const color = trade ? `var(--trade-${trade.color})` : 'var(--ink-muted)';
                    const top = PAD + item.lane * LANE;
                    const count = counts[task.id] ?? 0;
                    const movable = canEdit;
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
                      const label = t.gantt.milestoneLabel(task.name, formatDate(dates?.early_start ?? '')) + (overrun > 0 ? ` · ${t.deadline.late(overrun)}` : '');
                      return (
                        <div key={task.id}>
                          <div
                            {...common}
                            className={'tk-ms' + (task.is_contractual ? ' tk-ms--contract' : '') + (overrun > 0 ? ' tk-ms--late' : '')}
                            style={{ left: center, top: top + 6, cursor: movable ? 'grab' : 'pointer', touchAction: 'none', background: trade ? color : undefined }}
                            aria-label={label}
                            title={label}
                          />
                          <span className="tk-ms__label" style={{ left: center + 16, top: top + 7, pointerEvents: 'none' }}>
                            {task.name}
                            {overrun > 0 && <span style={{ color: 'var(--danger)' }}> · {t.deadline.late(overrun)}</span>}
                          </span>
                        </div>
                      );
                    }
                    const left = xOf(timeline, item.start) + dragging.shift(task.id, 'start');
                    const right = xOf(timeline, item.finish + 1) + dragging.shift(task.id, 'end');
                    const done = progress[task.id] ?? 0;
                    const label = t.gantt.barLabel(task.name, formatDate(dates?.early_start ?? ''), formatDate(dates?.early_finish ?? ''));
                    return (
                      <div
                        key={task.id}
                        {...common}
                        className={'tk-bar tk-bar--card tk-bar--over' + (dates?.critical ? ' tk-bar--critical' : '')}
                        style={{ left, width: Math.max(right - left, dayWidth), top, ['--c' as string]: color, cursor: movable ? 'grab' : 'pointer', touchAction: 'none' }}
                        aria-label={label}
                        title={label + (trade ? ` · ${trade.name}` : '') + ` · ${done} %`}
                      >
                        {done > 0 && <i className="tk-bar__fill" style={{ width: `${done}%`, borderRadius: 'inherit', pointerEvents: 'none' }} />}
                        <span className="tk-bar__text">{task.name}</span>
                        {flag}
                        {canEdit && <span className="tk-bar__grip" data-handle="resize" onPointerDown={(event) => dragging.begin(event, task, 'resize')} />}
                      </div>
                    );
                  })}
                </div>
              ))}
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
