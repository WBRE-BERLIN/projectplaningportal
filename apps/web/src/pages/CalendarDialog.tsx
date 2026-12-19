import { locale } from '../i18n/lang';
import { useMutation } from '@tanstack/react-query';
import { HOLIDAY_REGIONS, holidaysOf, isHolidayRegion } from '@takto/scheduling';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type Project } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { Tip } from '../components/Help';
import { helpTexts } from '../i18n/help';
import { errorText, formatDate, t } from '../i18n/de';

/** Region select shared by the project form and the calendar. Empty value: no public holidays. */
export function RegionSelect({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <select className="tk-input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t.calendar.noRegion}</option>
      {[...HOLIDAY_REGIONS]
        .sort((a, b) => t.calendar.regions[a].localeCompare(t.calendar.regions[b], locale))
        .map((region) => (
          <option key={region} value={region}>
            {t.calendar.regions[region]}
          </option>
        ))}
    </select>
  );
}

/**
 * Work calendar of a project: public holidays by region, working weekdays and closures.
 * Every control saves at once; `onChanged` reloads project and schedules.
 */
export function CalendarDialog({ project, canPlan, onClose, onChanged }: { project: Project; canPlan: boolean; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => {
      await action();
      await onChanged();
    },
    onMutate: () => setError(null),
    onError: (e) => setError(e instanceof ApiError && Object.keys(e.fields).length > 0 ? t.validation.generic : errorText(e instanceof ApiError ? e.code : 'unknown')),
  });
  const patch = (changes: Partial<Pick<Project, 'holiday_region' | 'working_weekdays'>>) => run.mutate(() => api('PATCH', `/projects/${project.id}`, changes));

  const [kind, setKind] = useState<'pause' | 'work'>('pause');

  function toggleWeekday(weekday: number) {
    const next = project.working_weekdays.includes(weekday) ? project.working_weekdays.filter((d) => d !== weekday) : [...project.working_weekdays, weekday];
    // A calendar without any working day cannot be scheduled.
    if (next.length > 0) patch({ working_weekdays: next.sort() });
  }

  function addClosure(event: FormEvent) {
    event.preventDefault();
    run.mutate(async () => {
      await api('POST', `/projects/${project.id}/closures`, { name: name.trim(), start_date: from, end_date: to || from, kind });
      setName('');
      setFrom('');
      setTo('');
    });
  }

  const startYear = Number(project.start_date.slice(0, 4));
  const region = project.holiday_region;

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="calendar-title">
      <div className="tk-modal" style={{ maxWidth: 640, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="calendar-title">
            {t.calendar.title}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
          <p className="tk-muted" style={{ margin: 0 }}>
            {t.calendar.intro}
          </p>
          <label className="tk-field">
            <span className="tk-label">{t.projects.region}</span>
            <RegionSelect value={region ?? ''} disabled={!canPlan || run.isPending} onChange={(value) => patch({ holiday_region: value || null })} />
            <span className="tk-hint">{t.projects.regionHint}</span>
          </label>
          <div className="tk-field">
            <span className="tk-label">{t.calendar.weekdays}</span>
            <div className="tk-seg" role="group" aria-label={t.calendar.weekdays}>
              {t.calendar.weekdayNames.map((label, index) => (
                <button
                  key={label}
                  aria-pressed={project.working_weekdays.includes(index + 1)}
                  aria-label={t.calendar.weekdayLong[index]}
                  title={t.calendar.weekdayLong[index]}
                  disabled={!canPlan || run.isPending}
                  onClick={() => toggleWeekday(index + 1)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="tk-field">
            <span className="tk-label">{t.calendar.closures}</span>
            <span className="tk-hint">{t.calendar.closuresHint}</span>
            {project.closures.length === 0 ? (
              <span className="tk-muted">{t.calendar.noClosures}</span>
            ) : (
              <ul className="tk-checklist">
                {project.closures.map((closure) => (
                  <li key={closure.id}>
                    <span className="tk-grow">
                      <b>{closure.name}</b>
                      {closure.kind !== 'pause' && <span className="tk-badge" style={{ marginLeft: 'var(--space-2)' }}>{closure.kind === 'work' ? t.calendar.kindWork : t.calendar.kindInfo}</span>}
                      <br />
                      <span className="tk-caption">
                        {closure.start_date === closure.end_date ? formatDate(closure.start_date) : `${formatDate(closure.start_date)} – ${formatDate(closure.end_date)}`}
                      </span>
                    </span>
                    {canPlan && (
                      <button
                        className="tk-btn tk-btn--icon tk-btn--ghost"
                        aria-label={`${t.calendar.removeClosure}: ${closure.name}`}
                        title={t.calendar.removeClosure}
                        disabled={run.isPending}
                        onClick={() => run.mutate(() => api('DELETE', `/closures/${closure.id}`))}
                      >
                        <Icon name="trash" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {canPlan && (
            <form className="tk-row" style={{ alignItems: 'flex-end' }} onSubmit={addClosure}>
              <label className="tk-field tk-grow" style={{ minWidth: 160 }}>
                <span className="tk-label">{t.calendar.closureName}</span>
                <input className="tk-input" required maxLength={255} placeholder={t.calendar.closureNamePlaceholder} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="tk-field">
                <span className="tk-label">
                  {t.calendar.closureKind}
                  <Tip text={helpTexts.tips.closureKind} topic="calendar" />
                </span>
                <select className="tk-input" value={kind} data-testid="closure-kind" onChange={(e) => setKind(e.target.value === 'work' ? 'work' : 'pause')}>
                  <option value="pause">{t.calendar.kindPause}</option>
                  <option value="work">{t.calendar.kindWork}</option>
                </select>
              </label>
              <label className="tk-field">
                <span className="tk-label">{t.calendar.from}</span>
                <input className="tk-input" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="tk-field">
                <span className="tk-label">{t.calendar.to}</span>
                <input className="tk-input" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
              <button className="tk-btn" disabled={run.isPending}>
                <Icon name="plus" />
                {t.calendar.addClosure}
              </button>
            </form>
          )}
          <ErrorMessage>{error}</ErrorMessage>
          {isHolidayRegion(region) ? (
            <>
              {[startYear, startYear + 1].map((year) => (
                <details key={year} open={year === startYear}>
                  <summary className="tk-label" style={{ cursor: 'pointer' }}>
                    {t.calendar.holidays(year)}
                  </summary>
                  <table className="tk-table">
                    <tbody>
                      {holidaysOf(region, year).map((holiday) => (
                        <tr key={holiday.date}>
                          <td className="tk-mono" style={{ width: 1 }}>
                            {formatDate(holiday.date)}
                          </td>
                          <td>{t.calendar.holidayNames[holiday.name]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              ))}
              <span className="tk-hint">{t.calendar.holidayNote}</span>
            </>
          ) : (
            <span className="tk-muted">{t.calendar.noHolidays}</span>
          )}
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
