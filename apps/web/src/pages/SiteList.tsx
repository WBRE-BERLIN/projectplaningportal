import { useEffect, useState } from 'react';
import { api, setBaseVersion, type Task } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { formatDate, t } from '../i18n/de';
import { siteGroups, today } from '../lib/site';
import { usePlan } from './PlanShared';
import { ReportDialog, reportCounts, useReports } from './ReportDialog';
import { mayReport } from './ScheduleTools';

const STEPS = [0, 25, 50, 75, 100];

/**
 * The plan for the site and the phone: the tasks a member reports on, as a list with large
 * buttons for progress and status reports. What runs now comes first.
 */
export function SiteList({ scheduleId, userId }: { scheduleId: string; userId: string }) {
  const { schedule, trades, error, busy, change } = usePlan(scheduleId);
  const reports = useReports(scheduleId).data ?? [];
  const [reporting, setReporting] = useState<string | null>(null);
  const data = schedule.data;
  useEffect(() => setBaseVersion(data?.version ?? null), [data?.version]);

  if (!data) return schedule.isError ? <ErrorMessage>{t.errors.unknown}</ErrorMessage> : <p className="tk-muted">{t.common.loading}</p>;

  const mine = data.tasks.filter((task) => mayReport(data, task));
  const everything = data.access.progress.scope === 'none';
  // Who may report on nothing still reads the list.
  const shown = everything ? data.tasks.filter((task) => task.kind !== 'group') : mine;
  const groups = siteGroups(shown, data.computed.tasks, today());
  const counts = reportCounts(reports);
  const areaOf = new Map(data.tasks.map((task) => [task.id, task.name]));
  const reportingTask = data.tasks.find((task) => task.id === reporting) ?? null;
  const progress = (task: Task, progress_percent: number) => change(() => api('PATCH', `/tasks/${task.id}/progress`, { progress_percent }));

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)', maxWidth: 720 }} data-testid="site-list">
      <ErrorMessage>{error}</ErrorMessage>
      {shown.length === 0 && <p className="tk-muted">{t.site.none}</p>}
      {(['running', 'next', 'done'] as const).map((key) =>
        groups[key].length === 0 ? null : (
          <section key={key} className="tk-stack" style={{ gap: 'var(--space-2)' }} aria-label={t.site.groups[key]}>
            <h2 className="tk-overline" style={{ margin: 0 }}>
              {t.site.groups[key]} · {groups[key].length}
            </h2>
            {groups[key].map((task) => {
              const dates = data.computed.tasks[task.id];
              const trade = trades.find((option) => option.id === task.trade_id);
              const can = !everything && mayReport(data, task);
              const count = counts[task.id] ?? 0;
              return (
                <article key={task.id} className="tk-card tk-stack" style={{ gap: 'var(--space-3)', borderLeft: `6px solid ${trade ? `var(--trade-${trade.color})` : 'var(--line-strong)'}` }}>
                  <div>
                    <strong style={{ fontSize: 16 }}>{task.name}</strong>
                    <div className="tk-caption">
                      {[task.parent_id ? areaOf.get(task.parent_id) : null, trade?.name, dates?.early_start && dates.early_finish ? (task.kind === 'milestone' ? formatDate(dates.early_start) : t.plan.dates(formatDate(dates.early_start), formatDate(dates.early_finish))) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  {task.kind === 'milestone' ? (
                    <div className="tk-row">
                      {can ? (
                        <button className={'tk-btn tk-btn--lg' + (task.progress_percent >= 100 ? ' tk-btn--primary' : '')} disabled={busy} onClick={() => progress(task, task.progress_percent >= 100 ? 0 : 100)}>
                          <Icon name="check" />
                          {task.progress_percent >= 100 ? t.progress.reached : t.site.markReached}
                        </button>
                      ) : (
                        <span className="tk-badge">{task.progress_percent >= 100 ? t.progress.reached : t.progress.open}</span>
                      )}
                    </div>
                  ) : can ? (
                    <div className="tk-seg" role="group" aria-label={`${t.progress.label}: ${task.name}`} style={{ alignSelf: 'stretch', display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)' }}>
                      {STEPS.map((step) => (
                        <button key={step} style={{ height: 48, padding: 0 }} aria-pressed={task.progress_percent === step} disabled={busy} onClick={() => progress(task, step)}>
                          {step} %
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="tk-badge">{task.progress_percent} %</span>
                  )}
                  {!STEPS.includes(task.progress_percent) && task.kind === 'task' && can && <span className="tk-caption">{t.site.current(task.progress_percent)}</span>}
                  {(can || count > 0) && (
                    <button className="tk-btn tk-btn--lg" onClick={() => setReporting(task.id)}>
                      <Icon name="camera" />
                      {can ? t.plan.reports(count) : t.plan.reportsRead(count)}
                    </button>
                  )}
                </article>
              );
            })}
          </section>
        ),
      )}
      {reportingTask && <ReportDialog scheduleId={scheduleId} task={reportingTask} canReport={!everything && mayReport(data, reportingTask)} canDelete={data.access.can_plan} userId={userId} onClose={() => setReporting(null)} />}
    </div>
  );
}
