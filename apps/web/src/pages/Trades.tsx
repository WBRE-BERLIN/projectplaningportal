import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAsk } from '../components/Ask';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type Session, type Trade } from '../api';
import { CommitInput } from '../components/CommitInput';
import { ErrorMessage, Icon, TradeChip } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { planningRights } from './Projects';

const COLORS = [1, 2, 3, 4, 5, 6, 7, 8];

/** The organization's trades: name, colour and the waiting time that usually follows their work. */
export function Trades({ session }: { session: Session }) {
  const ask = useAsk();
  const rights = planningRights(session);
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades'), enabled: rights.canView });
  const run = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
    onSettled: () => client.invalidateQueries({ queryKey: ['trades'] }),
  });

  if (!rights.canView) return <ErrorMessage>{t.errors.project_access_denied}</ErrorMessage>;
  if (trades.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (trades.isError) return <ErrorMessage>{errorText(trades.error instanceof ApiError ? trades.error.code : 'unknown')}</ErrorMessage>;

  const list = trades.data.trades;

  function add(event: FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value) return;
    run.mutate(async () => {
      await api('POST', '/trades', { name: value });
      setName('');
    });
  }

  function addStandard() {
    run.mutate(() => api('POST', '/trades/standard'));
  }

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)', maxWidth: 980 }}>
      {ask.element}
      <div>
        <h1 className="tk-h">{t.trades.title}</h1>
        <p className="tk-muted" style={{ margin: 0 }}>
          {t.trades.intro}
        </p>
      </div>
      {rights.canPlan && (
        <form className="tk-row" onSubmit={add}>
          <input className="tk-input" style={{ maxWidth: 280 }} aria-label={t.trades.name} placeholder={t.trades.placeholder} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="tk-btn tk-btn--primary" disabled={run.isPending || name.trim() === ''}>
            <Icon name="plus" />
            {t.trades.add}
          </button>
          <button type="button" className="tk-btn" disabled={run.isPending} title={t.trades.standardHint} onClick={addStandard}>
            <Icon name="trade" />
            {t.trades.standard}
          </button>
        </form>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      <div className="tk-card tk-card--flush">
        {list.length === 0 ? (
          <div className="tk-empty">
            <p>{rights.canPlan ? t.trades.empty : t.trades.emptyReader}</p>
          </div>
        ) : (
          <table className="tk-table">
            <thead>
              <tr>
                <th>{t.trades.name}</th>
                <th>{t.trades.color}</th>
                <th title={t.trades.waitingHint}>{t.trades.waiting}</th>
                {rights.canPlan && <th style={{ width: 1 }} />}
              </tr>
            </thead>
            <tbody>
              {list.map((trade) => (
                <tr key={trade.id}>
                  <td>
                    {rights.canPlan ? (
                      <CommitInput
                        className="tk-input"
                        style={{ maxWidth: 280, borderLeft: `4px solid var(--trade-${trade.color})` }}
                        aria-label={`${t.trades.name}: ${trade.name}`}
                        required
                        maxLength={100}
                        value={trade.name}
                        onCommit={(value) => run.mutate(() => api('PATCH', `/trades/${trade.id}`, { name: value.trim() }))}
                      />
                    ) : (
                      <TradeChip trade={trade} />
                    )}
                  </td>
                  <td>
                    {rights.canPlan ? (
                      <span className="tk-row" role="radiogroup" aria-label={`${t.trades.color}: ${trade.name}`} style={{ gap: 'var(--space-1)', flexWrap: 'nowrap' }}>
                        {COLORS.map((color) => (
                          <button
                            key={color}
                            role="radio"
                            aria-checked={trade.color === color}
                            aria-label={`${t.trades.colorN(color)}: ${trade.name}`}
                            title={t.trades.colorN(color)}
                            disabled={run.isPending}
                            onClick={() => trade.color !== color && run.mutate(() => api('PATCH', `/trades/${trade.id}`, { color }))}
                            style={{
                              width: 24,
                              height: 24,
                              padding: 0,
                              borderRadius: '50%',
                              cursor: 'pointer',
                              background: `var(--trade-${color})`,
                              border: '2px solid var(--surface)',
                              boxShadow: trade.color === color ? '0 0 0 2px var(--ink)' : 'none',
                            }}
                          />
                        ))}
                      </span>
                    ) : (
                      <span className="tk-legend">
                        <span>
                          <i style={{ ['--c' as string]: `var(--trade-${trade.color})` }} />
                        </span>
                      </span>
                    )}
                  </td>
                  <td>
                    {rights.canPlan ? (
                      <span className="tk-row" style={{ flexWrap: 'nowrap', gap: 'var(--space-1)' }}>
                        <CommitInput
                          className="tk-input"
                          style={{ width: 150 }}
                          aria-label={`${t.trades.waitingName}: ${trade.name}`}
                          placeholder={t.trades.waitingNone}
                          maxLength={100}
                          value={trade.waiting_name ?? ''}
                          onCommit={(value) => run.mutate(() => api('PATCH', `/trades/${trade.id}`, value.trim() === '' ? { waiting_name: null, waiting_days: null } : { waiting_name: value.trim(), waiting_days: trade.waiting_days ?? 1 }))}
                        />
                        <CommitInput
                          className="tk-input"
                          style={{ width: 72 }}
                          type="number"
                          min={1}
                          max={365}
                          aria-label={`${t.trades.waitingDays}: ${trade.name}`}
                          title={t.trades.waitingDays}
                          value={trade.waiting_days === null ? '' : String(trade.waiting_days)}
                          onCommit={(value) => run.mutate(() => api('PATCH', `/trades/${trade.id}`, value === '' ? { waiting_name: null, waiting_days: null } : { waiting_days: Number(value), waiting_name: trade.waiting_name ?? t.trades.waitingDefault }))}
                        />
                        <span className="tk-caption">{t.schedule.workdays}</span>
                      </span>
                    ) : trade.waiting_days ? (
                      t.trades.waitingText(trade.waiting_name ?? t.trades.waitingDefault, trade.waiting_days)
                    ) : (
                      <span className="tk-muted">–</span>
                    )}
                  </td>
                  {rights.canPlan && (
                    <td>
                      <button
                        className="tk-btn tk-btn--icon tk-btn--ghost"
                        aria-label={`${t.trades.remove}: ${trade.name}`}
                        title={t.trades.remove}
                        disabled={run.isPending}
                        onClick={async () => (await ask.confirm(t.trades.remove + '?', t.trades.remove, t.trades.confirmRemove(trade.name))) && run.mutate(() => api('DELETE', `/trades/${trade.id}`))}
                      >
                        <Icon name="trash" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
