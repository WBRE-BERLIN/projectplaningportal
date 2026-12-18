import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError, type Project, type ProjectShare, type Trade } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { errorText, t } from '../i18n/de';

/** Shares a project with the organization's external members, one by one. Every control saves at once. */
export function ShareDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const client = useQueryClient();
  const key = ['project-access', project.id];
  const shares = useQuery({ queryKey: key, queryFn: () => api<{ members: ProjectShare[] }>('GET', `/projects/${project.id}/access`) });
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades ?? [];
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => {
      await action();
      await client.invalidateQueries({ queryKey: key });
    },
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
  });
  const path = (member: ProjectShare) => `/projects/${project.id}/access/${member.membership_id}`;

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <div className="tk-modal" style={{ maxWidth: 640, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="share-title">
            {t.share.title}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
          <p className="tk-muted" style={{ margin: 0 }}>
            {t.share.intro}
          </p>
          <ErrorMessage>{error}</ErrorMessage>
          {shares.isPending ? (
            <p className="tk-muted">{t.common.loading}</p>
          ) : shares.isError ? (
            <ErrorMessage>{errorText(shares.error instanceof ApiError ? shares.error.code : 'unknown')}</ErrorMessage>
          ) : shares.data.members.length === 0 ? (
            <p>{t.share.none}</p>
          ) : (
            <table className="tk-table">
              <tbody>
                {shares.data.members.map((member) => (
                  <tr key={member.membership_id}>
                    <td>
                      <label className="tk-check">
                        <input
                          type="checkbox"
                          aria-label={t.share.access(member.name)}
                          checked={member.has_access}
                          disabled={run.isPending}
                          onChange={(e) => {
                            // Read now: the controlled box snaps back before the request starts.
                            const share = e.target.checked;
                            run.mutate(() => (share ? api('PUT', path(member), {}) : api('DELETE', path(member))));
                          }}
                        />
                        <span>
                          <b>{member.name}</b>
                          <br />
                          <span className="tk-caption">{member.email}</span>
                        </span>
                      </label>
                    </td>
                    <td>
                      <span className="tk-badge tk-badge--outline">{t.roles[member.role]}</span>
                    </td>
                    <td>
                      {member.role === 'trade' && member.has_access && (
                        <select
                          className="tk-input"
                          aria-label={t.share.trade(member.name)}
                          title={t.share.tradeHint}
                          value={member.trade_id ?? ''}
                          disabled={run.isPending}
                          onChange={(e) => {
                            const trade_id = e.target.value || null;
                            run.mutate(() => api('PUT', path(member), { trade_id }));
                          }}
                        >
                          <option value="">{t.share.allTrades}</option>
                          {trades.map((trade) => (
                            <option key={trade.id} value={trade.id}>
                              {trade.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="tk-modal__foot">
          <button className="tk-btn" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}
