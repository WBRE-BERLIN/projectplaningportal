import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAsk } from '../components/Ask';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type Member, type PendingInvitation, type Role } from '../api';
import { ErrorMessage, Icon, initials, MicrosoftMark, RoleBadge } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';

const ROLES: Role[] = ['admin', 'planner', 'editor', 'viewer', 'trade'];

interface MembersData {
  members: Member[];
  invitations: PendingInvitation[];
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [email, setEmail] = useState('');
  const [external, setExternal] = useState(false);
  const [role, setRole] = useState<Role>('editor');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const invite = useMutation({
    mutationFn: () => api<{ url: string }>('POST', '/invitations', { email, role, is_external: external }),
    onSuccess: (data) => {
      setLink(data.url);
      void client.invalidateQueries({ queryKey: ['members'] });
    },
  });
  const error = invite.error instanceof ApiError ? (invite.error.fields.email ? t.validation.email : errorText(invite.error.code)) : null;

  function chooseAffiliation(isExternal: boolean) {
    setExternal(isExternal);
    setRole(isExternal ? 'trade' : 'editor');
  }

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="invite-title">
      <div className="tk-modal">
        <div className="tk-modal__head">
          <h2 className="tk-h" id="invite-title">
            {link ? t.members.sentTitle : t.members.dialogTitle}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {link ? (
          <>
            <div className="tk-modal__body">
              <p style={{ margin: 0 }}>{t.members.sentText(email)}</p>
              <input className="tk-input tk-mono" readOnly value={link} onFocus={(e) => e.target.select()} />
            </div>
            <div className="tk-modal__foot">
              <button
                className="tk-btn"
                onClick={() => {
                  void navigator.clipboard.writeText(link).then(() => setCopied(true));
                }}
              >
                <Icon name={copied ? 'check' : 'link'} />
                {copied ? t.members.copied : t.members.copy}
              </button>
              <button className="tk-btn tk-btn--primary" onClick={onClose}>
                {t.common.close}
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              invite.mutate();
            }}
          >
            <div className="tk-modal__body">
              <label className="tk-field">
                <span className="tk-label">{t.login.email}</span>
                <input className="tk-input" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <div className="tk-field">
                <span className="tk-label">{t.members.affiliation}</span>
                <div className="tk-seg">
                  <button type="button" aria-pressed={!external} onClick={() => chooseAffiliation(false)}>
                    {t.members.internal}
                  </button>
                  <button type="button" aria-pressed={external} onClick={() => chooseAffiliation(true)}>
                    {t.members.externalLong}
                  </button>
                </div>
              </div>
              <label className="tk-field">
                <span className="tk-label">{t.members.role}</span>
                <select className="tk-select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t.roles[r]}
                    </option>
                  ))}
                </select>
              </label>
              <ErrorMessage>{error}</ErrorMessage>
            </div>
            <div className="tk-modal__foot">
              <button type="button" className="tk-btn" onClick={onClose}>
                {t.common.cancel}
              </button>
              <button className="tk-btn tk-btn--primary" disabled={invite.isPending}>
                <Icon name="mail" />
                {t.members.send}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function Members() {
  const ask = useAsk();
  const client = useQueryClient();
  const [dialog, setDialog] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const members = useQuery({ queryKey: ['members'], queryFn: () => api<MembersData>('GET', '/members') });

  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
    onSettled: () => client.invalidateQueries({ queryKey: ['members'] }),
  });

  if (members.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (members.isError) {
    const forbidden = members.error instanceof ApiError && members.error.status === 403;
    return <ErrorMessage>{forbidden ? t.members.adminOnly : t.errors.unknown}</ErrorMessage>;
  }

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)' }}>
      {ask.element}
      <div className="tk-row tk-row--between">
        <h1 className="tk-h">{t.members.title}</h1>
        <button className="tk-btn tk-btn--primary" onClick={() => setDialog(true)}>
          <Icon name="plus" />
          {t.members.invite}
        </button>
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="tk-card tk-card--flush">
        <table className="tk-table">
          <thead>
            <tr>
              <th>{t.members.person}</th>
              <th>{t.members.role}</th>
              <th>{t.members.signIn}</th>
              <th>{t.members.status}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {members.data.members.map((m) => (
              <tr key={m.id}>
                <td>
                  <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
                    <span className="tk-avatar tk-avatar--brand">{initials(m.name)}</span>
                    <span>
                      {m.name}
                      {m.is_self && <span className="tk-muted"> ({t.members.you})</span>}
                      <br />
                      <span className="tk-caption">{m.email}</span>
                    </span>
                  </span>
                </td>
                <td>
                  <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
                    <select
                      className="tk-select"
                      style={{ width: 140 }}
                      aria-label={`${t.members.role}: ${m.name}`}
                      value={m.role}
                      onChange={(e) => change.mutate(() => api('PATCH', `/members/${m.id}`, { role: e.target.value }))}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {t.roles[r]}
                        </option>
                      ))}
                    </select>
                    {m.is_external && <span className="tk-badge tk-badge--outline">{t.external}</span>}
                  </span>
                </td>
                <td>
                  <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
                    {m.sign_in.includes('microsoft') && (
                      <span className="tk-row">
                        <MicrosoftMark />
                        {t.members.microsoft}
                      </span>
                    )}
                    {m.sign_in.includes('password') && (
                      <span className="tk-row">
                        <Icon name="lock" />
                        {t.members.password}
                      </span>
                    )}
                  </span>
                </td>
                <td>
                  <span className="tk-badge tk-badge--ok">
                    <Icon name="check" />
                    {t.members.active}
                  </span>
                </td>
                <td style={{ textAlign: 'right' }}>
                  {!m.is_self && (
                    <button
                      className="tk-btn tk-btn--ghost"
                      onClick={async () => {
                        if (await ask.confirm(t.members.confirmRemove(m.name), t.members.remove)) change.mutate(() => api('DELETE', `/members/${m.id}`));
                      }}
                    >
                      {t.members.remove}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {members.data.invitations.map((i) => (
              <tr key={i.id}>
                <td>
                  <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
                    <span className="tk-avatar" style={{ background: 'var(--surface-sunken)', color: 'var(--ink)' }}>
                      ?
                    </span>
                    {i.email}
                  </span>
                </td>
                <td>
                  <RoleBadge role={i.role} external={i.is_external} />
                </td>
                <td className="tk-muted">–</td>
                <td>
                  <span className="tk-badge tk-badge--warn">
                    <Icon name="clock" />
                    {t.members.pending}
                  </span>{' '}
                  <span className="tk-caption">{t.members.validUntil(formatDate(i.expires_at))}</span>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button className="tk-btn tk-btn--ghost" onClick={() => change.mutate(() => api('DELETE', `/invitations/${i.id}`))}>
                    {t.members.revoke}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dialog && <InviteDialog onClose={() => setDialog(false)} />}
    </div>
  );
}
