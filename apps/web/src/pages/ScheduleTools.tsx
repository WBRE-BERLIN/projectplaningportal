import { useQuery } from '@tanstack/react-query';
import { useAsk } from '../components/Ask';
import { allows, api, type ScheduleData, type Task, type Trade } from '../api';
import { Icon } from '../components/ui';
import { formatDate, t } from '../i18n/de';
import { isFiltering, NO_FILTER, type TaskFilter } from '../lib/taskTree';

/** Narrows table and Gantt to a trade, a part of the name or the critical path. */
export function FilterBar({ filter, onChange }: { filter: TaskFilter; onChange: (filter: TaskFilter) => void }) {
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades ?? [];
  return (
    <div className="tk-row" role="search" aria-label={t.filter.title}>
      <input
        className="tk-input"
        style={{ width: 200 }}
        type="search"
        placeholder={t.filter.text}
        aria-label={t.filter.text}
        value={filter.text}
        onChange={(e) => onChange({ ...filter, text: e.target.value })}
      />
      <select className="tk-input" style={{ width: 'auto' }} aria-label={t.filter.trade} value={filter.trade} onChange={(e) => onChange({ ...filter, trade: e.target.value })}>
        <option value="">{t.filter.allTrades}</option>
        {trades.map((trade) => (
          <option key={trade.id} value={trade.id}>
            {trade.name}
          </option>
        ))}
        <option value="none">{t.filter.noTrade}</option>
      </select>
      <label className="tk-check">
        <input type="checkbox" checked={filter.critical} onChange={(e) => onChange({ ...filter, critical: e.target.checked })} />
        {t.filter.critical}
      </label>
      {isFiltering(filter) && (
        <button className="tk-btn tk-btn--ghost" onClick={() => onChange(NO_FILTER)}>
          <Icon name="x" />
          {t.filter.reset}
        </button>
      )}
    </div>
  );
}

/** Downloads of the whole schedule; the files are made on the server. */
export function ExportButtons({ scheduleId }: { scheduleId: string }) {
  const base = `/api/schedules/${scheduleId}/export`;
  return (
    <div className="tk-row" role="group" aria-label={t.exports.title}>
      <span className="tk-caption">{t.exports.title}</span>
      <a className="tk-btn" href={`${base}.pdf?format=a3`} download title={t.exports.pdfHint}>
        <Icon name="download" />
        {t.exports.pdfA3}
      </a>
      <a className="tk-btn" href={`${base}.pdf?format=a4`} download title={t.exports.pdfHint}>
        <Icon name="download" />
        {t.exports.pdfA4}
      </a>
      <a className="tk-btn" href={`${base}.xlsx`} download title={t.exports.xlsxHint}>
        <Icon name="download" />
        {t.exports.xlsx}
      </a>
    </div>
  );
}

/**
 * Names the contractual milestones the plan does not keep. Shows nothing when all are kept.
 * With `onShow`, each one is a button that brings the milestone on screen.
 */
export function DeadlineBanner({ schedule, onShow }: { schedule: ScheduleData; onShow?: (task: Task) => void }) {
  const late = schedule.tasks.filter((task) => (schedule.computed.tasks[task.id]?.deadline_overrun_days ?? 0) > 0);
  if (late.length === 0) return null;
  const text = (task: Task) => t.deadline.entry(task.name, task.start_date ? formatDate(task.start_date) : '', schedule.computed.tasks[task.id]?.deadline_overrun_days ?? 0);
  return (
    <div className="tk-banner" role="alert">
      <Icon name="alert" />
      <span>
        {t.deadline.banner(late.length)}{' '}
        {onShow
          ? late.map((task) => (
              <button key={task.id} className="tk-btn tk-btn--ghost" style={{ height: 'auto', minHeight: 0, padding: '0 var(--space-1)', textDecoration: 'underline' }} title={t.deadline.show} onClick={() => onShow(task)}>
                {text(task)}
              </button>
            ))
          : late.map(text).join(' · ')}
      </span>
    </div>
  );
}

/** Compares the end of an entry with its baseline. Renders nothing without a comparison. */
export function VarianceBadge({ days, baselineFinish }: { days: number | null | undefined; baselineFinish: string | null | undefined }) {
  if (days === null || days === undefined) return <span className="tk-muted">–</span>;
  const date = baselineFinish ? formatDate(baselineFinish) : '';
  if (days === 0) return <span className="tk-badge tk-badge--ok">{t.baseline.onPlan}</span>;
  return days > 0 ? (
    <span className="tk-badge tk-badge--danger" title={t.baseline.laterHint(days, date)}>
      {t.baseline.later(days)}
    </span>
  ) : (
    <span className="tk-badge tk-badge--info" title={t.baseline.earlierHint(-days, date)}>
      {t.baseline.earlier(-days)}
    </span>
  );
}

/**
 * Chooses the baseline to compare with; planners freeze a new one or delete the chosen one.
 * `run` performs a change and reloads the schedule.
 */
export function BaselineBar({ schedule, onSelect, run }: { schedule: ScheduleData; onSelect: (id: string | null) => void; run: (action: () => Promise<unknown>) => void }) {
  const { baseline, baselines, access } = schedule;
  const ask = useAsk();
  if (baselines.length === 0 && !access.can_plan) return null;
  const variance = baseline?.finish_variance_days;

  async function freeze() {
    const name = await ask.prompt(t.baseline.namePrompt, t.baseline.defaultName(formatDate(new Date().toISOString().slice(0, 10))), t.baseline.freeze);
    if (!name) return;
    run(async () => {
      await api('POST', `/schedules/${schedule.id}/baselines`, { name });
      // Show the new one, which is the newest.
      onSelect(null);
    });
  }

  async function remove() {
    if (!baseline || !(await ask.confirm(t.baseline.confirmDelete(baseline.name), t.baseline.delete))) return;
    run(async () => {
      await api('DELETE', `/baselines/${baseline.id}`);
      onSelect(null);
    });
  }

  return (
    <div className="tk-row">
      {ask.element}
      {baseline && (
        <>
          <select className="tk-input" style={{ width: 'auto' }} aria-label={t.baseline.label} value={baseline.id} onChange={(e) => onSelect(e.target.value)}>
            {baselines.map((option) => (
              <option key={option.id} value={option.id}>
                {t.baseline.option(option.name, formatDate(option.created_at))}
              </option>
            ))}
          </select>
          {variance !== null && variance !== undefined && (
            <span className={'tk-badge ' + (variance > 0 ? 'tk-badge--danger' : variance < 0 ? 'tk-badge--info' : 'tk-badge--ok')}>
              {variance > 0 ? t.baseline.finishLater(variance) : variance < 0 ? t.baseline.finishEarlier(-variance) : t.baseline.finishOnPlan}
            </span>
          )}
          {access.can_plan && (
            <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.baseline.delete} title={t.baseline.delete} onClick={remove}>
              <Icon name="trash" />
            </button>
          )}
        </>
      )}
      {access.can_plan && (
        <button className="tk-btn" title={t.baseline.freezeHint} onClick={freeze}>
          <Icon name="clock" />
          {t.baseline.freeze}
        </button>
      )}
    </div>
  );
}

/** Whether the signed-in member may report progress on this task. */
export function mayReport(schedule: ScheduleData, task: { kind: string; trade_id: string | null; team_id?: string | null }): boolean {
  return task.kind !== 'group' && allows(schedule.access, task.kind === 'milestone' ? 'milestones.report' : 'tasks.report', task);
}
