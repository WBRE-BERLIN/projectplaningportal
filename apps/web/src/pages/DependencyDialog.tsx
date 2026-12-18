import { useState } from 'react';
import { api, type Dependency, type DependencyType, type Task } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { t } from '../i18n/de';

const TYPES: DependencyType[] = ['FS', 'SS', 'FF', 'SF'];

/**
 * Predecessors of one entry. Every control saves at once; `run` executes the request, reloads the
 * schedule and reports errors.
 */
export function DependencyDialog({
  task,
  tasks,
  dependencies,
  numbers,
  scheduleId,
  error,
  busy,
  run,
  onClose,
}: {
  task: Task;
  tasks: Task[];
  dependencies: Dependency[];
  numbers: ReadonlyMap<string, string>;
  scheduleId: string;
  error: string | null;
  busy: boolean;
  run: (action: () => Promise<unknown>) => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState('');
  const incoming = dependencies.filter((d) => d.successor_id === task.id);
  const linked = new Set(incoming.map((d) => d.predecessor_id));
  const label = (other: Task) => `${numbers.get(other.id) ?? ''} ${other.name}`;
  const candidates = tasks
    .filter((other) => other.kind !== 'group' && other.id !== task.id && !linked.has(other.id))
    .sort((a, b) => (numbers.get(a.id) ?? '').localeCompare(numbers.get(b.id) ?? '', undefined, { numeric: true }));
  const change = (dependency: Dependency, changes: Partial<Pick<Dependency, 'type' | 'lag_days'>>) =>
    run(() => api('PATCH', `/dependencies/${dependency.id}`, changes));

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="dependency-title">
      <div className="tk-modal" style={{ maxWidth: 560 }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="dependency-title">
            {t.dependencies.title(task.name)}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body">
          {incoming.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>{t.dependencies.none}</p>}
          {incoming.map((dependency) => {
            const predecessor = tasks.find((other) => other.id === dependency.predecessor_id);
            if (!predecessor) return null;
            return (
              <div key={dependency.id} className="tk-stack" style={{ gap: 'var(--space-2)', paddingBottom: 'var(--space-3)', borderBottom: '1px solid var(--line)' }}>
                <div className="tk-row tk-row--between" style={{ flexWrap: 'nowrap' }}>
                  <b>{label(predecessor)}</b>
                  <button
                    className="tk-btn tk-btn--icon tk-btn--ghost"
                    aria-label={`${t.dependencies.remove}: ${label(predecessor)}`}
                    title={t.dependencies.remove}
                    disabled={busy}
                    onClick={() => run(() => api('DELETE', `/dependencies/${dependency.id}`))}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
                <div className="tk-row" style={{ gap: 'var(--space-5)', alignItems: 'flex-end' }}>
                  <div className="tk-field">
                    <span className="tk-label">{t.dependencies.type}</span>
                    <div className="tk-seg">
                      {TYPES.map((type) => (
                        <button
                          key={type}
                          aria-pressed={dependency.type === type}
                          title={t.dependencies.typeNames[type]}
                          aria-label={`${t.dependencies.typeNames[type]} (${t.dependencies.types[type]}): ${label(predecessor)}`}
                          disabled={busy}
                          onClick={() => dependency.type !== type && change(dependency, { type })}
                        >
                          {t.dependencies.types[type]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="tk-field">
                    <span className="tk-label">{t.dependencies.lag}</span>
                    <div className="tk-stepper">
                      <button aria-label={`${t.dependencies.less}: ${label(predecessor)}`} disabled={busy} onClick={() => change(dependency, { lag_days: dependency.lag_days - 1 })}>
                        −
                      </button>
                      <output>{t.dependencies.lagText(dependency.lag_days)}</output>
                      <button aria-label={`${t.dependencies.more}: ${label(predecessor)}`} disabled={busy} onClick={() => change(dependency, { lag_days: dependency.lag_days + 1 })}>
                        +
                      </button>
                    </div>
                  </div>
                </div>
                <p className="tk-comment" style={{ margin: 0 }}>
                  {t.dependencies.sentence(dependency.type, dependency.lag_days, task.name, predecessor.name)}
                </p>
              </div>
            );
          })}
          <label className="tk-field">
            <span className="tk-label">{t.dependencies.add}</span>
            {candidates.length === 0 ? (
              <span className="tk-hint">{t.dependencies.noCandidates}</span>
            ) : (
              <select
                className="tk-select"
                value={choice}
                disabled={busy}
                onChange={(e) => {
                  const predecessor_id = e.target.value;
                  setChoice('');
                  if (predecessor_id) run(() => api('POST', `/schedules/${scheduleId}/dependencies`, { predecessor_id, successor_id: task.id }));
                }}
              >
                <option value="">{t.dependencies.choose}</option>
                {candidates.map((other) => (
                  <option key={other.id} value={other.id}>
                    {label(other)}
                  </option>
                ))}
              </select>
            )}
          </label>
          <ErrorMessage>{error}</ErrorMessage>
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
