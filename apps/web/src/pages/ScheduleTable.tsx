import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAsk } from '../components/Ask';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, setBaseVersion, type ComputedTask, type ScheduleData, type Task, type TaskKind, type Trade } from '../api';
import { CommitInput } from '../components/CommitInput';
import { ErrorMessage, Icon, TradeChip } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { buildRows, filterTasks, moveTargets, type MoveTarget, type TaskFilter, type TaskRow } from '../lib/taskTree';
import { DependencyDialog } from './DependencyDialog';
import { BaselineBar, DeadlineBanner, mayReport, VarianceBadge } from './ScheduleTools';

function KindMark({ kind, contractual }: { kind: TaskKind; contractual: boolean }) {
  if (kind === 'milestone') {
    return (
      <span title={contractual ? t.deadline.contractualHint : t.schedule.kinds.milestone} style={{ color: 'var(--accent)', display: 'inline-flex' }}>
        <Icon name="diamond" />
      </span>
    );
  }
  return (
    <span title={t.schedule.kinds[kind]} className="tk-muted" style={{ display: 'inline-flex' }}>
      <Icon name={kind === 'group' ? 'folder' : 'gantt'} />
    </span>
  );
}

const ROWS_AT_ONCE = 150;

export function ScheduleTable({ scheduleId, canEdit, filter, baselineId, onBaseline }: { scheduleId: string; canEdit: boolean; filter: TaskFilter; baselineId: string | null; onBaseline: (id: string | null) => void }) {
  const ask = useAsk();
  const client = useQueryClient();
  const key = ['schedule', scheduleId];
  const schedule = useQuery({
    queryKey: [...key, baselineId ?? ''],
    queryFn: () => api<ScheduleData>('GET', `/schedules/${scheduleId}${baselineId ? `?baseline=${baselineId}` : ''}`),
    // Keeps the plan on screen while another baseline loads.
    placeholderData: (previous) => previous,
  });
  const version = schedule.data?.version ?? null;
  useEffect(() => setBaseVersion(version), [version]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades ?? [];

  // Dates and float come from the engine on the server, so every change reloads the schedule.
  const reload = () => client.invalidateQueries({ queryKey: key });
  const run = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onMutate: () => setError(null),
    onError: (e) => {
      setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      // The table may show something the server refused; load the real state.
      void reload();
    },
  });

  // A long plan is drawn piece by piece: the next rows come when the end of the list is near.
  const [limit, setLimit] = useState(ROWS_AT_ONCE);
  const more = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    const node = more.current;
    if (!node) return;
    const watch = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setLimit((now) => now + ROWS_AT_ONCE), { rootMargin: '800px' });
    watch.observe(node);
    return () => watch.disconnect();
  });
  const links = schedule.data?.dependencies;
  const predecessorsOf = useMemo(() => {
    const map = new Map<string, NonNullable<typeof links>>();
    for (const d of links ?? []) map.set(d.successor_id, [...(map.get(d.successor_id) ?? []), d]);
    return map;
  }, [links]);

  if (schedule.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (schedule.isError) return <ErrorMessage>{errorText(schedule.error instanceof ApiError ? schedule.error.code : 'unknown')}</ErrorMessage>;

  const tasks = schedule.data.tasks;
  const { dependencies, computed, baseline, progress } = schedule.data;
  // A filter shows its matches even inside collapsed groups.
  const visible = filterTasks(tasks, computed.tasks, filter);
  const rows = buildRows(tasks, visible ? new Set() : collapsed, visible);
  const hasMore = rows.length > limit;
  const numbers = new Map(buildRows(tasks).map((row) => [row.task.id, row.number]));
  const linkingTask = tasks.find((task) => task.id === linking) ?? null;
  const selectedTask = tasks.find((task) => task.id === selected) ?? null;
  // New entries go into the selected group, or next to the selected entry, or to the top level.
  const insertParent = selectedTask ? (selectedTask.kind === 'group' ? selectedTask.id : selectedTask.parent_id) : null;
  const insertGroup = tasks.find((task) => task.id === insertParent) ?? null;

  function add(kind: TaskKind) {
    run.mutate(async () => {
      const created = await api<{ task: Task; version: number }>('POST', `/schedules/${scheduleId}/tasks`, {
        kind,
        name: t.schedule.newNames[kind],
        parent_id: insertParent,
      });
      await reload();
      if (insertParent) setCollapsed((old) => new Set([...old].filter((id) => id !== insertParent)));
      setFresh(created.task.id);
      if (kind === 'group') setSelected(created.task.id);
    });
  }

  function change(action: () => Promise<unknown>) {
    run.mutate(async () => {
      await action();
      await reload();
    });
  }

  const update = (task: Task, changes: Partial<Pick<Task, 'name' | 'start_date' | 'duration_days' | 'is_contractual' | 'trade_id'>>) =>
    change(() => api('PATCH', `/tasks/${task.id}`, changes));
  const report = (task: Task, progress_percent: number) => change(() => api('PATCH', `/tasks/${task.id}/progress`, { progress_percent }));
  const move = (task: Task, target: MoveTarget) => change(() => api('POST', `/tasks/${task.id}/move`, target));

  async function remove(row: TaskRow) {
    if (row.descendants > 0 && !(await ask.confirm(t.schedule.confirmRemoveGroup(row.task.name, row.descendants), t.schedule.remove))) return;
    change(() => api('DELETE', `/tasks/${row.task.id}`));
    if (selected === row.task.id) setSelected(null);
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
      <button className="tk-btn tk-btn--primary" onClick={() => add('task')}>
        <Icon name="plus" />
        {t.schedule.addTask}
      </button>
      <button className="tk-btn" onClick={() => add('group')}>
        <Icon name="folder" />
        {t.schedule.addGroup}
      </button>
      <button className="tk-btn" onClick={() => add('milestone')}>
        <Icon name="diamond" />
        {t.schedule.addMilestone}
      </button>
    </div>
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

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-3)' }}>
      {ask.element}
      <div className="tk-row tk-row--between">
        {addButtons || <span />}
        <span className="tk-row">
          <span className="tk-caption">{visible ? t.schedule.filtered(rows.length, tasks.length) : insertGroup && canEdit ? t.schedule.insertHint(insertGroup.name) : t.schedule.count(tasks.length)}</span>
          {computed.project_finish && <span className="tk-badge tk-badge--brand">{t.schedule.projectFinish(formatDate(computed.project_finish))}</span>}
        </span>
      </div>
      <BaselineBar schedule={schedule.data} onSelect={onBaseline} run={change} />
      <ErrorMessage>{linking ? null : error}</ErrorMessage>
      <ErrorMessage>{computed.ok ? null : t.schedule.calcFailed}</ErrorMessage>
      <DeadlineBanner schedule={schedule.data} />
      <div className="tk-card tk-card--flush">
        <table className="tk-table tk-table--plan">
          <thead>
            <tr>
              <th style={{ width: 1 }}>{t.schedule.colNumber}</th>
              <th>{t.schedule.colName}</th>
              <th style={{ width: 190 }} title={t.schedule.startHint}>
                {t.schedule.colStart}
              </th>
              <th style={{ width: 120 }} title={t.schedule.workdaysLong}>
                {t.schedule.colDuration}
              </th>
              <th>{t.schedule.colFinish}</th>
              <th title={t.schedule.floatHint}>{t.schedule.colFloat}</th>
              <th style={{ width: 130 }}>{t.progress.col}</th>
              {baseline && <th title={t.baseline.colHint}>{t.baseline.col}</th>}
              <th>{t.schedule.colPredecessors}</th>
              <th>{t.schedule.colTrade}</th>
              {canEdit && <th style={{ width: 1 }} />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={(canEdit ? 10 : 9) + (baseline ? 1 : 0)} className="tk-muted">
                  {t.schedule.noMatch}
                </td>
              </tr>
            )}
            {rows.slice(0, limit).map((row) => {
              const { task } = row;
              const targets = moveTargets(row, tasks);
              const isGroup = task.kind === 'group';
              const label = `${row.number} ${task.name}`;
              const dates = computed.tasks[task.id] as ComputedTask | undefined;
              const trade = trades.find((option) => option.id === task.trade_id);
              const predecessors = (predecessorsOf.get(task.id) ?? [])
                .map((d) => `${numbers.get(d.predecessor_id) ?? '?'} ${t.dependencies.types[d.type]}${d.lag_days !== 0 ? ' ' + t.dependencies.lagText(d.lag_days) : ''}`)
                .join(', ');
              return (
                <tr key={task.id} className={task.kind === 'group' ? `tk-table__level tk-table__level--${Math.min(row.depth, 2)}` : undefined} aria-selected={selected === task.id} onClick={() => setSelected(task.id)}>
                  <td className="tk-mono tk-muted">{row.number}</td>
                  <td>
                    <span className="tk-row" style={{ flexWrap: 'nowrap', paddingLeft: `calc(${row.depth} * var(--space-5))` }}>
                      {isGroup ? (
                        <button
                          className="tk-btn tk-btn--icon tk-btn--ghost"
                          aria-label={`${collapsed.has(task.id) ? t.schedule.expand : t.schedule.collapse}: ${label}`}
                          aria-expanded={!collapsed.has(task.id)}
                          onClick={() => toggle(task.id)}
                        >
                          <Icon name={collapsed.has(task.id) ? 'right' : 'down'} />
                        </button>
                      ) : (
                        <span style={{ width: 'var(--control-h)', flex: 'none', display: 'inline-flex', justifyContent: 'center' }}>
                          <KindMark kind={task.kind} contractual={task.is_contractual} />
                        </span>
                      )}
                      {canEdit ? (
                        <CommitInput
                          className="tk-input"
                          style={{ fontWeight: isGroup ? 600 : undefined, minWidth: 220 }}
                          aria-label={`${t.schedule.colName}: ${label}`}
                          required
                          maxLength={255}
                          value={task.name}
                          selectOnMount={fresh === task.id}
                          autoFocus={fresh === task.id}
                          onCommit={(name) => update(task, { name: name.trim() })}
                        />
                      ) : (
                        <span style={{ fontWeight: isGroup ? 600 : undefined }}>{task.name}</span>
                      )}
                      {isGroup && collapsed.has(task.id) && <span className="tk-badge">{row.descendants}</span>}
                    </span>
                  </td>
                  <td>
                    {!dates?.early_start ? (
                      <span className="tk-muted">–</span>
                    ) : canEdit && !isGroup ? (
                      <span className="tk-row" style={{ flexWrap: 'nowrap', gap: 'var(--space-1)' }}>
                        <CommitInput
                          className="tk-input"
                          type="date"
                          required
                          aria-label={`${t.schedule.colStart}: ${label}`}
                          title={t.schedule.startHint}
                          value={dates.early_start}
                          onCommit={(start_date) => update(task, { start_date })}
                        />
                        {task.start_date !== null && (
                          <button
                            className="tk-btn tk-btn--icon tk-btn--ghost"
                            aria-label={`${t.schedule.unpin}: ${label}`}
                            title={t.schedule.pinned(formatDate(task.start_date))}
                            disabled={run.isPending}
                            onClick={() => update(task, { start_date: null })}
                          >
                            <Icon name="lock" />
                          </button>
                        )}
                      </span>
                    ) : (
                      formatDate(dates.early_start)
                    )}
                  </td>
                  <td>
                    {task.kind === 'task' ? (
                      canEdit ? (
                        <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
                          <CommitInput
                            className="tk-input tk-mono"
                            style={{ width: 72, textAlign: 'right' }}
                            type="number"
                            min={1}
                            max={5000}
                            step={1}
                            required
                            aria-label={`${t.schedule.colDuration} (${t.schedule.workdaysLong}): ${label}`}
                            value={String(task.duration_days ?? 1)}
                            onCommit={(days) => update(task, { duration_days: Number(days) })}
                          />
                          <span className="tk-caption">{t.schedule.workdays}</span>
                        </span>
                      ) : (
                        <span className="tk-mono">
                          {task.duration_days} {t.schedule.workdays}
                        </span>
                      )
                    ) : task.kind === 'milestone' ? (
                      canEdit ? (
                        <label className="tk-check">
                          <input type="checkbox" title={t.deadline.contractualHint} checked={task.is_contractual} onChange={(e) => update(task, { is_contractual: e.target.checked })} />
                          {t.schedule.contractual}
                        </label>
                      ) : task.is_contractual ? (
                        <span className="tk-badge tk-badge--outline">{t.schedule.contractual}</span>
                      ) : (
                        <span className="tk-muted">–</span>
                      )
                    ) : (
                      <span className="tk-muted">–</span>
                    )}
                  </td>
                  <td>{dates?.early_finish && task.kind !== 'milestone' ? formatDate(dates.early_finish) : <span className="tk-muted">–</span>}</td>
                  <td>
                    {isGroup || !dates || dates.total_float_days === null ? (
                      <span className="tk-muted">–</span>
                    ) : (dates.deadline_overrun_days ?? 0) > 0 ? (
                      <span className="tk-badge tk-badge--danger" title={t.deadline.lateHint(task.start_date ? formatDate(task.start_date) : '')}>
                        <Icon name="alert" />
                        {t.deadline.late(dates.deadline_overrun_days ?? 0)}
                      </span>
                    ) : dates.critical ? (
                      <span className="tk-badge tk-badge--critical" title={dates.total_float_days < 0 ? t.schedule.negativeFloatHint : t.schedule.criticalHint}>
                        {dates.total_float_days < 0 ? t.schedule.negativeFloat(dates.total_float_days) : t.schedule.critical}
                      </span>
                    ) : (
                      <span className="tk-mono" title={t.schedule.floatHint}>
                        {dates.total_float_days} {t.schedule.workdays}
                      </span>
                    )}
                  </td>
                  <td>
                    {task.kind === 'milestone' ? (
                      mayReport(schedule.data, task) ? (
                        <label className="tk-check">
                          <input
                            type="checkbox"
                            aria-label={`${t.progress.reached}: ${label}`}
                            checked={task.progress_percent >= 100}
                            disabled={run.isPending}
                            onChange={(e) => report(task, e.target.checked ? 100 : 0)}
                          />
                          {t.progress.reached}
                        </label>
                      ) : (
                        <span className={task.progress_percent >= 100 ? 'tk-badge tk-badge--ok' : 'tk-muted'}>{task.progress_percent >= 100 ? t.progress.reached : t.progress.open}</span>
                      )
                    ) : mayReport(schedule.data, task) ? (
                      <span className="tk-row" style={{ flexWrap: 'nowrap', gap: 'var(--space-1)' }}>
                        <CommitInput
                          className="tk-input tk-mono"
                          style={{ width: 72, textAlign: 'right' }}
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          required
                          aria-label={`${t.progress.label}: ${label}`}
                          value={String(task.progress_percent)}
                          onCommit={(percent) => report(task, Number(percent))}
                        />
                        <span className="tk-caption">%</span>
                      </span>
                    ) : (
                      <span className="tk-row" style={{ flexWrap: 'nowrap', gap: 'var(--space-2)' }} title={isGroup ? t.progress.groupHint : undefined}>
                        <span className="tk-progress" style={{ flex: 1 }}>
                          <i style={{ width: `${progress[task.id] ?? 0}%` }} />
                        </span>
                        <span className="tk-mono tk-caption">{progress[task.id] ?? 0} %</span>
                      </span>
                    )}
                  </td>
                  {baseline && (
                    <td>{isGroup ? <span className="tk-muted">–</span> : <VarianceBadge days={baseline.tasks[task.id]?.finish_variance_days} baselineFinish={baseline.tasks[task.id]?.early_finish} />}</td>
                  )}
                  <td>
                    {isGroup ? (
                      <span className="tk-muted">–</span>
                    ) : canEdit ? (
                      <button className="tk-btn tk-btn--ghost" aria-label={`${t.dependencies.edit}: ${label}`} title={t.dependencies.edit} onClick={() => setLinking(task.id)}>
                        {predecessors ? <span className="tk-mono">{predecessors}</span> : <Icon name="plus" />}
                      </button>
                    ) : predecessors ? (
                      <span className="tk-mono">{predecessors}</span>
                    ) : (
                      <span className="tk-muted">–</span>
                    )}
                  </td>
                  <td>
                    {isGroup ? (
                      <span className="tk-muted">–</span>
                    ) : canEdit ? (
                      <select
                        className="tk-input"
                        style={{ minWidth: 130, borderLeft: trade ? `4px solid var(--trade-${trade.color})` : undefined }}
                        aria-label={`${t.schedule.colTrade}: ${label}`}
                        value={task.trade_id ?? ''}
                        onChange={(e) => update(task, { trade_id: e.target.value || null })}
                      >
                        <option value="">{t.schedule.noTrade}</option>
                        {trades.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.name}
                          </option>
                        ))}
                      </select>
                    ) : trade ? (
                      <TradeChip trade={trade} />
                    ) : (
                      <span className="tk-muted">–</span>
                    )}
                  </td>
                  {canEdit && (
                    <td>
                      <span className="tk-row" style={{ flexWrap: 'nowrap', gap: 0 }}>
                        {(
                          [
                            ['up', 'up', t.schedule.moveUp],
                            ['down', 'down', t.schedule.moveDown],
                            ['outdent', 'outdent', t.schedule.outdent],
                            ['indent', 'indent', t.schedule.indent],
                          ] as const
                        ).map(([direction, icon, text]) => {
                          const target = targets[direction];
                          return (
                            <button
                              key={direction}
                              className="tk-btn tk-btn--icon tk-btn--ghost"
                              aria-label={`${text}: ${label}`}
                              title={text}
                              disabled={target === null || run.isPending}
                              onClick={() => target && move(task, target)}
                            >
                              <Icon name={icon} />
                            </button>
                          );
                        })}
                        <button
                          className="tk-btn tk-btn--icon tk-btn--ghost"
                          aria-label={`${t.schedule.remove}: ${label}`}
                          title={t.schedule.remove}
                          disabled={run.isPending}
                          onClick={(e) => {
                            e.stopPropagation();
                            remove(row);
                          }}
                        >
                          <Icon name="trash" />
                        </button>
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
            {hasMore && (
              <tr ref={more} data-testid="table-more">
                <td colSpan={(canEdit ? 10 : 9) + (baseline ? 1 : 0)} className="tk-muted">
                  {t.schedule.moreRows(rows.length - limit)}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {linkingTask && (
        <DependencyDialog
          task={linkingTask}
          tasks={tasks}
          dependencies={dependencies}
          numbers={numbers}
          scheduleId={scheduleId}
          error={error}
          busy={run.isPending}
          run={change}
          onClose={() => {
            setLinking(null);
            setError(null);
          }}
        />
      )}
    </div>
  );
}
