import { useQuery } from '@tanstack/react-query';
import { api, type ScheduleData, type Trade } from '../api';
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

/** Names the contractual milestones the plan does not keep. Shows nothing when all are kept. */
export function DeadlineBanner({ schedule }: { schedule: ScheduleData }) {
  const late = schedule.tasks.filter((task) => (schedule.computed.tasks[task.id]?.deadline_overrun_days ?? 0) > 0);
  if (late.length === 0) return null;
  return (
    <div className="tk-banner" role="alert">
      <Icon name="alert" />
      <span>
        {t.deadline.banner(late.length)}{' '}
        {late
          .map((task) => t.deadline.entry(task.name, task.start_date ? formatDate(task.start_date) : '', schedule.computed.tasks[task.id]?.deadline_overrun_days ?? 0))
          .join(' · ')}
      </span>
    </div>
  );
}
