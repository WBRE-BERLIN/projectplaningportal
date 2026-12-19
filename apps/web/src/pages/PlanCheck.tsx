import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { api, type ScheduleData, type Suggestion, type Task, type Trade } from '../api';
import { Icon } from '../components/ui';
import { t } from '../i18n/de';
import { findingsOf, groupFindings } from '../lib/planCheck';
import { prefs } from '../lib/prefs';
import { today } from '../lib/site';

/** The settings of this browser; the component follows changes made anywhere on the page. */
export function usePrefs() {
  return useSyncExternalStore(prefs.subscribe, prefs.get);
}

/** How many entries of a kind are listed before "weitere anzeigen". */
const SHOWN = 8;

/**
 * "Plan prüfen": what stands out in the plan, by kind. It reads the plan the views have loaded
 * and changes nothing; a click on an entry shows it in the plan.
 */
export function PlanCheckDialog({ scheduleId, onShow, onClose }: { scheduleId: string; onShow: (taskId: string) => void; onClose: () => void }) {
  const chosen = usePrefs();
  // The same plan the views show: answered from the cache, with local changes in it.
  const data = useQuery({ queryKey: ['schedule', scheduleId, ''], queryFn: () => api<ScheduleData>('GET', `/schedules/${scheduleId}`) }).data;
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades;
  const [all, setAll] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const groups = useMemo(() => (data && trades ? groupFindings(findingsOf(data, trades, today(), chosen)) : []), [data, trades, chosen]);
  const names = useMemo(() => new Map((data?.tasks ?? []).map((task) => [task.id, task])), [data]);
  const pathOf = (task: Task | undefined) => {
    const path: string[] = [];
    for (let at = task?.parent_id ? names.get(task.parent_id) : undefined; at; at = at.parent_id ? names.get(at.parent_id) : undefined) path.unshift(at.name);
    return path.join(' › ');
  };
  const warnings = groups.filter((group) => group.severity === 'warning').reduce((sum, group) => sum + group.findings.length, 0);
  const infos = groups.filter((group) => group.severity === 'info').reduce((sum, group) => sum + group.findings.length, 0);

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="check-title" data-testid="plan-check" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="tk-modal" style={{ maxWidth: 640, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="check-title">
            {t.checks.title}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body tk-stack" style={{ overflowY: 'auto' }}>
          <p className="tk-muted" style={{ margin: 0 }}>
            {t.checks.intro}
          </p>
          {!data || !trades ? (
            <p className="tk-muted">{t.common.loading}</p>
          ) : !data.computed.ok ? (
            <p className="tk-badge tk-badge--warn">{t.checks.broken}</p>
          ) : groups.length === 0 ? (
            <p className="tk-check-clean" data-testid="check-clean">
              <Icon name="check" />
              {t.checks.clean}
            </p>
          ) : (
            <>
              <div className="tk-row" data-testid="check-summary">
                {warnings > 0 && <span className="tk-badge tk-badge--warn">{t.checks.warnings(warnings)}</span>}
                {infos > 0 && <span className="tk-badge tk-badge--info">{t.checks.infos(infos)}</span>}
              </div>
              {groups.map((group) => {
                const list = all.has(group.code) ? group.findings : group.findings.slice(0, SHOWN);
                return (
                  <section key={group.code} className="tk-checkgroup" data-testid={`check-${group.code}`}>
                    <h3 className="tk-checkgroup__head">
                      <span className={'tk-checkgroup__dot tk-checkgroup__dot--' + group.severity} aria-hidden="true" />
                      {t.checks.names[group.code]}
                      <span className="tk-ptabs__count">{group.findings.length}</span>
                    </h3>
                    <p className="tk-caption" style={{ margin: 0 }}>
                      {t.checks.hints[group.code]}
                    </p>
                    <ul className="tk-checkgroup__list">
                      {list.map((finding) => {
                        const task = names.get(finding.taskId);
                        const detail = t.checks.detail(finding.code, finding.days, finding.otherId ? (names.get(finding.otherId)?.name ?? null) : null);
                        const path = pathOf(task);
                        return (
                          <li key={finding.taskId + (finding.otherId ?? '')}>
                            <button
                              type="button"
                              className="tk-checkgroup__item"
                              onClick={() => {
                                onShow(finding.taskId);
                                onClose();
                              }}
                            >
                              <b>{task?.name ?? '?'}</b>
                              {path !== '' && <span className="tk-caption">{path}</span>}
                              {detail !== '' && <span>{detail}</span>}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {group.findings.length > list.length && (
                      <button type="button" className="tk-textbtn" onClick={() => setAll(new Set([...all, group.code]))}>
                        {t.checks.more(group.findings.length - list.length)}
                      </button>
                    )}
                  </section>
                );
              })}
            </>
          )}
          <p className="tk-caption" style={{ margin: 0 }}>
            {t.checks.settings} <Link to="/einstellungen">{t.checks.toSettings}</Link>
          </p>
        </div>
        <div className="tk-modal__foot">
          <button className="tk-btn tk-btn--primary" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * What usually follows the selected task, as quiet buttons at the end of the panel. Shown only
 * while nothing follows the task yet, and not at all once switched off.
 */
export function NextSuggestions({ task, busy, onAdd }: { task: Task; busy: boolean; onAdd: (suggestion: Suggestion) => void }) {
  const on = usePrefs().suggestions;
  const found = useQuery({
    queryKey: ['suggestions', 'next', task.name],
    queryFn: () => api<{ suggestions: Suggestion[] }>('GET', `/suggestions/next?name=${encodeURIComponent(task.name)}`),
    enabled: on,
    staleTime: 5 * 60_000,
    retry: false,
  }).data?.suggestions;
  if (!on || !found || found.length === 0) return null;
  return (
    <div className="tk-next" data-testid="next-suggestions">
      <div className="tk-next__head">
        <span className="tk-overline" title={t.checks.next.hint}>
          <Icon name="bulb" />
          {t.checks.next.title}
        </span>
        <button type="button" className="tk-textbtn" title={t.checks.next.offHint} data-testid="next-off" onClick={() => prefs.set({ suggestions: false })}>
          {t.checks.next.off}
        </button>
      </div>
      <div className="tk-next__list">
        {found.map((suggestion) => (
          <button key={suggestion.name} type="button" className="tk-next__item" disabled={busy} title={t.checks.next.hint} onClick={() => onAdd(suggestion)}>
            <Icon name={suggestion.is_waiting ? 'clock' : 'plus'} />
            {t.checks.next.add(suggestion.name, suggestion.duration_days)}
          </button>
        ))}
      </div>
    </div>
  );
}
